// Unit tests for lib/context.js: the shared helpers every feature relies on.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Readable } = require('node:stream');
const { createContext, HttpError } = require('../../lib/context');
const { ROOT } = require('../helpers');

let ctx, dir;
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michu-unit-'));
  process.env.MICHU_DATA_DIR = dir;
  ctx = createContext(ROOT);
});
after(() => { delete process.env.MICHU_DATA_DIR; fs.rmSync(dir, { recursive: true, force: true }); });

const fakeReq = (headers = {}, remoteAddress = '127.0.0.1') => ({ headers, socket: { remoteAddress } });
const bodyReq = (text) => Object.assign(Readable.from(text === null ? [] : [Buffer.from(text)]), { headers: {} });

describe('createContext', () => {
  test('loads the listing data and indexes it', () => {
    assert.ok(ctx.base.length > 1000, 'expected the OpenStreetMap listings');
    assert.equal(ctx.baseById.size, ctx.base.length, 'listing ids must be unique');
    assert.ok(ctx.townByName.has('Addis Ababa'));
    assert.ok(ctx.types.includes('Hotel'));
    assert.equal(ctx.RUNTIME, dir, 'MICHU_DATA_DIR is used for things people create');
  });
});

describe('str', () => {
  test('trims and cuts to the limit', () => assert.equal(ctx.str('  hello world  ', 5), 'hello'));
  test('non-strings become empty', () => {
    for (const v of [null, undefined, 42, {}, ['x']]) assert.equal(ctx.str(v, 10), '');
  });
});

describe('hash and token', () => {
  test('hash is a stable sha256', () => {
    assert.equal(ctx.hash('abc'), ctx.hash('abc'));
    assert.match(ctx.hash('abc'), /^[0-9a-f]{64}$/);
    assert.notEqual(ctx.hash('abc'), ctx.hash('abd'));
  });
  test('token is random hex of the asked size', () => {
    assert.match(ctx.token(6), /^[0-9a-f]{12}$/);
    assert.notEqual(ctx.token(), ctx.token());
  });
});

describe('today', () => {
  test('uses Ethiopian time (UTC+3)', () => {
    assert.equal(ctx.today(), new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10));
  });
});

describe('clientIp', () => {
  test('takes the first X-Forwarded-For entry (Render proxy)', () => {
    assert.equal(ctx.clientIp(fakeReq({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' })), '1.2.3.4');
  });
  test('falls back to the socket address', () => assert.equal(ctx.clientIp(fakeReq({}, '9.9.9.9')), '9.9.9.9'));
});

describe('rateLimit', () => {
  test('allows up to the limit, then answers 429', () => {
    const req = fakeReq({ 'x-forwarded-for': '5.5.5.5' });
    for (let i = 0; i < 3; i++) ctx.rateLimit(req, 'unit', 3, 60e3);
    assert.throws(() => ctx.rateLimit(req, 'unit', 3, 60e3), (e) => e instanceof HttpError && e.status === 429);
  });
  test('counts each visitor separately', () => {
    for (let i = 0; i < 3; i++) ctx.rateLimit(fakeReq({ 'x-forwarded-for': '6.6.6.6' }), 'unit2', 3, 60e3);
    assert.doesNotThrow(() => ctx.rateLimit(fakeReq({ 'x-forwarded-for': '7.7.7.7' }), 'unit2', 3, 60e3));
  });
  test('opens again after the window', () => {
    const req = fakeReq({ 'x-forwarded-for': '8.8.8.8' });
    ctx.rateLimit(req, 'unit3', 1, 1);
    const until = Date.now() + 5; while (Date.now() < until) { /* wait past the 1 ms window */ }
    assert.doesNotThrow(() => ctx.rateLimit(req, 'unit3', 1, 1));
  });
});

describe('card', () => {
  test('hides private and heavy fields from search results', () => {
    const c = ctx.card({ id: 'x', title: 'T', description: 'long', address: 'a', email: 'e@x.et', operator: 'o', osm: {}, photos: [1, 2, 3] });
    for (const k of ['description', 'address', 'email', 'operator', 'osm']) assert.ok(!(k in c), `${k} should not be in a card`);
    assert.deepEqual(c.photos, [1]);
    assert.equal(c.photoCount, 3);
    assert.equal(c.hasContact, true, 'an email counts as contact even though it is hidden');
  });
});

describe('loadJson / saveJson', () => {
  test('saves to the runtime folder and reads it back', () => {
    ctx.saveJson('unit.json', { a: 1 });
    assert.deepEqual(ctx.loadJson('unit.json', null), { a: 1 });
    assert.ok(fs.existsSync(path.join(dir, 'unit.json')));
    assert.ok(!fs.existsSync(path.join(dir, 'unit.json.tmp')), 'no half-written file left behind');
  });
  test('returns the fallback when nothing is saved', () => assert.deepEqual(ctx.loadJson('missing.json', { x: 0 }), { x: 0 }));
});

describe('readJson', () => {
  test('parses an object', async () => assert.deepEqual(await ctx.readJson(bodyReq('{"a":1}')), { a: 1 }));
  test('an empty body is an empty object', async () => assert.deepEqual(await ctx.readJson(bodyReq(null)), {}));
  test('null and arrays become an empty object (no crash later)', async () => {
    assert.deepEqual(await ctx.readJson(bodyReq('null')), {});
    assert.deepEqual(await ctx.readJson(bodyReq('[1,2]')), {});
  });
  test('broken JSON is a 400', async () => {
    await assert.rejects(ctx.readJson(bodyReq('{nope')), (e) => e.status === 400);
  });
  test('too large is a 413', async () => {
    await assert.rejects(ctx.readJson(bodyReq('x'.repeat(200)), 100), (e) => e.status === 413);
  });
});

describe('route and dispatch', () => {
  const run = async (method, pathname) => {
    let status, body;
    const res = { writableEnded: false, headers: {}, setHeader(k, v) { this.headers[k] = v; }, writeHead(s) { status = s; }, end(b) { body = JSON.parse(b); this.writableEnded = true; } };
    const handled = await ctx.dispatch({ method }, res, new URL('http://x' + pathname));
    return { handled, status, body, res };
  };
  before(() => {
    ctx.route('GET', '/api/unit/([a-z]+)', ({ params }) => ({ got: params[0] }));
    ctx.route('POST', '/api/unit/made', () => ctx.status(201, { ok: true }));
  });
  test('matches a pattern and passes the captured part', async () => {
    const r = await run('GET', '/api/unit/abc');
    assert.equal(r.status, 200); assert.deepEqual(r.body, { got: 'abc' });
  });
  test('ctx.status sets the code', async () => assert.equal((await run('POST', '/api/unit/made')).status, 201));
  test('the wrong method is 405 with an Allow header', async () => {
    const r = await run('DELETE', '/api/unit/made');
    assert.equal(r.status, 405); assert.equal(r.res.headers.Allow, 'GET, POST', 'both routes match this path');
  });
  test('patterns are anchored: extra text does not match', async () => {
    assert.equal((await run('GET', '/api/unit/abc/../../etc')).handled, false);
    assert.equal((await run('GET', '/api/unit/ABC')).handled, false);
  });
});
