// Accounts and sessions. Owners register to list a property; the admin signs in like anyone else, with role "admin".
// Passwords are stored only as scrypt hashes. A session is a random token in an HttpOnly, SameSite=Strict cookie;
// only its hash is kept on the server. Guests who just book a stay do not need an account.
const crypto = require('crypto');

const DAY = 864e5;
const COMMON = new Set(['password', 'password1', '1234567890', '0123456789', 'qwertyuiop', 'iloveyou12', 'michu12345', 'administrator']);

module.exports = (ctx) => {
  const db = ctx.loadJson('users.json', { users: [], sessions: {} });
  const save = () => ctx.saveJson('users.json', db);
  const norm = (e) => String(e || '').trim().toLowerCase();
  const scrypt = (pw, salt) => new Promise((res, rej) => crypto.scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? rej(e) : res(k))));
  const hashPw = async (pw) => { const salt = crypto.randomBytes(16); return salt.toString('hex') + ':' + (await scrypt(pw, salt)).toString('hex'); };
  const checkPw = async (pw, stored) => {
    const [s, h] = String(stored || '0:0').split(':');
    const a = await scrypt(pw, Buffer.from(s || '00', 'hex')), b = Buffer.from(h || '00', 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };
  const DUMMY = hashPw('not-a-real-password'); // so an unknown email takes as long as a wrong password

  function passwordProblem(pw, email) {
    if (typeof pw !== 'string' || pw.length < 10) return 'Use a password of at least 10 characters.';
    if (pw.length > 200) return 'That password is too long.';
    if (COMMON.has(pw.toLowerCase()) || /^(.)\1+$/.test(pw)) return 'That password is too easy to guess.';
    if (email && pw.toLowerCase().includes(email.split('@')[0]) && email.split('@')[0].length > 3) return 'Do not put your email name in the password.';
    return null;
  }

  const secure = (req) => process.env.MICHU_INSECURE_COOKIES ? false : (req.headers['x-forwarded-proto'] === 'https' || !!req.socket.encrypted);
  const cookie = (req, value, maxAgeSec) => `michu_sid=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSec}${secure(req) ? '; Secure' : ''}`;
  const readCookie = (req) => (/(?:^|;\s*)michu_sid=([a-f0-9]{64})/.exec(req.headers.cookie || '') || [])[1];

  function startSession(req, res, user) {
    const tok = crypto.randomBytes(32).toString('hex');
    const life = user.role === 'admin' ? 8 * 3600e3 : 14 * DAY;
    db.sessions[ctx.hash(tok)] = { uid: user.id, exp: Date.now() + life, at: new Date().toISOString() };
    for (const [k, v] of Object.entries(db.sessions)) if (v.exp < Date.now()) delete db.sessions[k];
    save();
    res.setHeader('Set-Cookie', cookie(req, tok, Math.round(life / 1000)));
  }
  const endSessionsOf = (uid, except) => { for (const [k, v] of Object.entries(db.sessions)) if (v.uid === uid && k !== except) delete db.sessions[k]; };

  // Returns the signed-in user or null. Changing requests must carry the X-Michu header (a browser page can set it; a forged form cannot).
  function current(req) {
    const tok = readCookie(req);
    if (!tok) return null;
    const s = db.sessions[ctx.hash(tok)];
    if (!s || s.exp < Date.now()) return null;
    return db.users.find((u) => u.id === s.uid) || null;
  }
  function need(req) {
    if (req.method !== 'GET' && req.headers['x-michu'] !== '1') throw new ctx.HttpError(403, 'Request blocked.');
    const u = current(req);
    if (!u) throw new ctx.HttpError(401, 'Please sign in.');
    return u;
  }
  function needAdmin(req) {
    const u = need(req);
    if (u.role !== 'admin') throw new ctx.HttpError(403, 'This page is for the Michu admin.');
    ctx.rateLimit(req, 'admin', 120, 60e3, 'admin actions');
    return u;
  }
  const protectedIds = new Set(); // demo accounts: their password cannot be changed and they cannot be deleted
  ctx.auth = { current, need, needAdmin, users: db.users, hashPw, save, protectedIds, passwordProblem, endSessionsOf };

  const pub = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role, createdAt: u.createdAt });

  ctx.route('POST', '/api/auth/register', async ({ req, res }) => {
    if (req.headers['x-michu'] !== '1') throw new ctx.HttpError(403, 'Request blocked.');
    ctx.rateLimit(req, 'register', 5, 3600e3, 'sign-up attempts');
    const b = await ctx.readJson(req, 5e3);
    const email = norm(b.email), name = ctx.str(b.name, 80), phone = ctx.str(b.phone, 30).replace(/[^\d+ ]/g, '');
    if (!name) throw new ctx.HttpError(400, 'Enter your name.');
    if (!/^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) throw new ctx.HttpError(400, 'Enter a valid email address.');
    if (!/^(\+?251|0)\d{9}$/.test(phone.replace(/\s/g, ''))) throw new ctx.HttpError(400, 'Enter an Ethiopian phone number, like 0911 234 567.');
    const bad = passwordProblem(b.password, email);
    if (bad) throw new ctx.HttpError(400, bad);
    if (b.agree !== true) throw new ctx.HttpError(400, 'Please accept the Terms and Privacy page.');
    if (db.users.some((u) => u.email === email)) throw new ctx.HttpError(409, 'There is already an account with this email. Sign in instead.');
    const u = { id: 'u' + ctx.token(6), email, name, phone, role: 'owner', pw: await hashPw(b.password), createdAt: new Date().toISOString(), failed: 0, lockedUntil: 0 };
    db.users.push(u);
    startSession(req, res, u);
    return ctx.status(201, pub(u));
  });

  ctx.route('POST', '/api/auth/login', async ({ req, res }) => {
    if (req.headers['x-michu'] !== '1') throw new ctx.HttpError(403, 'Request blocked.');
    ctx.rateLimit(req, 'login', 15, 10 * 60e3, 'sign-in attempts');
    const b = await ctx.readJson(req, 5e3);
    const u = db.users.find((x) => x.email === norm(b.email));
    const locked = u && u.lockedUntil > Date.now();
    const ok = await checkPw(String(b.password || '').slice(0, 200), u ? u.pw : await DUMMY);
    if (locked) throw new ctx.HttpError(429, 'Too many wrong passwords. This account is locked for 15 minutes.');
    if (!u || !ok) {
      if (u && ++u.failed >= 5) { u.failed = 0; u.lockedUntil = Date.now() + 15 * 60e3; }
      if (u) save();
      throw new ctx.HttpError(401, 'Wrong email or password.');
    }
    u.failed = 0; u.lockedUntil = 0; u.lastLogin = new Date().toISOString();
    startSession(req, res, u);
    return pub(u);
  });

  ctx.route('POST', '/api/auth/logout', ({ req, res }) => {
    const tok = readCookie(req);
    if (tok) { delete db.sessions[ctx.hash(tok)]; save(); }
    res.setHeader('Set-Cookie', cookie(req, '', 0));
    return { ok: true };
  });

  ctx.route('GET', '/api/auth/me', ({ req }) => { const u = current(req); return { user: u ? pub(u) : null }; });

  ctx.route('POST', '/api/auth/password', async ({ req, res }) => {
    const u = need(req);
    if (protectedIds.has(u.id)) throw new ctx.HttpError(403, 'This is a shared demo account. Its password cannot be changed.');
    ctx.rateLimit(req, 'pwchange', 10, 3600e3, 'attempts');
    const b = await ctx.readJson(req, 5e3);
    if (!(await checkPw(String(b.current || '').slice(0, 200), u.pw))) throw new ctx.HttpError(403, 'Your current password is wrong.');
    const bad = passwordProblem(b.next, u.email);
    if (bad) throw new ctx.HttpError(400, bad);
    u.pw = await hashPw(b.next);
    endSessionsOf(u.id);
    startSession(req, res, u);
    return { ok: true };
  });

  // Privacy: a person can delete their account. Their pending listings are removed and live ones are taken down.
  ctx.route('POST', '/api/auth/delete', async ({ req, res }) => {
    const u = need(req);
    if (u.role === 'admin') throw new ctx.HttpError(403, 'The admin account cannot be deleted here.');
    if (protectedIds.has(u.id)) throw new ctx.HttpError(403, 'This is a shared demo account and cannot be deleted.');
    const b = await ctx.readJson(req, 5e3);
    if (!(await checkPw(String(b.password || '').slice(0, 200), u.pw))) throw new ctx.HttpError(403, 'Wrong password.');
    if (ctx.hosts && ctx.hosts.removeOwner) ctx.hosts.removeOwner(u.id);
    endSessionsOf(u.id);
    db.users.splice(db.users.indexOf(u), 1);
    save();
    res.setHeader('Set-Cookie', cookie(req, '', 0));
    return { ok: true };
  });

  // Admin account. On a server, set MICHU_ADMIN_EMAIL and MICHU_ADMIN_PASSWORD. On your own PC, a first-run password is
  // written once to data/admin-login.txt. Nobody can register as admin through the website.
  (async () => {
    const fs = require('fs'), path = require('path');
    let email = norm(process.env.MICHU_ADMIN_EMAIL), pw = process.env.MICHU_ADMIN_PASSWORD;
    const file = path.join(ctx.RUNTIME, 'admin-login.txt');
    if (!email && !db.users.some((u) => u.role === 'admin') && !process.env.RENDER) {
      email = 'admin@michu.local'; pw = ctx.token(9);
      fs.writeFileSync(file, `Michu admin sign-in (local use only)\nEmail: ${email}\nPassword: ${pw}\nChange it after signing in.\n`, { mode: 0o600 });
      console.log(`First run: admin login written to ${file}`);
    }
    if (!email || !pw) { if (!db.users.some((u) => u.role === 'admin')) console.warn('No admin account yet: set MICHU_ADMIN_EMAIL and MICHU_ADMIN_PASSWORD.'); return; }
    const weak = process.env.MICHU_ADMIN_PASSWORD && passwordProblem(pw, email);
    if (weak) { console.warn(`MICHU_ADMIN_PASSWORD was not accepted: ${weak} Admin not created.`); return; }
    let a = db.users.find((u) => u.email === email);
    if (!a) { a = { id: 'u' + ctx.token(6), email, name: 'Michu admin', phone: '', role: 'admin', createdAt: new Date().toISOString(), failed: 0, lockedUntil: 0 }; db.users.push(a); a.pw = await hashPw(pw); }
    else if (process.env.MICHU_ADMIN_PASSWORD && !(await checkPw(pw, a.pw))) { a.pw = await hashPw(pw); endSessionsOf(a.id); }
    a.role = 'admin';
    save();
  })();
};
