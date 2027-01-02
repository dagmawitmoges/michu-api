// Listings: meta, suggestions, home page data, search and listing details.
const PAGE_SIZE = 24;

module.exports = (ctx) => {
  const { data } = ctx;

  ctx.route('GET', '/api/meta', () => ({
    source: data.source, downloaded: data.downloaded, count: ctx.places.length, towns: data.cities.length,
    types: ctx.types, amenities: [...new Set(ctx.base.flatMap((p) => p.amenities))],
    townList: data.cities.map((c) => c.city).sort(), contactEmail: process.env.MICHU_CONTACT_EMAIL || null,
  }));

  // Common spellings people type for Ethiopian towns, so "Addis Abeba" or "Awasa" still finds the right town.
  const SPELL = [[/\babeba\b/g, 'ababa'], [/\bawasa\b/g, 'hawassa'], [/\bawassa\b/g, 'hawassa'], [/\bbahirdar\b/g, 'bahir dar'],
    [/\bnazret\b|\bnazareth\b/g, 'adama'], [/\bgonder\b/g, 'gondar'], [/\bmekele\b|\bmek'ele\b/g, 'mekelle'], [/\bdiredawa\b/g, 'dire dawa']];
  const norm = (t) => SPELL.reduce((a, [re, to]) => a.replace(re, to), String(t || '').toLowerCase().trim().replace(/\s+/g, ' '));
  ctx.normWhere = norm;
  const knownTown = (w) => data.cities.some((c) => c.city.toLowerCase() === w);
  // Stays per town as people see them (after duplicates are merged and hidden ones removed), not the raw import count.
  let cntFor = null, cnt = new Map();
  const live = (c) => { if (cntFor !== ctx.places) { cntFor = ctx.places; cnt = new Map(); for (const p of ctx.places) cnt.set(p.city, (cnt.get(p.city) || 0) + 1); } return cnt.get(c.city) || 0; };

  ctx.route('GET', '/api/suggest', ({ q }) => {
    const term = norm(q.get('q'));
    const town = (c) => ({ kind: 'town', label: c.city, hint: `${live(c)} stays`, city: c.city });
    if (!term) return data.cities.slice().sort((a, b) => live(b) - live(a)).slice(0, 8).map(town);
    const rank = (c) => (c.city.toLowerCase().startsWith(term) ? 0 : 1);
    const cities = data.cities.filter((c) => c.city.toLowerCase().includes(term) || (c.am || '').includes(term))
      .filter((c) => live(c) > 0).sort((a, b) => rank(a) - rank(b) || live(b) - live(a)).slice(0, 5).map(town);
    // A search that is exactly a town gets only town matches first; hotels are listed after, never instead.
    const named = ctx.places.filter((p) => p.title.toLowerCase().includes(term) || (p.nameAm || '').includes(term))
      .sort((a, b) => (b.title.toLowerCase().startsWith(term) - a.title.toLowerCase().startsWith(term)) || ctx.richness(b) - ctx.richness(a))
      .slice(0, 5).map((p) => ({ kind: 'stay', label: p.title, hint: `${p.type} in ${p.city}`, id: p.id }));
    return [...cities, ...named];
  });

  ctx.route('GET', '/api/town', ({ q }) => {
    const name = q.get('name') || '';
    const t = ctx.townByName.get(name);
    if (!t) throw new ctx.HttpError(404, 'Unknown town');
    const here = ctx.places.filter((p) => p.city === name);
    const photos = ctx.loadJson('town-photos.json', { towns: {} }).towns;
    return { town: name, am: t.am || null, stays: here.length, withPhone: here.filter((p) => p.phone).length,
      owners: here.filter((p) => p.owner).length, photo: photos[name] || null };
  });

  ctx.route('GET', '/api/home', () => {
    const { places } = ctx;
    return {
      cities: data.cities.slice(0, 16).map((c) => ({
        ...c, count: live(c), photo: (ctx.loadJson('town-photos.json', { towns: {} }).towns[c.city] || null), top: places.filter((p) => p.city === c.city && (p.photos.length || p.phone || p.email || p.website)).sort((a, b) => (b.photos.length > 0) - (a.photos.length > 0) || ctx.richness(b) - ctx.richness(a)).slice(0, 6).map(ctx.card),
      })),
      stats: {
        stays: places.length, towns: data.cities.length, withPhone: places.filter((p) => p.phone).length,
        withPhotos: places.filter((p) => p.photos.length).length, owners: places.filter((p) => p.owner).length,
        types: ctx.types.map((t) => ({ type: t, count: places.filter((p) => p.type === t).length })).sort((a, b) => b.count - a.count),
      },
      withPhotos: places.filter((p) => p.photos.length).sort((a, b) => ctx.richness(b) - ctx.richness(a)).slice(0, 24).map(ctx.card),
    };
  });

  ctx.route('GET', '/api/search', ({ q }) => {
    const where = ctx.normWhere(q.get('where'));
    const types = (q.get('types') || '').split(',').filter(Boolean);
    const amen = (q.get('amenities') || '').split(',').filter(Boolean);
    const ids = q.get('ids') ? new Set(q.get('ids').split(',')) : null;
    const inD = q.get('in'), outD = q.get('out'), guests = Math.round(Number(q.get('guests'))) || 0;
    const dated = /^\d{4}-\d{2}-\d{2}$/.test(inD || '') && /^\d{4}-\d{2}-\d{2}$/.test(outD || '') && outD > inD;
    // Stays Michu knows are taken (an owner already accepted someone) or too small are left out. Others can't be checked.
    const free = (p) => !p.owner || ((!dated || !ctx.requests || !ctx.requests.overlapping(p.id, inD, outD).length) && (!guests || !p.maxGuests || guests <= p.maxGuests));
    const minP = Number(q.get('minPrice')) || 0, maxP = Number(q.get('maxPrice')) || 0;
    const eff = (p) => p.priceEtb || p.estPriceEtb || 0;
    const lat0 = Number(q.get('lat')), lng0 = Number(q.get('lng')), hasPos = Number.isFinite(lat0) && Number.isFinite(lng0) && q.get('lat') !== null && q.get('lat') !== '';
    const km = (p) => { const r = Math.PI / 180, dLa = (p.lat - lat0) * r, dLo = (p.lng - lng0) * r; const a = Math.sin(dLa / 2) ** 2 + Math.cos(lat0 * r) * Math.cos(p.lat * r) * Math.sin(dLo / 2) ** 2; return 12742 * Math.asin(Math.sqrt(a)); };
    let res = ctx.places.filter((p) =>
      (!minP || (eff(p) && eff(p) >= minP)) && (!maxP || (eff(p) && eff(p) <= maxP)) &&
      (!ids || ids.has(p.id)) && free(p) &&
      (!where || p.city.toLowerCase() === where || (!knownTown(where) && `${p.title} ${p.nameAm || ''} ${p.area} ${p.city}`.toLowerCase().includes(where))) &&
      (!types.length || types.includes(p.type)) &&
      amen.every((a) => p.amenities.includes(a)) &&
      (q.get('contact') !== '1' || p.phone || p.website || p.email) &&
      (q.get('photos') !== '1' || p.photos.length) &&
      (q.get('priced') !== '1' || p.priceEtb));
    const sort = q.get('sort');
    if (sort === 'name') res.sort((a, b) => a.title.localeCompare(b.title));
    else if (sort === 'stars') res.sort((a, b) => (b.stars || 0) - (a.stars || 0) || ctx.richness(b) - ctx.richness(a));
    else if (sort === 'price') res.sort((a, b) => (eff(a) || Infinity) - (eff(b) || Infinity));
    else if (sort === 'near' && hasPos) res.sort((a, b) => km(a) - km(b));
    else if (sort === 'rating') res.sort((a, b) => (b.rating || 0) - (a.rating || 0) || ctx.richness(b) - ctx.richness(a));
    else res.sort((a, b) => ctx.richness(b) - ctx.richness(a));
    const pages = Math.max(1, Math.ceil(res.length / PAGE_SIZE));
    const page = Math.min(pages, Math.max(1, Number(q.get('page')) || 1));
    return { count: res.length, page, pages, checked: dated || guests > 1, results: res.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((p) => (hasPos ? { ...ctx.card(p), distKm: Math.round(km(p) * 10) / 10 } : ctx.card(p))) };
  });

  ctx.route('GET', '/api/listings/([nwrh][0-9a-z]+)', ({ params }) => {
    const p = ctx.byId.get(params[0]);
    if (!p) throw new ctx.HttpError(404, 'Listing not found');
    const nearby = ctx.places.filter((x) => x.city === p.city && x.id !== p.id)
      .sort((a, b) => ctx.richness(b) - ctx.richness(a)).slice(0, 4).map(ctx.card);
    return Object.assign({ ...p, nearby, source: data.source }, ...ctx.detailHooks.map((h) => h(p)));
  });
};
