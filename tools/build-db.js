// Builds data/michu.db (SQLite) from data/ethiopia.json (OpenStreetMap) and data/photos.json (Wikimedia Commons).
// Run: node tools/build-db.js        Needs Node 22.5 or newer (built-in node:sqlite, no packages).
// The database is generated, so it is not committed: rebuild it whenever the JSON files change.
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA = path.join(__dirname, '..', 'data');
const out = path.join(DATA, 'michu.db');
for (const f of [out, out + '-wal', out + '-shm', out + '-journal']) if (fs.existsSync(f)) fs.rmSync(f);

const osm = JSON.parse(fs.readFileSync(path.join(DATA, 'ethiopia.json'), 'utf8'));
const photosFile = path.join(DATA, 'photos.json');
const commons = fs.existsSync(photosFile) ? JSON.parse(fs.readFileSync(photosFile, 'utf8')) : { photos: {}, fetched: null };

const webFile = path.join(DATA, 'website-facts.json');
const web = fs.existsSync(webFile) ? JSON.parse(fs.readFileSync(webFile, 'utf8')) : { results: {} };

const db = new DatabaseSync(out);
db.exec(`
  PRAGMA foreign_keys = ON;
  CREATE TABLE sources (id TEXT PRIMARY KEY, name TEXT NOT NULL, licence TEXT NOT NULL, url TEXT, fetched TEXT);
  CREATE TABLE towns (city TEXT PRIMARY KEY, name_am TEXT, stays INTEGER NOT NULL, lat REAL, lng REAL);
  CREATE TABLE places (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, name_am TEXT, type TEXT NOT NULL,
    city TEXT NOT NULL, area TEXT, country TEXT NOT NULL, lat REAL, lng REAL,
    stars INTEGER, rooms INTEGER, address TEXT, operator TEXT, description TEXT,
    osm_url TEXT, source_id TEXT NOT NULL REFERENCES sources(id), completeness INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE contacts (
    place_id TEXT NOT NULL REFERENCES places(id), kind TEXT NOT NULL CHECK (kind IN ('phone','email','website')),
    value TEXT NOT NULL, source_id TEXT NOT NULL REFERENCES sources(id), PRIMARY KEY (place_id, kind, value)
  );
  CREATE TABLE amenities (place_id TEXT NOT NULL REFERENCES places(id), name TEXT NOT NULL, PRIMARY KEY (place_id, name));
  CREATE TABLE photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, place_id TEXT NOT NULL REFERENCES places(id),
    src TEXT NOT NULL, page TEXT, author TEXT, licence TEXT, source_id TEXT NOT NULL REFERENCES sources(id)
  );
  CREATE INDEX places_city ON places(city);
  CREATE INDEX places_type ON places(type);
  CREATE INDEX photos_place ON photos(place_id);
  CREATE INDEX contacts_place ON contacts(place_id);
`);

db.prepare('INSERT INTO sources VALUES (?,?,?,?,?)').run('osm', 'OpenStreetMap contributors', 'ODbL 1.0', 'https://www.openstreetmap.org/copyright', osm.downloaded);
db.prepare('INSERT INTO sources VALUES (?,?,?,?,?)').run('website', 'The place\'s own website (public contact facts only)', 'Facts, not copied text or photos', null, web.updated || null);
db.prepare('INSERT INTO sources VALUES (?,?,?,?,?)').run('commons', 'Wikimedia Commons', 'Per photo (see photos.licence)', 'https://commons.wikimedia.org', commons.fetched);

// Ethiopian numbers as +251XXXXXXXXX where we can tell, otherwise left as written.
function phones(raw) {
  return String(raw || '').split(/[;,/]|\s{2,}/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const d = s.replace(/[^\d+]/g, '');
    if (/^\+251\d{9}$/.test(d)) return d;
    if (/^251\d{9}$/.test(d)) return '+' + d;
    if (/^0\d{9}$/.test(d)) return '+251' + d.slice(1);
    return s;
  });
}

const insPlace = db.prepare('INSERT INTO places VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
const insContact = db.prepare('INSERT OR IGNORE INTO contacts VALUES (?,?,?,?)');
const insAmenity = db.prepare('INSERT OR IGNORE INTO amenities VALUES (?,?)');
const insPhoto = db.prepare('INSERT INTO photos (place_id, src, page, author, licence, source_id) VALUES (?,?,?,?,?,?)');
const insTown = db.prepare('INSERT INTO towns VALUES (?,?,?,?,?)');

db.exec('BEGIN');
for (const c of osm.cities) insTown.run(c.city, c.am || null, c.count, c.lat ?? null, c.lng ?? null);
let nPhotos = 0;
for (const p of osm.places) {
  const ph = phones(p.phone);
  const w = web.results[p.id] && web.results[p.id].status === 'ok' ? web.results[p.id] : null;
  const wPh = w ? w.phones.filter((v) => !ph.includes(v)) : [];
  const wEm = w ? w.emails.filter((v) => v !== (p.email || '').toLowerCase()) : [];
  const pics = commons.photos[p.id] || [];
  // Completeness, 0 to 100: how much a guest can act on.
  const score = (ph.length || wPh.length ? 25 : 0) + (p.website ? 15 : 0) + (p.email || wEm.length ? 10 : 0) + (pics.length ? 25 : 0) +
    (p.stars ? 5 : 0) + (p.nameAm ? 5 : 0) + (p.address || (w && w.address) ? 10 : 0) + (p.amenities && p.amenities.length ? 5 : 0);
  insPlace.run(p.id, p.title, p.nameAm || null, p.type, p.city, p.area || null, p.country, p.lat, p.lng,
    p.stars ?? null, p.rooms ?? null, p.address || null, p.operator || null, p.description || null, p.osm || null, 'osm', score);
  for (const v of ph) insContact.run(p.id, 'phone', v, 'osm');
  if (p.email) insContact.run(p.id, 'email', p.email, 'osm');
  if (p.website) insContact.run(p.id, 'website', p.website, 'osm');
  for (const v of wPh) insContact.run(p.id, 'phone', v, 'website');
  for (const v of wEm) insContact.run(p.id, 'email', v, 'website');
  for (const a of p.amenities || []) insAmenity.run(p.id, a);
  for (const x of pics) { insPhoto.run(p.id, x.src, x.page || null, x.author || null, x.license || null, 'commons'); nPhotos++; }
}
db.exec('COMMIT');

const n = (sql) => db.prepare(sql).get().n;
console.log(`Built ${path.relative(process.cwd(), out)}: ${n('SELECT COUNT(*) n FROM places')} places, ${n('SELECT COUNT(*) n FROM towns')} towns, ` +
  `${n("SELECT COUNT(DISTINCT place_id) n FROM contacts WHERE kind='phone'")} with a phone, ${nPhotos} photos.`);
db.close();
