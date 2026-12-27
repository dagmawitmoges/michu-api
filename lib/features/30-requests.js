// Booking requests: a guest asks a property for dates; the property accepts or declines.
// Saved in data/requests.json. The guest gets a reference and a private code to check the status.
const MAX_OPEN_PER_PHONE = 10;

module.exports = (ctx) => {
  const store = ctx.loadJson('requests.json', { requests: [] });
  const save = () => ctx.saveJson('requests.json', store);
  const pub = ({ codeHash, ...r }) => ({ ...r, payment: ctx.payments ? ctx.payments.summary(r.id) : null });
  const okDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d));
  const today = () => ctx.today();
  const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

  ctx.requests = {
    find: (id) => store.requests.find((r) => r.id === id),
    check: (id, code) => { const r = store.requests.find((x) => x.id === id); return r && code && r.codeHash === ctx.hash(code) ? r : null; },
    forListing: (listingId) => store.requests.filter((r) => r.listingId === listingId).map(pub).reverse(),
    setStatus: (r, status) => { r.status = status; r.updatedAt = new Date().toISOString(); save(); },
    pub,
    purge: (listingIds) => { const ids = store.requests.filter((r) => listingIds.includes(r.listingId)).map((r) => r.id); store.requests = store.requests.filter((r) => !ids.includes(r.id)); save(); return ids; },
    cancelHooks: [], // (request) => void   run after a guest cancels (35-payments refunds here)
    // Accepted stays that overlap [in, out) on a listing (a stay ending on the day another starts does not overlap).
    overlapping: (listingId, a, b, exceptId) => [...store.requests.filter((r) => r.listingId === listingId && r.status === 'accepted' && r.id !== exceptId && r.in < b && a < r.out), ...(ctx.hosts && ctx.hosts.blocked(listingId, a, b) ? [{ blocked: true }] : [])],
  };

  ctx.route('POST', '/api/requests', async ({ req }) => {
    ctx.rateLimit(req, 'booking', 20, 3600e3, 'booking requests');
    const b = await ctx.readJson(req, 2e4);
    const p = ctx.byId.get(String(b.listingId));
    if (!p) throw new ctx.HttpError(404, 'Listing not found');
    // Only properties that manage their listing on Michu can answer a request. Others would never see it.
    if (!p.owner) throw new ctx.HttpError(409, 'This property does not manage its listing on Michu yet, so it would not see your request. Please call or message them directly.');
    const name = ctx.str(b.name, 80), phone = ctx.str(b.phone, 40), message = ctx.str(b.message, 1000);
    const errors = [];
    if (!name) errors.push('Enter your name.');
    if (!/^[+\d][\d\s-]{6,}$/.test(phone)) errors.push('Enter a phone number the property can call.');
    if (!okDate(b.in) || !okDate(b.out) || b.out <= b.in) errors.push('Pick a check-in date before the check-out date.');
    else if (b.in < today()) errors.push('Check-in cannot be in the past.');
    else if (b.in > addDays(today(), 365)) errors.push('Check-in can be at most a year from now.');
    else if (Date.parse(b.out) - Date.parse(b.in) > 30 * 864e5) errors.push('Stays longer than 30 nights: please contact the property directly.');
    else if (ctx.requests.overlapping(p.id, b.in, b.out).length) errors.push('The property has already accepted another stay on some of these dates. Try other dates.');
    const guests = Math.round(Number(b.guests));
    if (!(guests >= 1 && guests <= 30)) errors.push('Enter between 1 and 30 guests.');
    else if (p.maxGuests && guests > p.maxGuests) errors.push(`This property takes up to ${p.maxGuests} guests.`);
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

  ctx.route('POST', '/api/requests/(RQ[0-9A-F]+)/cancel', async ({ q, params }) => {
    const r = ctx.requests.check(params[0], q.get('code'));
    if (!r) throw new ctx.HttpError(404, 'Request not found.');
    if (!['pending', 'accepted'].includes(r.status)) throw new ctx.HttpError(409, 'This request can no longer be cancelled.');
    ctx.requests.setStatus(r, 'cancelled');
    for (const h of ctx.requests.cancelHooks) await h(r);
    return pub(r);
  });
};
