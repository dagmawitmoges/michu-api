// Forgot password. An owner asks for a reset link by email; the link holds a one-time token that works for 30 minutes.
// Only a hash of the token is stored. The answer is the same whether or not the email has an account, so nobody can
// use this page to find out who is registered.
//
// Sending email: set RESEND_API_KEY and MICHU_MAIL_FROM (for example "Michu <hello@your-domain>") on the server.
// Without them the email is written to the outbox file (RUNTIME/outbox.json) and the server log, so on your own PC
// you can open the link from there. Set MICHU_PUBLIC_URL (for example https://michu-api.onrender.com) so links point
// to the right site.
const crypto = require('crypto');

const LIFE = 30 * 60e3;

module.exports = (ctx) => {
  const store = ctx.loadJson('password-resets.json', { tokens: {} });
  const save = () => ctx.saveJson('password-resets.json', store);
  const prune = () => { for (const [k, v] of Object.entries(store.tokens)) if (v.exp < Date.now()) delete store.tokens[k]; };
  const norm = (e) => String(e || '').trim().toLowerCase();
  const perEmail = new Map(); // email -> [times], at most 3 links an hour per account

  const siteUrl = () => (process.env.MICHU_PUBLIC_URL || (process.env.RENDER_EXTERNAL_URL) || `http://localhost:${process.env.PORT || 5180}`).replace(/\/+$/, '');

  async function sendMail(to, subject, text) {
    if (process.env.RESEND_API_KEY && process.env.MICHU_MAIL_FROM) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: process.env.MICHU_MAIL_FROM, to: [to], subject, text }),
      });
      if (!r.ok) throw new Error('mail provider said ' + r.status);
      return;
    }
    const box = ctx.loadJson('outbox.json', { mails: [] });
    box.mails.push({ to, subject, text, at: new Date().toISOString() });
    box.mails = box.mails.slice(-50);
    ctx.saveJson('outbox.json', box);
    console.log(`[mail not configured] To ${to}: ${subject}\n${text}`);
  }
  ctx.mail = { send: sendMail };

  ctx.route('POST', '/api/auth/forgot', async ({ req }) => {
    if (req.headers['x-michu'] !== '1') throw new ctx.HttpError(403, 'Request blocked.');
    ctx.rateLimit(req, 'forgot', 6, 3600e3, 'reset requests');
    const b = await ctx.readJson(req, 2e3);
    const email = norm(b.email);
    if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new ctx.HttpError(400, 'Enter the email you signed up with.');
    const done = { ok: true, message: 'If there is a Michu account for this email, we sent a link to reset the password. It works for 30 minutes.' };
    const u = ctx.auth.users.find((x) => x.email === email);
    if (!u || ctx.auth.protectedIds.has(u.id)) return done;
    const now = Date.now(), recent = (perEmail.get(email) || []).filter((t) => now - t < 3600e3);
    if (recent.length >= 3) return done;
    perEmail.set(email, [...recent, now]);
    prune();
    for (const [k, v] of Object.entries(store.tokens)) if (v.uid === u.id) delete store.tokens[k]; // only the newest link works
    const tok = crypto.randomBytes(32).toString('hex');
    store.tokens[ctx.hash(tok)] = { uid: u.id, exp: now + LIFE };
    save();
    const link = `${siteUrl()}/#/reset?token=${tok}`;
    try {
      await sendMail(u.email, 'Reset your Michu password', `Hello ${u.name.split(' ')[0]},\n\nSomeone asked to reset the password of your Michu account. If it was you, open this link within 30 minutes:\n\n${link}\n\nIf it was not you, ignore this email. Your password stays the same.\n\nMichu`);
    } catch (e) { console.error('Reset email failed:', e.message); }
    return done;
  });

  ctx.route('POST', '/api/auth/reset', async ({ req }) => {
    if (req.headers['x-michu'] !== '1') throw new ctx.HttpError(403, 'Request blocked.');
    ctx.rateLimit(req, 'reset', 20, 3600e3, 'attempts');
    const b = await ctx.readJson(req, 3e3);
    const tok = String(b.token || '');
    prune();
    const entry = /^[a-f0-9]{64}$/.test(tok) && store.tokens[ctx.hash(tok)];
    if (!entry) throw new ctx.HttpError(400, 'This reset link has expired or was already used. Ask for a new one.');
    const u = ctx.auth.users.find((x) => x.id === entry.uid);
    if (!u) { delete store.tokens[ctx.hash(tok)]; save(); throw new ctx.HttpError(400, 'This reset link has expired or was already used. Ask for a new one.'); }
    const bad = ctx.auth.passwordProblem(b.password, u.email);
    if (bad) throw new ctx.HttpError(400, bad);
    u.pw = await ctx.auth.hashPw(b.password);
    u.failed = 0; u.lockedUntil = 0;
    ctx.auth.endSessionsOf(u.id);
    ctx.auth.save();
    delete store.tokens[ctx.hash(tok)];
    save();
    return { ok: true };
  });
};
