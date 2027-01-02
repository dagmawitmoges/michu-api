// Forgot password: the reset email, the one-time link, and that the answer never tells who has an account.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, uniqueEmail } = require('../helpers');

let s;
before(async () => { s = await startServer(); });
after(() => s.stop());

const outbox = () => { const f = path.join(s.dataDir, 'outbox.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).mails : []; };
const tokenFor = (email) => { const m = outbox().filter((x) => x.to === email).pop(); return m && /token=([a-f0-9]{64})/.exec(m.text)[1]; };
async function owner() {
  const c = s.client(), email = uniqueEmail();
  assert.equal((await c.post('/api/auth/register', { name: 'Hanna Tesfaye', email, phone: '0911 234 567', password: 'Bole-morning-2027', agree: true })).status, 201);
  return { c, email };
}

test('same answer for a known and an unknown email, and only the known one gets mail', async () => {
  const { email } = await owner();
  const a = await s.client().post('/api/auth/forgot', { email });
  const b = await s.client().post('/api/auth/forgot', { email: uniqueEmail() });
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  assert.equal(a.body.message, b.body.message);
  assert.ok(tokenFor(email));
});

test('the link sets a new password once, signs out other sessions, and cannot be reused', async () => {
  const { c, email } = await owner();
  await s.client().post('/api/auth/forgot', { email });
  const token = tokenFor(email);
  const weak = await s.client().post('/api/auth/reset', { token, password: 'short' });
  assert.equal(weak.status, 400);
  const ok = await s.client().post('/api/auth/reset', { token, password: 'New-terrace-2027' });
  assert.equal(ok.status, 200);
  assert.equal((await c.get('/api/auth/me')).body.user, null, 'old session is signed out');
  assert.equal((await s.client().post('/api/auth/login', { email, password: 'Bole-morning-2027' })).status, 401);
  assert.equal((await s.client().post('/api/auth/login', { email, password: 'New-terrace-2027' })).status, 200);
  assert.equal((await s.client().post('/api/auth/reset', { token, password: 'Another-pass-2027' })).status, 400, 'a used link is dead');
});

test('a new link replaces the old one; bad tokens and requests without the Michu header are refused', async () => {
  const { email } = await owner();
  await s.client().post('/api/auth/forgot', { email }); const first = tokenFor(email);
  await s.client().post('/api/auth/forgot', { email }); const second = tokenFor(email);
  assert.notEqual(first, second);
  assert.equal((await s.client().post('/api/auth/reset', { token: first, password: 'Lake-tana-2027x' })).status, 400);
  assert.equal((await s.client().post('/api/auth/reset', { token: 'abc', password: 'Lake-tana-2027x' })).status, 400);
  assert.equal((await s.client({ michu: false }).post('/api/auth/forgot', { email })).status, 403);
  assert.equal((await s.client().post('/api/auth/reset', { token: second, password: 'Lake-tana-2027x' })).status, 200);
});
