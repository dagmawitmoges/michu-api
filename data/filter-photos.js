// Drops photo matches that only share a town/area name with the place (e.g. "Adama" in "Ivon Adama Hotel").
// Used by fetch-photos.js and runnable on its own: node data/filter-photos.js
const fs = require('fs');
const path = require('path');

const GENERIC = new Set(('hotel hotels guest house guesthouse pension apartment apartments appartments resort lodge motel hostel ' +
  'international inn suites suite the and plc spa new grand view city long term bistro community port falls lake ' +
  'national park road ethiopia ethiopian ' +
  // place names missing from the town list
  'konso gorgora jigjiga awra amba langano tana').split(' '));
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length >= 4);

function makeMatcher(placesList, townNames) {
  const placeWords = new Set(townNames.flatMap(norm));
  for (const p of placesList) { norm(p.city).forEach((w) => placeWords.add(w)); norm(p.area || '').forEach((w) => placeWords.add(w)); }
  const key = (title) => norm(title).filter((w) => !GENERIC.has(w) && !placeWords.has(w));
  const fileWords = (file) => new Set(norm(decodeURIComponent(file).replace(/^File:/, '').replace(/\.\w+$/, '').replace(/_/g, ' ')));
  return { key, matches: (title, file) => { const k = key(title); const f = fileWords(file); return k.length > 0 && k.some((w) => f.has(w)); } };
}
module.exports = { makeMatcher };

if (require.main === module) {
  const dir = __dirname;
  const { places, cities } = JSON.parse(fs.readFileSync(path.join(dir, 'ethiopia.json'), 'utf8'));
  const raw = JSON.parse(fs.readFileSync(path.join(dir, 'raw', 'osm_ethiopia_stays.json'), 'utf8')).elements;
  const tagged = new Set(raw.filter((e) => e.tags.wikidata || e.tags.wikimedia_commons).map((e) => `${e.type[0]}${e.id}`));
  const m = makeMatcher(places, cities.map((c) => c.city));
  const file = path.join(dir, 'photos.json');
  const pj = JSON.parse(fs.readFileSync(file, 'utf8'));
  const byId = new Map(places.map((p) => [p.id, p]));
  let before = 0, after = 0;
  for (const [id, list] of Object.entries(pj.photos)) {
    before += list.length;
    const keep = tagged.has(id) ? list : list.filter((ph) => m.matches(byId.get(id).title, ph.page.split('File:')[1] || ''));
    if (keep.length) { pj.photos[id] = keep; after += keep.length; } else delete pj.photos[id];
  }
  fs.writeFileSync(file, JSON.stringify(pj, null, 1));
  console.log(`photos ${before} -> ${after}, places with photos: ${Object.keys(pj.photos).length}`);
  for (const [id, list] of Object.entries(pj.photos)) console.log(' ', byId.get(id).title, '|', byId.get(id).city, '|', list.length, '|', decodeURIComponent(list[0].page.split('File:')[1]).slice(0, 55));
}
