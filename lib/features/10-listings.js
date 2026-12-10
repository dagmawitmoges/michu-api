// Listings: meta, suggestions, home page data, search and listing details.
const PAGE_SIZE = 24;

module.exports = (ctx) => {
  const { data } = ctx;

  ctx.route('GET', '/api/meta', () => ({
    source: data.source, downloaded: data.downloaded, count: ctx.places.length, towns: data.cities.length,
    types: ctx.types, amenities: [...new Set(ctx.base.flatMap((p) => p.amenities))],
    townList: data.cities.map((c) => c.city).sort(),
  }));

  ctx.route('GET', '/api/suggest', ({ q }) => {
    const term = (q.get('q') || '').toLowerCase();
    if (!term) return data.cities.slice(0, 8).map((c) => ({ label: c.city, hint: `${c.count} stays` }));
    const cities = data.cities.filter((c) => c.city.toLowerCase().includes(term) || (c.am || '').includes(term))
      .slice(0, 5).map((c) => ({ label: c.city, hint: `${c.count} stays` }));
    const named = ctx.places.filter((p) => p.title.toLowerCase().includes(term) || (p.nameAm || '').includes(term))
      .slice(0, 5).map((p) => ({ label: p.title, hint: `${p.type}, ${p.city}`, id: p.id }));
    return [...cities, ...named];
  });

  ctx.route('GET', '/api/home', () => {
    const { places } = ctx;
    return {
      cities: data.cities.slice(0, 10).map((c) => ({
        ...c, top: places.filter((p) => p.city === c.city).sort((a, b) => ctx.richness(b) - ctx.richness(a)).slice(0, 4).map(ctx.card),
      })),
      stats: {
        stays: places.length, towns: data.cities.length, withPhone: places.filter((p) => p.phone).length,
        withPhotos: places.filter((p) => p.photos.length).length, owners: places.filter((p) => p.owner).length,
        types: ctx.types.map((t) => ({ type: t, count: places.filter((p) => p.type === t).length })).sort((a, b) => b.count - a.count),
      },
      withPhotos: places.filter((p) => p.photos.length).sort((a, b) => ctx.richness(b) - ctx.richness(a)).slice(0, 4).map(ctx.card),
    };
  });

  ctx.route('GET', '/api/search', ({ q }) => {
    const where = (q.get('where') || '').trim().toLowerCase();
    const types = (q.get('types') || '').split(',').filter(Boolean);
    const amen = (q.get('amenities') || '').split(',').filter(Boolean);
    const ids = q.get('ids') ? new Set(q.get('ids').split(',')) : null;
    let res = ctx.places.filter((p) =>
      (!ids || ids.has(p.id)) &&
      (!where || p.city.toLowerCase() === where || `${p.title} ${p.nameAm || ''} ${p.area} ${p.city}`.toLowerCase().includes(where)) &&
      (!types.length || types.includes(p.type)) &&
      amen.every((a) => p.amenities.includes(a)) &&
      (q.get('contact') !== '1' || p.phone || p.website || p.email) &&
      (q.get('photos') !== '1' || p.photos.length) &&
      (q.get('priced') !== '1' || p.priceEtb));
    const sort = q.get('sort');
    if (sort === 'name') res.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort === 'stars') res.sort((a, b) => (b.stars || 0) - (a.stars || 0) || ctx.richness(b) - ctx.richness(a));
    else if (sort === 'price') res.sort((a, b) => (a.priceEtb || Infinity) - (b.priceEtb || Infinity));
    else if (sort === 'rating') res.sort((a, b) => (b.rating || 0) - (a.rating || 0) || ctx.richness(b) - ctx.richness(a));
    else res.sort((a, b) => ctx.richness(b) - ctx.richness(a));
    const pages = Math.max(1, Math.ceil(res.length / PAGE_SIZE));
    const page = Math.min(pages, Math.max(1, Number(q.get('page')) || 1));
    return { count: res.length, page, pages, results: res.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(ctx.card) };
  });

  ctx.route('GET', '/api/listings/([nwrh][0-9a-z]+)', ({ params }) => {
    const p = ctx.byId.get(params[0]);
    if (!p) throw new ctx.HttpError(404, 'Listing not found');
    const nearby = ctx.places.filter((x) => x.city === p.city && x.id !== p.id)
      .sort((a, b) => ctx.richness(b) - ctx.richness(a)).slice(0, 4).map(ctx.card);
    return Object.assign({ ...p, nearby, source: data.source }, ...ctx.detailHooks.map((h) => h(p)));
  });
};
