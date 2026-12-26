// Michu API v1: a read-only public API over data/michu.db (build it with: node tools/build-db.js).
// No key: 60 requests a minute per address. With a key (X-API-Key header): 600. Keys: tools/api-key.js.
const fs = require('fs');
const path = require('path');

const ATTRIBUTION = '© OpenStreetMap contributors (ODbL 1.0). Photos: Wikimedia Commons, licence and author given per photo.';

module.exports = (ctx) => {
  const dbFile = path.join(ctx.DATA, 'michu.db');
  if (!fs.existsSync(dbFile)) { console.log('API v1 is off: run `node tools/build-db.js` to create data/michu.db'); return; }
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(dbFile, { readOnly: true });

  // ---- rate limiting (in memory, per key or address, one-minute windows) ----
  const windows = new Map();
  function limit(req, res) {
    const header = req.headers['x-api-key'];
    const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim(); // set by Render's proxy
    let id = 'ip:' + (fwd || req.socket.remoteAddress || '?'); let max = 60;
    if (header) {
      const h = ctx.hash(String(header));
      const k = ctx.loadJson('api-keys.json', { keys: [] }).keys.find((x) => x.hash === h && x.active);
      if (!k) throw new ctx.HttpError(401, 'Unknown or revoked API key.');
      id = 'key:' + k.id; max = 600;
    }
    const now = Date.now();
    let w = windows.get(id);
    if (!w || now - w.start >= 60000) { w = { start: now, n: 0 }; windows.set(id, w); }
    w.n++;
    res.setHeader('X-RateLimit-Limit', max);
    res.setHeader('X-RateLimit-Remaining', Math.max(0, max - w.n));
    if (windows.size > 5000) for (const [k, v] of windows) if (now - v.start >= 60000) windows.delete(k);
    return w.n > max ? Math.ceil((60000 - (now - w.start)) / 1000) : 0;
  }

  const get = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);

  function summary(r) {
    const photo = get('SELECT src, page, author, licence FROM photos WHERE place_id = ? ORDER BY id LIMIT 1', r.id);
    return {
      id: r.id, name: r.title, name_am: r.name_am, type: r.type, town: r.city, area: r.area, lat: r.lat, lng: r.lng,
      stars: r.stars, completeness: r.completeness, has_phone: !!r.has_phone, has_photo: !!photo,
      photo: photo ? { url: photo.src, page: photo.page, author: photo.author, licence: photo.licence } : null,
    };
  }

  function route(pattern, handler) {
    ctx.route('GET', pattern, (c) => {
      const wait = limit(c.req, c.res);
      c.res.setHeader('Access-Control-Allow-Origin', '*');
      if (wait) { c.res.setHeader('Retry-After', wait); return ctx.status(429, { error: 'Too many requests. Slow down or use an API key.', retry_after_seconds: wait }); }
      return handler(c);
    });
  }

  route('/api/v1', () => ({
    name: 'Michu API v1', read_only: true, attribution: ATTRIBUTION,
    endpoints: ['/api/v1/places', '/api/v1/places/{id}', '/api/v1/towns', '/api/v1/meta'], docs: 'docs/api-v1.md',
  }));

  route('/api/v1/meta', () => ({
    attribution: ATTRIBUTION,
    counts: {
      places: get('SELECT COUNT(*) n FROM places').n, towns: get('SELECT COUNT(*) n FROM towns').n,
      with_phone: get("SELECT COUNT(DISTINCT place_id) n FROM contacts WHERE kind = 'phone'").n,
      with_website: get("SELECT COUNT(DISTINCT place_id) n FROM contacts WHERE kind = 'website'").n,
      with_photo: get('SELECT COUNT(DISTINCT place_id) n FROM photos').n,
    },
    types: all('SELECT type, COUNT(*) AS places FROM places GROUP BY type ORDER BY places DESC'),
    sources: all('SELECT id, name, licence, url, fetched FROM sources'),
  }));

  route('/api/v1/towns', () => ({ attribution: ATTRIBUTION, towns: all('SELECT city AS town, name_am, stays AS places, lat, lng FROM towns ORDER BY stays DESC') }));

  route('/api/v1/places', ({ q }) => {
    const where = []; const args = [];
    const text = (q.get('q') || '').trim();
    if (text) { where.push("(p.title LIKE ? ESCAPE '\\' OR p.name_am LIKE ? ESCAPE '\\')"); const l = '%' + text.replace(/[\\%_]/g, '\\$&') + '%'; args.push(l, l); }
    if (q.get('town')) { where.push('p.city = ? COLLATE NOCASE'); args.push(q.get('town')); }
    const types = (q.get('type') || '').split(',').filter(Boolean);
    if (types.length) { where.push(`p.type IN (${types.map(() => '?').join(',')})`); args.push(...types); }
    for (const h of (q.get('has') || '').split(',').filter(Boolean)) {
      if (h === 'photos') where.push('EXISTS (SELECT 1 FROM photos x WHERE x.place_id = p.id)');
      else if (['phone', 'email', 'website'].includes(h)) { where.push('EXISTS (SELECT 1 FROM contacts x WHERE x.place_id = p.id AND x.kind = ?)'); args.push(h); }
      else throw new ctx.HttpError(400, 'has= accepts phone, email, website, photos.');
    }
    const stars = Number(q.get('min_stars'));
    if (stars > 0) { where.push('p.stars >= ?'); args.push(stars); }
    const order = q.get('sort') === 'name' ? 'p.title COLLATE NOCASE' : 'p.completeness DESC, p.title COLLATE NOCASE';
    const per = Math.min(100, Math.max(1, parseInt(q.get('per_page'), 10) || 24));
    const page = Math.max(1, parseInt(q.get('page'), 10) || 1);
    const clause = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const total = get(`SELECT COUNT(*) n FROM places p ${clause}`, ...args).n;
    const rows = all(`SELECT p.*, EXISTS (SELECT 1 FROM contacts c WHERE c.place_id = p.id AND c.kind = 'phone') AS has_phone
      FROM places p ${clause} ORDER BY ${order} LIMIT ? OFFSET ?`, ...args, per, (page - 1) * per);
    return { attribution: ATTRIBUTION, total, page, per_page: per, pages: Math.ceil(total / per), places: rows.map(summary) };
  });

  route('/api/v1/places/([A-Za-z0-9._~-]+)', ({ params }) => {
    const r = get('SELECT * FROM places WHERE id = ?', params[0]);
    if (!r) return ctx.status(404, { error: 'No such place.' });
    const contacts = all('SELECT kind, value FROM contacts WHERE place_id = ?', r.id);
    const list = (k) => contacts.filter((c) => c.kind === k).map((c) => c.value);
    const src = get('SELECT id, name, licence, url, fetched FROM sources WHERE id = ?', r.source_id);
    return {
      attribution: ATTRIBUTION,
      place: {
        id: r.id, name: r.title, name_am: r.name_am, type: r.type, town: r.city, area: r.area, country: r.country,
        lat: r.lat, lng: r.lng, stars: r.stars, rooms: r.rooms, address: r.address, operator: r.operator, description: r.description,
        contacts: { phones: list('phone'), emails: list('email'), websites: list('website') },
        amenities: all('SELECT name FROM amenities WHERE place_id = ? ORDER BY name', r.id).map((a) => a.name),
        photos: all('SELECT src, page, author, licence FROM photos WHERE place_id = ? ORDER BY id', r.id).map((p) => ({ url: p.src, page: p.page, author: p.author, licence: p.licence })),
        completeness: r.completeness, source: src, osm_url: r.osm_url,
      },
    };
  });
};
