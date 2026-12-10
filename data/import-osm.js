// Turns the raw OpenStreetMap downloads into data/ethiopia.json for the app.
// Data © OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright).
// Run: node data/import-osm.js
const fs = require('fs');
const path = require('path');

const raw = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, 'raw', f), 'utf8')).elements;
const ETHIOPIC = /[ሀ-፿]/;

const TYPE = { hotel: 'Hotel', apartment: 'Apartment', guest_house: 'Guest house', motel: 'Motel', hostel: 'Hostel', chalet: 'Chalet', resort: 'Resort' };
const PALETTE = {
  Hotel: ['#fde3e3', '#d62828'], Apartment: ['#d6e3ef', '#3d6a92'], 'Guest house': ['#efe2c6', '#a27a2b'],
  Motel: ['#e6d6ec', '#7a4f8c'], Hostel: ['#d3ece9', '#2f7f77'], Chalet: ['#d8e6d3', '#4e7d57'], Resort: ['#d3ece9', '#2f7f77'],
};

// Common English spellings travellers search for.
const SPELLING = { "mek'elē": 'Mekelle', mekele: 'Mekelle', gonder: 'Gondar', 'dabra galaan': 'Debre Gelan', asela: 'Asella', 'wolayta sodo': 'Wolaita Sodo', 'debre zeyit': 'Bishoftu', shaashamannee: 'Shashemene', 'dabra birhaan': 'Debre Birhan', 'mizan teferi': 'Mizan Aman', 'dire dawa': 'Dire Dawa' };
const fixName = (n) => (n ? SPELLING[n.toLowerCase()] || n : n);

// Towns: keep only places with an Ethiopic-script name (the bounding box also covers neighbours).
const towns = raw('osm_ethiopia_towns.json')
  .filter((t) => t.tags.name && (ETHIOPIC.test(t.tags.name) || ETHIOPIC.test(t.tags['name:am'] || '') || t.tags['name:om']))
  .map((t) => ({
    name: fixName(t.tags['name:en'] || t.tags.int_name || t.tags['name:om'] || t.tags['name:so'] ||
      (ETHIOPIC.test(t.tags.name) ? t.tags['name:de'] || t.tags['name:fr'] || null : t.tags.name)),
    am: ((t.tags['name:am'] || (ETHIOPIC.test(t.tags.name) ? t.tags.name : '')).match(/[ሀ-፿\s]+/g) || []).join('').trim() || null,
    city: t.tags.place === 'city', lat: t.lat, lng: t.lon,
  }))
  .filter((t) => t.name);

function km(a, b, c, d) {
  const R = 6371, r = Math.PI / 180;
  const x = Math.sin(((c - a) * r) / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(((d - b) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
function nearestTown(lat, lng) {
  let best = null, bestScore = Infinity;
  for (const t of towns) {
    const dist = km(lat, lng, t.lat, t.lng);
    const score = t.city ? dist / 2 : dist; // cities pull further than towns (their edges sprawl)
    if (score < bestScore) { bestScore = score; best = { ...t, dist }; }
  }
  return best && best.dist <= 40 ? best : null;
}

const clean = (s) => (s || '').trim() || null;
const url = (s) => { s = clean(s); if (!s) return null; return /^https?:\/\//i.test(s) ? s : 'https://' + s; };

const places = [];
for (const e of raw('osm_ethiopia_stays.json')) {
  const t = e.tags;
  const name = clean(t['name:en']) || clean(t.name);
  if (!name) continue; // unnamed entries are not useful to travellers
  const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
  if (lat == null) continue;
  const type = TYPE[t.tourism] || 'Hotel';
  const town = nearestTown(lat, lng);
  const amenities = [];
  if (/^(wlan|yes|wifi)$/.test(t.internet_access || '')) amenities.push('Wifi');
  if (t.wheelchair === 'yes') amenities.push('Wheelchair access');
  if (t.smoking === 'no') amenities.push('Non-smoking');
  if (t.swimming_pool === 'yes' || t.leisure === 'swimming_pool') amenities.push('Pool');
  if (t.parking || t.amenity === 'parking') amenities.push('Parking');
  if (t.restaurant === 'yes' || t.amenity === 'restaurant') amenities.push('Restaurant');
  places.push({
    id: `${e.type[0]}${e.id}`, // n123 / w123 / r123, matches the OSM object
    osm: `https://www.openstreetmap.org/${e.type}/${e.id}`,
    title: name,
    nameAm: clean(t['name:am']) || (ETHIOPIC.test(t.name || '') && t.name !== name ? t.name : null),
    type,
    city: town ? town.name : 'Other', // addr:city is too rarely and inconsistently filled to trust
    area: clean(t['addr:subcity']) || clean(t['addr:suburb']) || clean(t['addr:street']) || (town ? town.name : 'Ethiopia'),
    country: 'Ethiopia',
    lat: Math.round(lat * 1e5) / 1e5, lng: Math.round(lng * 1e5) / 1e5,
    stars: Number(t.stars) || null,
    rooms: Number(t.rooms) || null,
    phone: clean(t.phone) || clean(t['contact:phone']),
    email: clean(t.email) || clean(t['contact:email']),
    website: url(t.website) || url(t['contact:website']),
    address: [t['addr:housenumber'], t['addr:street'], t['addr:subcity'], t['addr:kebele'] && `Kebele ${t['addr:kebele']}`].filter(Boolean).join(', ') || null,
    operator: clean(t.operator) || clean(t.brand),
    description: clean(t.description),
    amenities,
    palette: PALETTE[type],
  });
}

// Group stray city spellings onto the town list where they clearly match.
const canon = new Map(towns.map((t) => [t.name.toLowerCase(), t.name]));
for (const p of places) p.city = canon.get(p.city.toLowerCase()) || p.city;

const counts = {};
for (const p of places) counts[p.city] = (counts[p.city] || 0) + 1;
const cities = Object.entries(counts)
  .filter(([c]) => c !== 'Other')
  .sort((a, b) => b[1] - a[1])
  .map(([city, count]) => {
    const t = towns.find((x) => x.name === city);
    return { city, am: t ? t.am : null, count, lat: t ? t.lat : null, lng: t ? t.lng : null };
  });

const out = {
  source: 'OpenStreetMap contributors (ODbL 1.0)',
  downloaded: '2026-12-07',
  count: places.length,
  cities,
  places,
};
fs.writeFileSync(path.join(__dirname, 'ethiopia.json'), JSON.stringify(out, null, 1));
console.log(`places ${places.length}, cities ${cities.length}, unmatched ${counts.Other || 0}`);
console.log('top cities:', cities.slice(0, 15).map((c) => `${c.city} ${c.count}`).join(', '));
const have = (k) => places.filter((p) => p[k]).length;
console.log(`phone ${have('phone')}, website ${have('website')}, email ${have('email')}, stars ${have('stars')}, rooms ${have('rooms')}, amharic ${have('nameAm')}`);
