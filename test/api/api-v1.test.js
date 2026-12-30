// The public read-only API v1 (data/michu.db).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('../helpers');

let s, c;
before(async () => { s = await startServer(); c = s.client(); });
after(() => s.stop());

test('index and meta answer with attribution, CORS and rate-limit headers', async () => {
  const r = await c.get('/api/v1/meta');
  assert.equal(r.status, 200);
  assert.match(r.body.attribution, /OpenStreetMap/);
  assert.ok(r.body.counts.places > 1000);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  assert.equal(r.headers.get('x-ratelimit-limit'), '60');
  assert.deepEqual((await c.get('/api/v1')).body.read_only, true);
});

test('places: filters, paging and a cap of 100 per page', async () => {
  const r = (await c.get('/api/v1/places?town=addis%20ababa&per_page=500')).body;
  assert.equal(r.per_page, 100);
  assert.ok(r.places.every((p) => p.town === 'Addis Ababa'));
  const hotels = (await c.get('/api/v1/places?type=Hotel&has=phone')).body.places;
  assert.ok(hotels.every((p) => p.type === 'Hotel' && p.has_phone));
});

test('search text is not SQL: quotes and wildcards are safe', async () => {
  for (const q of ["' OR 1=1 --", '%', '_', '\\']) {
    const r = await c.get('/api/v1/places?q=' + encodeURIComponent(q));
    assert.equal(r.status, 200, q);
  }
  const all = (await c.get('/api/v1/places')).body.total;
  assert.ok((await c.get('/api/v1/places?q=' + encodeURIComponent("' OR 1=1 --"))).body.total < all);
});

test('bad has= is a 400; unknown place is a 404', async () => {
  assert.equal((await c.get('/api/v1/places?has=secrets')).status, 400);
  assert.equal((await c.get('/api/v1/places/n0')).status, 404);
});

test('one place has full details', async () => {
  const id = (await c.get('/api/v1/places')).body.places[0].id;
  const p = (await c.get('/api/v1/places/' + id)).body.place;
  assert.equal(p.id, id);
  assert.ok(Array.isArray(p.contacts.phones));
});

test('unknown API key is 401', async () => {
  assert.equal((await c.get('/api/v1/meta', { 'X-API-Key': 'made-up' })).status, 401);
});

test('more than 60 a minute without a key is a 429 with Retry-After', async () => {
  const one = s.client();
  let last;
  for (let i = 0; i < 61; i++) last = await one.get('/api/v1');
  assert.equal(last.status, 429);
  assert.ok(Number(last.headers.get('retry-after')) > 0);
});
