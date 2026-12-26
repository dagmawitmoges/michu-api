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

  const ctx = {
    root, DATA, data, HttpError,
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
    const f = path.join(DATA, name);
    return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : fallback;
  };
  ctx.saveJson = (name, obj) => {
    const f = path.join(DATA, name);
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

  ctx.send = (res, status, body) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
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
    return false;
  };

  return ctx;
}

module.exports = { createContext, HttpError };
