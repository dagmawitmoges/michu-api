// Demo mode and tester feedback.
//  MICHU_DEMO=1   adds a shared demo owner and three clearly marked demo stays, so anyone can try the whole booking and
//                 payment flow without registering. Demo accounts cannot change their password. The admin can reset the demo data.
//  Feedback       anyone can send a note from the "Send feedback" page; the admin reads them.
const DEMO = process.env.MICHU_DEMO === '1';
const DEMO_EMAIL = 'demo-owner@michu.test';
const DEMO_PASSWORD = process.env.MICHU_DEMO_PASSWORD || 'Demo-owner-2027';
const STAYS = [
  { id: 'hdemo1', title: 'Demo Lakeside Hotel (test listing)', type: 'Hotel', city: 'Hawassa', priceEtb: 1800, maxGuests: 4 },
  { id: 'hdemo2', title: 'Demo City Guest House (test listing)', type: 'Guest house', city: 'Addis Ababa', priceEtb: 1200, maxGuests: 3 },
  { id: 'hdemo3', title: 'Demo Highland Lodge (test listing)', type: 'Hotel', city: 'Bahir Dar', priceEtb: 2500, maxGuests: 5 },
];

module.exports = (ctx) => {
  const feedback = ctx.loadJson('feedback.json', { items: [] });
  const saveFb = () => ctx.saveJson('feedback.json', feedback);

  ctx.route('POST', '/api/feedback', async ({ req }) => {
    ctx.rateLimit(req, 'feedback', 10, 3600e3, 'feedback messages');
    const b = await ctx.readJson(req, 6e3);
    const message = ctx.str(b.message, 1500);
    if (message.length < 3) throw new ctx.HttpError(400, 'Write a few words about what you tried.');
    feedback.items.push({ id: 'FB' + ctx.token(4).toUpperCase(), message, role: ['guest', 'owner', 'other'].includes(b.role) ? b.role : 'other',
      worked: b.worked === true ? true : b.worked === false ? false : null, contact: ctx.str(b.contact, 80), page: ctx.str(b.page, 120), at: new Date().toISOString() });
    if (feedback.items.length > 2000) feedback.items.splice(0, feedback.items.length - 2000);
    saveFb();
    return ctx.status(201, { ok: true });
  });
  ctx.route('GET', '/api/admin/feedback', ({ req }) => { ctx.auth.needAdmin(req); return feedback.items.slice().reverse(); });

  // What the tester guide needs to know. Credentials are only given out in demo mode, and only for the demo owner.
  ctx.route('GET', '/api/demo', () => DEMO
    ? { on: true, ownerEmail: DEMO_EMAIL, ownerPassword: DEMO_PASSWORD, stays: STAYS.map((s) => ({ id: s.id, title: s.title, city: s.city, priceEtb: s.priceEtb })) }
    : { on: false });

  if (!DEMO) return;

  ctx.demoIds = STAYS.map((s) => s.id);
  // Created after all features have loaded, because it needs the accounts and host stores.
  setImmediate(async () => {
    const users = ctx.auth.users;
    let u = users.find((x) => x.email === DEMO_EMAIL);
    const pw = await ctx.auth.hashPw(DEMO_PASSWORD);
    if (!u) { u = { id: 'udemo', email: DEMO_EMAIL, name: 'Demo owner', phone: '0911000000', role: 'owner', pw, createdAt: new Date().toISOString(), failed: 0, lockedUntil: 0 }; users.push(u); }
    else { u.pw = pw; u.failed = 0; u.lockedUntil = 0; u.role = 'owner'; }
    ctx.auth.protectedIds.add(u.id);
    ctx.auth.save();
    const recs = ctx.hosts.records, now = new Date().toISOString();
    for (const s of STAYS) {
      let r = recs.find((x) => x.id === s.id);
      const fields = { title: s.title, nameAm: '', type: s.type, city: s.city, area: s.city, phone: '0911000000', email: DEMO_EMAIL, website: '',
        description: 'A pretend property for testing Michu. You can request a stay, accept it as the demo owner, and try the payment step. Nothing here is real.',
        amenities: ['Wifi', 'Hot water', 'Breakfast included'], priceEtb: s.priceEtb, maxGuests: s.maxGuests, rooms: 10 };
      if (!r) { recs.push({ id: s.id, kind: 'new', status: 'approved', ownerId: u.id, contactName: 'Demo owner', fields, uploads: [], verification: null, createdAt: now, updatedAt: now }); }
      else { r.fields = fields; r.status = 'approved'; r.ownerId = u.id; }
    }
    ctx.hosts.save(); ctx.rebuild();
  });

  // Admin: wipe every request and payment made on the demo stays, so testers start fresh.
  ctx.route('POST', '/api/admin/demo/reset', ({ req }) => {
    ctx.auth.needAdmin(req);
    const gone = ctx.requests.purge(ctx.demoIds);
    if (ctx.payments) ctx.payments.purge(gone);
    return { removed: gone.length };
  });
};
