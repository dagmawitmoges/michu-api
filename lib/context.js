// Shared state and helpers for Michu's server features (lib/features/*.js).
// Each feature module receives this context and registers routes and hooks on it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const STATUS = Symbol('status');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function createContext(root) {
  const DATA = path.join(root, 'data');
  const data = JSON.parse(fs.readFileSync(path.join(DATA, 'ethiopia.json'), 'utf8'));
  // Things people create (requests, listings, reviews, photos) live in RUNTIME. Point MICHU_DATA_DIR at a persistent
  // disk (e.g. /var/data on Render) so they survive restarts; without it they live in ./data.
  let RUNTIME = process.env.MICHU_DATA_DIR || DATA;
  try { fs.mkdirSync(RUNTIME, { recursive: true }); fs.accessSync(RUNTIME, fs.constants.W_OK); }
  catch (e) { console.warn(`MICHU_DATA_DIR ${RUNTIME} is not writable, using ${DATA}`); RUNTIME = DATA; }

  const ctx = {
    root, DATA, RUNTIME, data, HttpError,
    base: data.places.map((p) => ({ ...p, photos: [] })),
    places: [], byId: new Map(),
    placeHooks: [],   // (list) => list   change or extend the live listing set
    detailHooks: [],  // (place) => object  extra fields on GET /api/listings/:id
    scoreHooks: [],   // (place) => number  boosts "most complete" ordering
    routes: [],
  };
  ctx.baseById = new Map(ctx.base.map((p) => [p.id, p]));
  ctx.townByName = new Map(data.cities.map((c) => [c.city, c]));
  ctx.types = [...new Set(ctx.base.map((p) => p.type))];

  ctx.hash = (v) => crypto.createHash('sha256').update(String(v)).digest('hex');
  ctx.token = (bytes = 16) => crypto.randomBytes(bytes).toString('hex');
  ctx.status = (code, body) => ({ [STATUS]: code, body });
  ctx.str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

  ctx.loadJson = (name, fallback) => {
    for (const dir of [RUNTIME, DATA]) {
      const f = path.join(dir, name);
      if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
    }
    return fallback;
  };
  ctx.saveJson = (name, obj) => {
    const f = path.join(RUNTIME, name);
    fs.writeFileSync(f + '.tmp', JSON.stringify(obj, null, 1));
    fs.renameSync(f + '.tmp', f); // atomic replace, so a crash never leaves half a file
  };

  ctx.rebuild = () => {
    let list = ctx.base.map((p) => ({ ...p }));
    for (const hook of ctx.placeHooks) list = hook(list) || list;
    ctx.places = list;
    ctx.byId = new Map(list.map((p) => [p.id, p]));
  };

  ctx.richness = (p) => (p.photos.length ? 4 : 0) + (p.phone ? 3 : 0) + (p.website ? 2 : 0) + (p.email ? 1 : 0) +
    (p.stars ? 2 : 0) + (p.nameAm ? 1 : 0) + p.amenities.length + ctx.scoreHooks.reduce((a, h) => a + h(p), 0);

  ctx.card = ({ description, address, email, operator, osm, photos, ...rest }) =>
    ({ ...rest, photos: photos.slice(0, 1), photoCount: photos.length, hasContact: !!(rest.phone || rest.website || email) });

  // Behind Render's proxy the visitor's address is the first X-Forwarded-For entry.
  ctx.clientIp = (req) => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?';
  const buckets = new Map();
  // ctx.rateLimit(req, 'booking', 20, 3600e3): at most 20 per hour per visitor, else a 429 with a plain message.
  ctx.rateLimit = (req, name, max, windowMs, what = 'requests') => {
    const key = name + ':' + ctx.clientIp(req), now = Date.now();
    let b = buckets.get(key);
    if (!b || now - b.start >= windowMs) { b = { start: now, n: 0 }; buckets.set(key, b); }
    if (++b.n > max) throw new HttpError(429, `Too many ${what} from your connection. Please try again later.`);
    if (buckets.size > 5000) for (const [k, v] of buckets) if (now - v.start >= windowMs) buckets.delete(k);
  };
  // Ethiopia is UTC+3, so "today" for a guest here is not always today in UTC.
  ctx.today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);

  ctx.send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(JSON.stringify(body));
  };

  ctx.readJson = (req, limit = 1e5) => new Promise((resolve, reject) => {
    let size = 0, tooBig = false; const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (tooBig) return; // keep draining so the client can read our 413 instead of a dropped connection
      if (size > limit) { tooBig = true; chunks.length = 0; reject(new HttpError(413, 'The upload is too large. Try fewer or smaller photos.')); } else chunks.push(c);
    });
    req.on('end', () => {
      if (tooBig) return;
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
      } catch { reject(new HttpError(400, 'Invalid JSON')); }
    });
    req.on('error', reject);
  });

  // route('GET', '/api/x/([a-z]+)', handler) — handler gets { req, res, url, q, params }
  // and returns a body (200) or ctx.status(code, body).
  ctx.route = (method, pattern, handler) => ctx.routes.push({ method, re: new RegExp('^' + pattern + '$'), handler });

  ctx.dispatch = async (req, res, url) => {
    for (const r of ctx.routes) {
      if (r.method !== req.method) continue;
      const m = url.pathname.match(r.re);
      if (!m) continue;
      const out = await r.handler({ req, res, url, q: url.searchParams, params: m.slice(1) });
      if (res.writableEnded) return true;
      if (out && out[STATUS]) ctx.send(res, out[STATUS], out.body);
      else ctx.send(res, 200, out ?? {});
      return true;
    }
    if (ctx.routes.some((r) => r.method !== req.method && r.re.test(url.pathname))) { res.setHeader('Allow', [...new Set(ctx.routes.filter((r) => r.re.test(url.pathname)).map((r) => r.method))].join(', ')); ctx.send(res, 405, { error: 'Method not allowed' }); return true; }
    return false;
  };

  return ctx;
}

module.exports = { createContext, HttpError };
