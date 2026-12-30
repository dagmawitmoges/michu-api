// Guest-facing read routes: meta, suggestions, town, home, search and listing pages.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer } = require('../helpers');

let s, c;
before(async () => { s = await startServer(); c = s.client(); });
after(() => s.stop());

describe('meta and home', () => {
  test('GET /api/meta lists towns, types and a count', async () => {
    const r = await c.get('/api/meta');
    assert.equal(r.status, 200);
    assert.ok(r.body.count > 1000);
    assert.ok(r.body.townList.includes('Addis Ababa'));
    assert.ok(r.body.types.includes('Hotel'));
  });
  test('GET /api/home has town cards and stats', async () => {
    const r = await c.get('/api/home');
    assert.equal(r.status, 200);
    assert.ok(r.body.cities.length > 0);
    assert.equal(typeof r.body.stats.stays, 'number');
  });
  test('GET /api/town: known town works, unknown is 404', async () => {
    assert.equal((await c.get('/api/town?name=Addis%20Ababa')).body.town, 'Addis Ababa');
    assert.equal((await c.get('/api/town?name=Atlantis')).status, 404);
  });
});

describe('suggest', () => {
  test('empty term gives the busiest towns', async () => {
    const r = await c.get('/api/suggest?q=');
    assert.ok(r.body.length > 0 && r.body.every((x) => x.kind === 'town'));
  });
  test('common spellings still find the town', async () => {
    for (const [typed, town] of [['Addis Abeba', 'Addis Ababa'], ['Awasa', 'Hawassa'], ['mekele', 'Mekelle']]) {
      const r = await c.get('/api/suggest?q=' + encodeURIComponent(typed));
      assert.ok(r.body.some((x) => x.kind === 'town' && x.city === town), `${typed} → ${town}`);
    }
  });
  test('a term with regex characters does not crash', async () => {
    assert.equal((await c.get('/api/suggest?q=' + encodeURIComponent('(.*[+'))).status, 200);
  });
});

describe('search', () => {
  test('a town search returns only that town, paged by 24', async () => {
    const r = await c.get('/api/search?where=Addis%20Ababa');
    assert.equal(r.status, 200);
    assert.ok(r.body.count > 24);
    assert.equal(r.body.results.length, 24);
    assert.ok(r.body.results.every((p) => p.city === 'Addis Ababa'));
  });
  test('misspelt town still searches the town', async () => {
    const a = await c.get('/api/search?where=Addis%20Abeba'), b = await c.get('/api/search?where=Addis%20Ababa');
    assert.equal(a.body.count, b.body.count);
  });
  test('type filter', async () => {
    const r = await c.get('/api/search?types=Hotel');
    assert.ok(r.body.results.every((p) => p.type === 'Hotel'));
  });
  test('contact filter only returns reachable stays', async () => {
    const r = await c.get('/api/search?contact=1');
    assert.ok(r.body.results.every((p) => p.hasContact));
  });
  test('price filter uses real or estimated price', async () => {
    const r = await c.get('/api/search?minPrice=1000&maxPrice=2000');
    assert.ok(r.body.results.every((p) => { const v = p.priceEtb || p.estPriceEtb; return v >= 1000 && v <= 2000; }));
  });
  test('sort by name is alphabetical', async () => {
    const titles = (await c.get('/api/search?where=Bahir%20Dar&sort=name')).body.results.map((p) => p.title);
    assert.deepEqual(titles, [...titles].sort((a, b) => a.localeCompare(b)));
  });
  test('sort near gives distances in order', async () => {
    const r = (await c.get('/api/search?sort=near&lat=9.03&lng=38.75')).body.results;
    for (let i = 1; i < r.length; i++) assert.ok(r[i].distKm >= r[i - 1].distKm);
  });
  test('page numbers are clamped, never empty or negative', async () => {
    const first = await c.get('/api/search?where=Adama&page=-5');
    assert.equal(first.body.page, 1);
    const huge = await c.get('/api/search?where=Adama&page=99999');
    assert.equal(huge.body.page, huge.body.pages);
    assert.ok(huge.body.results.length > 0);
  });
  test('cards never carry private fields', async () => {
    for (const p of (await c.get('/api/search')).body.results) {
      assert.ok(!('email' in p) && !('description' in p) && !('osm' in p));
    }
  });
  test('nonsense query values do not crash', async () => {
    const r = await c.get('/api/search?guests=abc&minPrice=x&in=2026-99-99&out=yesterday&sort=%27;DROP');
    assert.equal(r.status, 200);
  });
  test('demo stays show up and are owner-managed', async () => {
    const r = await c.get('/api/search?where=Hawassa&priced=1');
    assert.ok(r.body.results.some((p) => p.id === 'hdemo1' && p.owner === true));
  });
  test('guest count above a stay\'s maximum hides it', async () => {
    const r = await c.get('/api/search?where=Hawassa&priced=1&guests=10');
    assert.ok(!r.body.results.some((p) => p.id === 'hdemo1'), 'hdemo1 takes up to 4');
  });
});

describe('listing page', () => {
  test('a real listing has details and nearby stays', async () => {
    const id = (await c.get('/api/search?where=Addis%20Ababa')).body.results[0].id;
    const r = await c.get('/api/listings/' + id);
    assert.equal(r.status, 200);
    assert.equal(r.body.id, id);
    assert.ok(Array.isArray(r.body.nearby) && Array.isArray(r.body.reviews));
  });
  test('unknown id is 404', async () => assert.equal((await c.get('/api/listings/n0')).status, 404));
});

describe('routing', () => {
  test('unknown API path is a JSON 404', async () => {
    const r = await c.get('/api/nothing-here');
    assert.equal(r.status, 404);
    assert.equal(r.body.error, 'Not found');
  });
  test('wrong method is 405', async () => assert.equal((await c.post('/api/meta', {})).status, 405));
  test('home page is served', async () => {
    const r = await c.get('/');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /text\/html/);
  });
  test('the browser module list only points at real files', async () => {
    const mods = (await c.get('/api/modules')).body;
    assert.ok(mods.length > 0);
    for (const m of mods) assert.equal((await c.get(m.js)).status, 200, m.js);
  });
});
