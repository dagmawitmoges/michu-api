// Photos from Wikimedia Commons, matched by data/fetch-photos.js into data/photos.json.
module.exports = (ctx) => {
  const photos = ctx.loadJson('photos.json', { photos: {} }).photos;
  ctx.placeHooks.push((list) => {
    for (const p of list) if (photos[p.id]) p.photos = [...p.photos, ...photos[p.id]];
    return list;
  });
};
