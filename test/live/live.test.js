// Checks the real, deployed Michu after a deploy. Read-only: it never signs in, books or changes anything.
// Run with: LIVE_URL=https://michu-api.onrender.com npm run test:live
const { test, describe } = require('node:test');
const assert = require('node:assert/strict');

const BASE = (process.env.LIVE_URL || '').replace(/\/$/, '');
const get = async (p) => { const r = await fetch(BASE + p, { redirect: 'manual' }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* html */ } return { status: r.status, headers: r.headers, body: j, text: t }; };

describe('live site', { skip: !BASE && 'Set LIVE_URL to the deployed address' }, () => {
  test('is served over HTTPS with security headers', async () => {
    assert.match(BASE, /^https:\/\//);
    const r = await get('/');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/html/);
    assert.match(r.headers.get('strict-transport-security') || '', /max-age/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
  });
  test('the API answers with the listings', async () => {
    const m = await get('/api/meta');
    assert.equal(m.status, 200);
    assert.ok(m.body.count > 1000, 'listings loaded');
    assert.ok(m.body.townList.includes('Addis Ababa'));
  });
  test('search works', async () => {
    const r = await get('/api/search?where=Addis%20Abeba');
    assert.equal(r.status, 200);
    assert.ok(r.body.count > 0);
  });
  test('API v1 database was built', async () => {
    const r = await get('/api/v1/meta');
    assert.equal(r.status, 200);
    assert.ok(r.body.counts.places > 1000);
  });
  test('every browser module loads', async () => {
    const mods = (await get('/api/modules')).body;
    for (const m of mods) assert.equal((await get(m.js)).status, 200, m.js);
  });
  test('private files are not served', async () => {
    for (const p of ['/data/users.json', '/server.js', '/.git/config']) assert.notEqual((await get(p)).status, 200, p);
  });
  test('payments are set up (test or live)', async () => {
    const c = (await get('/api/payments/config')).body;
    assert.ok(['test', 'chapa'].includes(c.mode), 'payment mode is ' + c.mode);
  });
});
