// Michu: dependency-free Node server.
// Core: static files, uploaded photos and a feature loader. Every feature lives in
// lib/features/NN-name.js (server) and public/modules/NN-name.js (browser), loaded in name order.
// Listing data © OpenStreetMap contributors (ODbL 1.0).
const http = require('http');
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');
const { createContext } = require('./lib/context');

const PORT = process.env.PORT || 5180;
const PUBLIC = path.join(__dirname, 'public');

const FEATURES = path.join(__dirname, 'lib', 'features');
const MODULES = path.join(PUBLIC, 'modules');

const ctx = createContext(__dirname);
const UPLOADS = path.join(ctx.RUNTIME, 'uploads');
const loaded = fs.existsSync(FEATURES) ? fs.readdirSync(FEATURES).filter((f) => f.endsWith('.js')).sort() : [];
for (const f of loaded) require(path.join(FEATURES, f))(ctx);
ctx.rebuild();

// The browser asks which feature modules exist, so adding a feature never edits shared files.
ctx.route('GET', '/api/modules', () => {
  if (!fs.existsSync(MODULES)) return [];
  return fs.readdirSync(MODULES).filter((f) => f.endsWith('.js')).sort().map((f) => ({
    js: `/modules/${f}`,
    css: fs.existsSync(path.join(MODULES, f.replace(/\.js$/, '.css'))) ? `/modules/${f.replace(/\.js$/, '.css')}` : null,
  }));
});

const CSP = ["default-src 'self'", "script-src 'self' https://cdn.jsdelivr.net", "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "img-src 'self' data: blob: https://*.wikimedia.org https://*.tile.openstreetmap.org https://tile.openstreetmap.org https://cdn.jsdelivr.net", "connect-src 'self'",
  "font-src 'self' data:", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/manifest+json', '.txt': 'text/plain',
  '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    try {
      if (!(await ctx.dispatch(req, res, url))) ctx.send(res, 404, { error: 'Not found' });
    } catch (e) {
      if (!e.status) console.error(e);
      if (!res.writableEnded) ctx.send(res, e.status || 500, { error: e.status ? e.message : 'Server error' });
    }
    return;
  }
  let file;
  const up = url.pathname.match(/^\/uploads\/([a-z0-9-]+\.(jpg|png|webp))$/);
  if (up) file = path.join(UPLOADS, up[1]);
  else {
    file = path.normalize(path.join(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname));
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const headers = { 'Content-Type': type.startsWith('text') ? type + '; charset=utf-8' : type, 'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
      'Content-Security-Policy': CSP, ...(req.headers['x-forwarded-proto'] === 'https' ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}),
      'Cache-Control': /\.(jpg|png|webp)$/.test(file) ? 'public, max-age=86400' : 'no-cache' };
    if (/text|svg/.test(type) && buf.length > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      headers['Content-Encoding'] = 'gzip'; headers.Vary = 'Accept-Encoding';
      res.writeHead(200, headers); return res.end(zlib.gzipSync(buf));
    }
    res.writeHead(200, headers);
    res.end(buf);
  });
}).listen(PORT, () => console.log(`Michu running on http://localhost:${PORT} · ${ctx.places.length} places · features: ${loaded.join(', ') || 'none'}`));
