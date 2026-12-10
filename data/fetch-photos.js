// Finds freely licensed photos for each place on Wikimedia Commons and writes data/photos.json.
// Sources, most reliable first:
//   1. OSM tag wikidata  -> the item's main image (P18)
//   2. OSM tag wikimedia_commons -> that file, or the first files in that category
//   3. Commons photos taken within 400 m whose file name shares a distinctive word with the place name
// Only the links and credits are stored; the images are served by upload.wikimedia.org.
// Run: node data/fetch-photos.js   (about 2 minutes, light on network, CPU barely used)
const fs = require('fs');
const path = require('path');

const API = 'https://commons.wikimedia.org/w/api.php';
const UA = 'MichuStaysPrototype/0.1 (local prototype; no contact)';
const { places, cities } = JSON.parse(fs.readFileSync(path.join(__dirname, 'ethiopia.json'), 'utf8'));
const matcher = require('./filter-photos').makeMatcher(places, cities.map((c) => c.city));
const rawTags = new Map(JSON.parse(fs.readFileSync(path.join(__dirname, 'raw', 'osm_ethiopia_stays.json'), 'utf8'))
  .elements.map((e) => [`${e.type[0]}${e.id}`, e.tags]));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, params, tries = 6) {
  const u = new URL(url);
  for (const [k, v] of Object.entries({ format: 'json', formatversion: 2, maxlag: 5, ...params })) u.searchParams.set(k, v);
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': UA } });
      if (r.status === 429 || r.status >= 500) {
        const wait = Number(r.headers.get('retry-after')) || 5 * (i + 1);
        console.log(`  rate limited, waiting ${wait}s`);
        await sleep(wait * 1000);
        continue;
      }
      return await r.json();
    } catch (e) { if (i === tries - 1) throw e; await sleep(2000 * (i + 1)); }
  }
  throw new Error('gave up after retries');
}
async function pool(items, n, fn) {
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) {
      const it = items[i++];
      try { await fn(it); } catch (e) { /* skip this one */ }
      if (++done % 50 === 0) console.log(`  ${done}/${items.length}`);
      await sleep(250);
    }
  }));
}

const GENERIC = new Set('hotel hotels guest house guesthouse pension apartment apartments resort lodge motel hostel international inn suites suite the and plc spa addis ababa ethiopia new grand view city international'.split(' '));
const words = (s) => s.toLowerCase().normalize('NFD').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length >= 4 && !GENERIC.has(w));
const BAD_FILE = /\.(svg|pdf|tif|tiff|ogg|ogv|webm|djvu)$|map|logo|flag|locator|plan\b/i;

const found = new Map(); // placeId -> Set of "File:..." titles
const add = (id, title) => { if (!title || BAD_FILE.test(title)) return; if (!found.has(id)) found.set(id, new Set()); found.get(id).add(title.startsWith('File:') ? title : 'File:' + title); };

