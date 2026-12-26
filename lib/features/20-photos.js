// Photos from Wikimedia Commons (data/photos.json, matched by data/fetch-photos.js)
// and photos supplied by the Michu team (data/photos-supplied.json: source credited, permission pending).
// Owner uploads (40-host.js) are added in front of these.
module.exports = (ctx) => {
  const sets = [ctx.loadJson('photos.json', { photos: {} }).photos, ctx.loadJson('photos-supplied.json', { photos: {} }).photos];
  ctx.placeHooks.push((list) => {
    for (const p of list) for (const s of sets) if (s[p.id] && !p.photos.length) p.photos = [...p.photos, ...s[p.id]];
    return list;
  });
};
