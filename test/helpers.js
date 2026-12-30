// Test helpers: start a real Michu server on a free port with a throwaway data folder,
// and talk to it like a browser would (cookies, the X-Michu header, a visitor address).
// Nothing here touches data/ except reading the committed listing files.
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const ADMIN = { email: 'admin@michu.test', password: 'Kebele-sunrise-2027' };
const DEMO = { email: 'demo-owner@michu.test', password: 'Demo-owner-2027' };

// API v1 reads data/michu.db. It is generated, not committed, so build it once if it is missing.
function ensureDb() {
  if (!fs.existsSync(path.join(ROOT, 'data', 'michu.db'))) execFileSync(process.execPath, [path.join(ROOT, 'tools', 'build-db.js')], { stdio: 'ignore' });
}

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.unref();
  s.on('error', reject);
  s.listen(0, () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// Each test gets its own visitor address, so per-visitor rate limits never leak between tests.
const randomIp = () => `10.${crypto.randomInt(256)}.${crypto.randomInt(256)}.${crypto.randomInt(1, 255)}`;

async function startServer(env = {}) {
  ensureDb();
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'michu-test-'));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: {
      PATH: process.env.PATH, PORT: String(port), MICHU_DATA_DIR: dataDir, MICHU_DEMO: '1',
      MICHU_ADMIN_EMAIL: ADMIN.email, MICHU_ADMIN_PASSWORD: ADMIN.password, MICHU_INSECURE_COOKIES: '1', ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;

  // Ready when the API answers and the admin and demo accounts (made just after start) can sign in.
  const deadline = Date.now() + 20000;
  for (;;) {
    if (child.exitCode !== null) throw new Error('Michu exited during start:\n' + log);
    try {
      const a = client(base), d = client(base);
      if ((await a.post('/api/auth/login', ADMIN)).status === 200 && (await d.post('/api/auth/login', DEMO)).status === 200) break;
    } catch { /* not listening yet */ }
    if (Date.now() > deadline) { child.kill(); throw new Error('Michu did not start in time:\n' + log); }
    await new Promise((r) => setTimeout(r, 150));
  }

  return {
    base, port, dataDir, log: () => log,
    client: (opts) => client(base, opts),
    async stop() {
      if (child.exitCode === null) { child.kill(); await new Promise((r) => child.once('exit', r)); }
      fs.rmSync(dataDir, { recursive: true, force: true });
    },
  };
}

// A tiny browser: keeps the session cookie, sends X-Michu on changing requests, and uses one visitor address.
function client(base, { ip = randomIp(), michu = true } = {}) {
  let cookie = '';
  async function call(method, url, body, headers = {}) {
    const h = { 'X-Forwarded-For': ip, ...(cookie ? { Cookie: cookie } : {}), ...headers };
    if (michu && method !== 'GET') h['X-Michu'] = '1';
    let payload;
    if (body !== undefined) { payload = typeof body === 'string' ? body : JSON.stringify(body); h['Content-Type'] = 'application/json'; }
    const res = await fetch(base + url, { method, headers: h, body: payload, redirect: 'manual' });
    const set = res.headers.get('set-cookie');
    if (set) {
      const m = /michu_sid=([^;]*)/.exec(set);
      if (m) cookie = m[1] ? `michu_sid=${m[1]}` : '';
    }
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, body: json, text, setCookie: set };
  }
  return {
    ip,
    get cookie() { return cookie; },
    get: (u, h) => call('GET', u, undefined, h),
    post: (u, b, h) => call('POST', u, b ?? {}, h),
    put: (u, b, h) => call('PUT', u, b ?? {}, h),
    del: (u, h) => call('DELETE', u, undefined, h),
    raw: call,
    login: (who) => call('POST', '/api/auth/login', who),
  };
}

// Dates as Michu sees them: Ethiopia is UTC+3.
const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

// Smallest real files, so upload checks see a true image signature.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const PDF = 'data:application/pdf;base64,' + Buffer.from('%PDF-1.4\n%test\n').toString('base64');

let n = 0;
const uniqueEmail = (tag = 'owner') => `${tag}${Date.now()}${n++}@example.com`;

async function newOwner(server, extra = {}) {
  const c = server.client();
  const email = uniqueEmail();
  const res = await c.post('/api/auth/register', { name: 'Test Owner', email, phone: '0911234567', password: 'Long-enough-pass-1', agree: true, ...extra });
  if (res.status !== 201) throw new Error('register failed: ' + res.text);
  return { c, email, user: res.body };
}

const validListing = (over = {}) => ({
  mode: 'new',
  fields: { title: 'Test Garden Guest House', type: 'Guest house', city: 'Addis Ababa', area: 'Bole', phone: '0911234567', priceEtb: 1500, maxGuests: 3, ...(over.fields || {}) },
  photos: [PNG],
  verification: { businessName: 'Test Garden PLC', licenseNo: 'AA/123/2026', relation: 'owner', docs: [PDF] },
  ...over,
});

module.exports = { startServer, client, ADMIN, DEMO, today, addDays, PNG, PDF, uniqueEmail, newOwner, validListing, randomIp, ROOT };