(async () => {
  // 1. Wikidata main image.
  const wd = places.filter((p) => rawTags.get(p.id)?.wikidata);
  for (let i = 0; i < wd.length; i += 50) {
    const batch = wd.slice(i, i + 50);
    const j = await get('https://www.wikidata.org/w/api.php', { action: 'wbgetentities', props: 'claims', ids: batch.map((p) => rawTags.get(p.id).wikidata).join('|') });
    for (const p of batch) {
      const claims = j.entities?.[rawTags.get(p.id).wikidata]?.claims?.P18 || [];
      claims.slice(0, 3).forEach((c) => add(p.id, c.mainsnak?.datavalue?.value));
    }
  }
  console.log(`wikidata: ${found.size} places with photos`);

  // 2. Commons tag.
  for (const p of places) {
    const tag = rawTags.get(p.id)?.wikimedia_commons;
    if (!tag) continue;
    if (/^File:/i.test(tag)) add(p.id, tag);
    else if (/^Category:/i.test(tag)) {
      const j = await get(API, { action: 'query', list: 'categorymembers', cmtitle: tag, cmtype: 'file', cmlimit: 6 });
      (j.query?.categorymembers || []).forEach((m) => add(p.id, m.title));
    }
  }
  console.log(`+commons tag: ${found.size} places`);

  // 3. Nearby photos whose name matches the place.
  // One search per ~9 km map square instead of one per place, to stay polite to the API.
  // A square that hits the 500-photo cap is split into four smaller ones.
  const toKm = (a, b, c, d) => Math.hypot((c - a) * 111, (d - b) * 111 * Math.cos((a * Math.PI) / 180));
  const cells = new Map();
  const CELL = 0.08;
  for (const p of places) {
    if (!matcher.key(p.title).length) continue;
    const k = `${Math.floor(p.lat / CELL)}|${Math.floor(p.lng / CELL)}`;
    if (!cells.has(k)) cells.set(k, []);
    cells.get(k).push(p);
  }
  async function searchCell(lat, lng, size, group, depth) {
    const radius = Math.min(10000, Math.ceil(size * 111000 * 0.75));
    const j = await get(API, { action: 'query', list: 'geosearch', gscoord: `${lat + size / 2}|${lng + size / 2}`, gsradius: radius, gsnamespace: 6, gslimit: 500 });
    const hits = j.query?.geosearch || [];
    if (hits.length >= 500 && depth < 3) {
      const half = size / 2;
      for (const [dy, dx] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
        const sub = group.filter((p) => p.lat >= lat + dy * half && p.lat < lat + (dy + 1) * half && p.lng >= lng + dx * half && p.lng < lng + (dx + 1) * half);
        if (sub.length) await searchCell(lat + dy * half, lng + dx * half, half, sub, depth + 1);
      }
      return;
    }
    for (const p of group) {
      for (const g of hits) {
        if (toKm(p.lat, p.lng, g.lat, g.lon) > 0.4) continue;
        if (matcher.matches(p.title, g.title)) add(p.id, g.title);
      }
    }
  }
  console.log(`geosearch over ${cells.size} map squares…`);
  await pool([...cells.entries()], 2, async ([k, group]) => {
    const [a, b] = k.split('|').map(Number);
    await searchCell(a * CELL, b * CELL, CELL, group, 0);
  });
  console.log(`+geosearch: ${found.size} places`);

  // 4. Image URLs and credits (licence, author) for every file.
  const allFiles = [...new Set([...found.values()].flatMap((s) => [...s]))];
  const info = new Map();
  for (let i = 0; i < allFiles.length; i += 40) {
    const j = await get(API, { action: 'query', prop: 'imageinfo', iiprop: 'url|extmetadata|mime', iiurlwidth: 900, titles: allFiles.slice(i, i + 40).join('|') });
    for (const pg of j.query?.pages || []) {
      const ii = pg.imageinfo?.[0];
      if (!ii || !/^image\/(jpeg|png|webp)$/.test(ii.mime)) continue;
      const m = ii.extmetadata || {};
      const strip = (s) => (s || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
      info.set(pg.title, {
        src: ii.thumburl || ii.url,
        page: ii.descriptionurl,
        author: strip(m.Artist?.value).slice(0, 120) || 'Unknown author',
        license: strip(m.LicenseShortName?.value) || 'See file page',
      });
    }
  }

  const out = {};
  for (const [id, set] of found) {
    const list = [...set].map((t) => info.get(t.replace(/_/g, ' '))).filter(Boolean).slice(0, 5);
    if (list.length) out[id] = list;
  }
  fs.writeFileSync(path.join(__dirname, 'photos.json'), JSON.stringify({ source: 'Wikimedia Commons', fetched: new Date().toISOString().slice(0, 10), photos: out }, null, 1));
  console.log(`done: ${Object.keys(out).length} places have photos (${Object.values(out).flat().length} photos)`);
})();
