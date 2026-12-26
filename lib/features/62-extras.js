// Estimated prices (clearly labelled), verified badge, problem reports, listing views, owner stats and blocked dates.
module.exports = (ctx) => {
  const verified = ctx.loadJson('verified.json', { ids: {} });
  const reports = ctx.loadJson('reports.json', { items: [] });
  const views = ctx.loadJson('views.json', { n: {} });
  let dirty = false;
  setInterval(() => { if (dirty) { ctx.saveJson('views.json', views); dirty = false; } }, 30000).unref();

  // Estimated nightly price: an assumption from type, stars and town until owners give real prices.
  const BASE = { Hotel: 1800, 'Guest house': 900, Hostel: 500, Motel: 1200, Chalet: 2500, Apartment: 1500 };
  const STAR = { 5: 4, 4: 2.6, 3: 1.6, 2: 1.1 };
  const TOWN = { 'Addis Ababa': 1.3, Bishoftu: 1.15, 'Bahir Dar': 1.15, Lalibela: 1.2, Hawassa: 1.1 };
  ctx.placeHooks.push((list) => {
    for (const p of list) {
      p.verified = !!verified.ids[p.id];
      if (!p.priceEtb) {
        const v = (BASE[p.type] || 1200) * (STAR[p.stars] || 1) * (TOWN[p.city] || 1);
        p.estPriceEtb = Math.round(v / 50) * 50;
      }
    }
    return list;
  });
  ctx.scoreHooks.push((p) => (p.verified ? 3 : 0));

  ctx.detailHooks.push((p) => { views.n[p.id] = views.n[p.id] || {}; const d = ctx.today(); views.n[p.id][d] = (views.n[p.id][d] || 0) + 1; dirty = true; return {}; });

  const KINDS = ['Wrong phone number', 'Closed or does not exist', 'Wrong location', 'Wrong details or photo', 'Something else'];
  ctx.route('GET', '/api/report/kinds', () => KINDS);
  ctx.route('POST', '/api/report', async ({ req }) => {
    ctx.rateLimit(req, 'report', 8, 3600e3, 'reports');
    const b = await ctx.readJson(req, 4e3);
    if (!ctx.byId.has(String(b.listingId))) throw new ctx.HttpError(404, 'Listing not found');
    const kind = KINDS.includes(b.kind) ? b.kind : 'Something else';
    reports.items.push({ id: 'RP' + ctx.token(4).toUpperCase(), listingId: b.listingId, kind, message: ctx.str(b.message, 500), contact: ctx.str(b.contact, 80), at: new Date().toISOString(), status: 'open' });
    ctx.saveJson('reports.json', reports);
    return ctx.status(201, { ok: true });
  });
  ctx.route('GET', '/api/admin/reports', ({ req, q }) => {
    ctx.auth.needAdmin(req);
    return reports.items.slice().reverse().map((r) => ({ ...r, title: (ctx.byId.get(r.listingId) || {}).title || r.listingId, city: (ctx.byId.get(r.listingId) || {}).city || '' }));
  });
  ctx.route('POST', '/api/admin/reports', async ({ req, q }) => {
    ctx.auth.needAdmin(req);
    const b = await ctx.readJson(req, 1e3);
    const r = reports.items.find((x) => x.id === b.id);
    if (!r) throw new ctx.HttpError(404, 'Report not found');
    r.status = b.status === 'open' ? 'open' : 'done';
    ctx.saveJson('reports.json', reports);
    return r;
  });
  ctx.setVerified = (id, on) => { if (on) verified.ids[id] = new Date().toISOString(); else delete verified.ids[id]; ctx.saveJson('verified.json', verified); };
  ctx.route('POST', '/api/admin/verify', async ({ req, q }) => {
    ctx.auth.needAdmin(req);
    const b = await ctx.readJson(req, 1e3);
    if (!ctx.byId.has(String(b.id))) throw new ctx.HttpError(404, 'Listing not found');
    if (b.verified) verified.ids[b.id] = new Date().toISOString(); else delete verified.ids[b.id];
    ctx.saveJson('verified.json', verified);
    ctx.rebuild();
    return { id: b.id, verified: !!b.verified };
  });
  ctx.route('GET', '/api/admin/verified', ({ req, q }) => { ctx.auth.needAdmin(req); return Object.keys(verified.ids); });

  // Owner tools (signed-in owner): last 30 days of views, request counts, blocked dates.
  const owner = (req, q) => { const r = ctx.hosts.own(req, q); if (r.status !== 'approved') throw new ctx.HttpError(404, 'This listing is not live yet.'); return r; };
  ctx.route('GET', '/api/host/stats', ({ req, q }) => {
    const r = owner(req, q);
    const v = views.n[r.id] || {}, since = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const reqs = ctx.requests ? ctx.requests.forListing(r.id) : [];
    const by = (s) => reqs.filter((x) => x.status === s).length;
    return { views30: Object.entries(v).filter(([d]) => d >= since).reduce((a, [, n]) => a + n, 0), requests: reqs.length, pending: by('pending'), accepted: by('accepted'), declined: by('declined'), blocked: r.blocked || [], verified: !!verified.ids[r.id] };
  });
  ctx.route('PUT', '/api/host/blocked', async ({ req, q }) => {
    const r = owner(req, q);
    const b = await ctx.readJson(req, 1e4);
    const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d));
    r.blocked = (Array.isArray(b.ranges) ? b.ranges : []).filter((x) => x && ok(x.from) && ok(x.to) && x.to > x.from).slice(0, 40).map((x) => ({ from: x.from, to: x.to }));
    ctx.hosts.save();
    return { blocked: r.blocked };
  });
};
