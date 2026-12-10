// Guest reviews: only a guest whose request the property accepted can review, once, after check-in day.
// Saved in data/reviews.json.
module.exports = (ctx) => {
  const store = ctx.loadJson('reviews.json', { reviews: [] });
  const save = () => ctx.saveJson('reviews.json', store);
  const today = () => new Date().toISOString().slice(0, 10);

  ctx.placeHooks.push((list) => {
    const by = new Map();
    for (const r of store.reviews) { if (!by.has(r.listingId)) by.set(r.listingId, []); by.get(r.listingId).push(r); }
    for (const p of list) {
      const rs = by.get(p.id);
      if (rs) { p.reviewCount = rs.length; p.rating = Math.round((rs.reduce((a, r) => a + r.rating, 0) / rs.length) * 10) / 10; }
    }
    return list;
  });
  ctx.scoreHooks.push((p) => (p.reviewCount ? 2 : 0));
  ctx.detailHooks.push((p) => ({
    reviews: store.reviews.filter((r) => r.listingId === p.id).slice().reverse().slice(0, 20)
      .map(({ name, rating, text, createdAt }) => ({ name, rating, text, createdAt })),
  }));

  ctx.route('POST', '/api/reviews', async ({ req }) => {
    if (!ctx.requests) throw new ctx.HttpError(503, 'Reviews need booking requests.');
    const b = await ctx.readJson(req, 1e4);
    const r = ctx.requests.check(String(b.requestId), b.code);
    if (!r) throw new ctx.HttpError(404, 'Request not found.');
    if (r.status !== 'accepted') throw new ctx.HttpError(409, 'You can review once the property has accepted your request.');
    if (r.in > today()) throw new ctx.HttpError(409, 'You can review from your check-in day.');
    if (store.reviews.some((x) => x.requestId === r.id)) throw new ctx.HttpError(409, 'You have already reviewed this stay.');
    const rating = Math.round(Number(b.rating));
    const text = ctx.str(b.text, 1500);
    if (!(rating >= 1 && rating <= 5)) throw new ctx.HttpError(400, 'Choose 1 to 5 stars.');
    if (text.length < 10) throw new ctx.HttpError(400, 'Write at least a sentence about your stay.');
    const review = { listingId: r.listingId, requestId: r.id, name: r.name.split(/\s+/)[0], rating, text, createdAt: new Date().toISOString() };
    store.reviews.push(review);
    save();
    ctx.rebuild();
    return ctx.status(201, review);
  });

  ctx.route('GET', '/api/reviews/(RQ[0-9A-F]+)', ({ params }) => ({ reviewed: store.reviews.some((x) => x.requestId === params[0]) }));
};
