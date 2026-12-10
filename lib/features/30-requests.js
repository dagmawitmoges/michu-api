// Booking requests: a guest asks a property for dates; the property accepts or declines.
// Saved in data/requests.json. The guest gets a reference and a private code to check the status.
const MAX_OPEN_PER_PHONE = 10;

module.exports = (ctx) => {
  const store = ctx.loadJson('requests.json', { requests: [] });
  const save = () => ctx.saveJson('requests.json', store);
  const pub = ({ codeHash, ...r }) => r;
  const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d));
  const today = () => new Date().toISOString().slice(0, 10);

  ctx.requests = {
    find: (id) => store.requests.find((r) => r.id === id),
    check: (id, code) => { const r = store.requests.find((x) => x.id === id); return r && code && r.codeHash === ctx.hash(code) ? r : null; },
    forListing: (listingId) => store.requests.filter((r) => r.listingId === listingId).map(pub).reverse(),
    setStatus: (r, status) => { r.status = status; r.updatedAt = new Date().toISOString(); save(); },
    pub,
  };

  ctx.route('POST', '/api/requests', async ({ req }) => {
    const b = await ctx.readJson(req, 2e4);
    const p = ctx.byId.get(String(b.listingId));
    if (!p) throw new ctx.HttpError(404, 'Listing not found');
    const name = ctx.str(b.name, 80), phone = ctx.str(b.phone, 40), message = ctx.str(b.message, 1000);
    const errors = [];
    if (!name) errors.push('Enter your name.');
    if (!/^[+\d][\d\s-]{6,}$/.test(phone)) errors.push('Enter a phone number the property can call.');
    if (!okDate(b.in) || !okDate(b.out) || b.out <= b.in) errors.push('Pick a check-in date before the check-out date.');
    else if (b.in < today()) errors.push('Check-in cannot be in the past.');
    const guests = Math.round(Number(b.guests));
    if (!(guests >= 1 && guests <= 30)) errors.push('Enter between 1 and 30 guests.');
    if (errors.length) throw new ctx.HttpError(400, errors.join(' '));
    const open = store.requests.filter((r) => r.phone === phone && r.status === 'pending').length;
    if (open >= MAX_OPEN_PER_PHONE) throw new ctx.HttpError(429, 'Too many open requests from this phone number.');
    const code = ctx.token(6);
    const r = {
      id: 'RQ' + ctx.token(4).toUpperCase(), listingId: p.id, listingTitle: p.title, in: b.in, out: b.out, guests,
      name, phone, message, status: 'pending', codeHash: ctx.hash(code), createdAt: new Date().toISOString(),
    };
    r.updatedAt = r.createdAt;
    store.requests.push(r);
    save();
    return ctx.status(201, { id: r.id, code, status: r.status });
  });

  ctx.route('GET', '/api/requests/(RQ[0-9A-F]+)', ({ q, params }) => {
    const r = ctx.requests.check(params[0], q.get('code'));
    if (!r) throw new ctx.HttpError(404, 'Request not found. Check the reference and code.');
    const p = ctx.byId.get(r.listingId);
    return { ...pub(r), listing: p ? ctx.card(p) : null, contact: r.status === 'accepted' && p ? { phone: p.phone, email: p.email } : null };
  });

  ctx.route('POST', '/api/requests/(RQ[0-9A-F]+)/cancel', ({ q, params }) => {
    const r = ctx.requests.check(params[0], q.get('code'));
    if (!r) throw new ctx.HttpError(404, 'Request not found.');
    if (!['pending', 'accepted'].includes(r.status)) throw new ctx.HttpError(409, 'This request can no longer be cancelled.');
    ctx.requests.setStatus(r, 'cancelled');
    return pub(r);
  });
};
