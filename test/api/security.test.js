// Security checks: private files stay private, headers are set, bad input is refused, admin routes are locked.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, client } = require('../helpers');

let s, anon;
before(async () => { s = await startServer(); anon = s.client(); });
after(() => s.stop());

// Ask with a raw path, so fetch does not tidy away the "../" first.
const rawGet = (p) => new Promise((resolve, reject) => {
  require('node:http').get({ host: '127.0.0.1', port: s.port, path: p }, (res) => {
    let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, body: b }));
  }).on('error', reject);
});

describe('private files are never served', () => {
  for (const p of ['/../data/users.json', '/..%2fdata%2fusers.json', '/%2e%2e/data/users.json', '/../server.js', '/../lib/context.js', '/../.git/config', '/data/users.json']) {
    test(p, async () => {
      const r = await rawGet(p);
      assert.notEqual(r.status, 200, `${p} returned ${r.status}`);
      assert.ok(!/scrypt|"users"|\[core\]/.test(r.body));
    });
  }
  test('admin login file, user store and proof documents are not reachable', async () => {
    fs.writeFileSync(path.join(s.dataDir, 'secret-check.json'), '{"secret":true}');
    for (const p of ['/uploads/../users.json', '/uploads/secret-check.json', '/private/x.pdf', '/admin-login.txt']) {
      assert.notEqual((await rawGet(p)).status, 200, p);
    }
  });
});

describe('response headers', () => {
  test('pages carry security headers', async () => {
    const h = (await anon.get('/')).headers;
    assert.equal(h.get('x-frame-options'), 'DENY');
    assert.equal(h.get('x-content-type-options'), 'nosniff');
    assert.match(h.get('content-security-policy'), /default-src 'self'/);
    assert.match(h.get('content-security-policy'), /frame-ancestors 'none'/);
  });
  test('API answers are not cached and are JSON', async () => {
    const h = (await anon.get('/api/meta')).headers;
    assert.equal(h.get('cache-control'), 'no-store');
    assert.match(h.get('content-type'), /application\/json/);
  });
  test('HSTS only over HTTPS', async () => {
    assert.equal((await anon.get('/')).headers.get('strict-transport-security'), null);
    assert.match((await anon.get('/', { 'X-Forwarded-Proto': 'https' })).headers.get('strict-transport-security'), /max-age/);
  });
});

describe('bad input', () => {
  test('broken JSON is a clear 400, not a crash', async () => {
    const r = await anon.post('/api/requests', '{not json');
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Invalid JSON');
  });
  test('null and array bodies are refused cleanly', async () => {
    for (const b of ['null', '[]', '"text"', '123']) assert.ok([400, 404].includes((await anon.post('/api/requests', b)).status), b);
  });
  test('a huge body is a 413', async () => {
    const r = await anon.post('/api/feedback', { message: 'x'.repeat(20000) });
    assert.equal(r.status, 413);
  });
  test('server errors never leak a stack trace', async () => {
    const r = await anon.post('/api/report', { listingId: { toString: null } });
    assert.ok(!/at .*\.js:\d+/.test(r.text));
  });
});

describe('sign-in protection', () => {
  test('changing requests without X-Michu are blocked (stops forged forms)', async () => {
    const forged = client(s.base, { michu: false });
    assert.equal((await forged.post('/api/auth/register', {})).status, 403);
    assert.equal((await forged.post('/api/auth/login', {})).status, 403);
  });
  test('owner routes need a sign-in', async () => {
    for (const [m, p] of [['GET', '/api/host/mine'], ['POST', '/api/host/listings'], ['GET', '/api/host/manage?id=x'], ['PUT', '/api/host/manage?id=x'], ['GET', '/api/host/requests?id=x']]) {
      assert.equal((await anon.raw(m, p, m === 'GET' ? undefined : {})).status, 401, `${m} ${p}`);
    }
  });
  test('admin routes need a sign-in', async () => {
    for (const [m, p] of [['GET', '/api/admin/records'], ['GET', '/api/admin/payments'], ['GET', '/api/admin/feedback'], ['GET', '/api/admin/reports'], ['POST', '/api/admin/review'], ['POST', '/api/admin/verify'], ['POST', '/api/admin/demo/reset']]) {
      assert.equal((await anon.raw(m, p, m === 'GET' ? undefined : {})).status, 401, `${m} ${p}`);
    }
  });
  test('a fake or expired session cookie is ignored', async () => {
    const r = await anon.get('/api/auth/me', { Cookie: 'michu_sid=' + 'a'.repeat(64) });
    assert.equal(r.body.user, null);
  });
  test('demo mode never hands out the admin password', async () => {
    const d = await anon.get('/api/demo');
    assert.ok(!JSON.stringify(d.body).includes('Kebele-sunrise-2027'));
  });
});
