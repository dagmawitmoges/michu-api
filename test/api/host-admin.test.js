// Owners list or claim a property with proof of ownership; the admin verifies it before anything goes live.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, ADMIN, PNG, PDF, newOwner, validListing } = require('../helpers');

let s, admin;
before(async () => { s = await startServer(); admin = s.client(); await admin.login(ADMIN); });
after(() => s.stop());

const record = async (id) => (await admin.get('/api/admin/records')).body.find((r) => r.id === id);
const review = async (id, body) => { const r = await record(id); return admin.post('/api/admin/review', { id, createdAt: r.createdAt, ...body }); };
const live = async (id) => (await s.client().get('/api/listings/' + id)).status === 200;
async function approvedListing(over) {
  const o = await newOwner(s);
  const { body } = await o.c.post('/api/host/listings', validListing(over));
  await review(body.id, { status: 'approved' });
  return { ...o, id: body.id };
}

describe('submitting a listing', () => {
  test('a valid new listing is saved as pending and is not public yet', async () => {
    const { c } = await newOwner(s);
    const r = await c.post('/api/host/listings', validListing());
    assert.equal(r.status, 201); assert.equal(r.body.status, 'pending');
    assert.equal(await live(r.body.id), false);
    const mine = (await c.get('/api/host/mine')).body;
    assert.equal(mine[0].id, r.body.id);
    assert.ok(!('keyHash' in mine[0]) && mine[0].verification.docs === undefined, 'owner never gets the stored proof files back');
  });

  const bad = [
    ['no proof of ownership', { verification: { businessName: 'X', licenseNo: 'AB1', relation: 'owner', docs: [] } }, /licence/],
    ['no business name', { verification: { licenseNo: 'AB1', relation: 'owner', docs: [PDF] } }, /business name/],
    ['owner or manager not said', { verification: { businessName: 'X', licenseNo: 'AB1', docs: [PDF] } }, /owner or the manager/],
    ['TIN with letters', { verification: { businessName: 'X', licenseNo: 'AB1', tin: '12ab56', relation: 'owner', docs: [PDF] } }, /TIN/],
    ['a text file pretending to be a PDF', { verification: { businessName: 'X', licenseNo: 'AB1', relation: 'owner', docs: ['data:application/pdf;base64,' + Buffer.from('hello').toString('base64')] } }, /not a real file/],
    ['a script pretending to be a photo', { photos: ['data:image/png;base64,' + Buffer.from('<script>alert(1)</script>').toString('base64')] }, /not a real image/],
    ['an SVG photo', { photos: ['data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='] }, /JPEG, PNG or WebP/],
    ['nine photos', { photos: Array(9).fill(PNG) }, /Up to 8/],
    ['no name', { fields: { title: '' } }, /property name/],
    ['unknown town', { fields: { city: 'Atlantis' } }, /town/],
    ['no phone or email', { fields: { phone: '' } }, /phone number or an email/],
    ['price too low', { fields: { priceEtb: 5 } }, /between 100/],
  ];
  for (const [name, over, msg] of bad) {
    test(`refuses: ${name}`, async () => {
      const { c } = await newOwner(s);
      const r = await c.post('/api/host/listings', validListing(over));
      assert.equal(r.status, 400, r.text);
      assert.match(r.body.error, msg);
    });
  }
  test('a refused submission leaves no photo files behind', async () => {
    const { c } = await newOwner(s);
    const up = path.join(s.dataDir, 'uploads');
    const before = fs.readdirSync(up).length;
    await c.post('/api/host/listings', validListing({ verification: { businessName: 'X', licenseNo: 'AB1', relation: 'owner', docs: [] } }));
    await new Promise((r) => setTimeout(r, 300)); // files are removed in the background
    assert.equal(fs.readdirSync(up).length, before);
  });
  test('the admin account cannot list a property', async () => {
    assert.equal((await admin.post('/api/host/listings', validListing())).status, 403);
  });
  test('an owner can submit at most 6 a day', async () => {
    const { c } = await newOwner(s);
    for (let i = 0; i < 6; i++) await c.post('/api/host/listings', validListing({ fields: { title: '' } }));
    assert.equal((await c.post('/api/host/listings', validListing())).status, 429);
  });
});

describe('admin review', () => {
  test('approve makes it live, verified and bookable; the proof scans are deleted', async () => {
    const { id } = await approvedListing();
    assert.equal(await live(id), true);
    const p = (await s.client().get('/api/listings/' + id)).body;
    assert.equal(p.owner, true); assert.equal(p.verified, true); assert.equal(p.priceEtb, 1500);
    const r = await record(id);
    assert.equal(r.verification.status, 'verified'); assert.deepEqual(r.verification.docs, []);
    assert.equal(fs.readdirSync(path.join(s.dataDir, 'private')).filter((f) => f.startsWith(id)).length, 0);
  });
  test('reject keeps it hidden and tells the owner why', async () => {
    const { c } = await newOwner(s);
    const { body } = await c.post('/api/host/listings', validListing());
    await review(body.id, { status: 'rejected', note: 'Licence number does not match.' });
    assert.equal(await live(body.id), false);
    const mine = (await c.get('/api/host/mine')).body[0];
    assert.equal(mine.status, 'rejected'); assert.equal(mine.verification.note, 'Licence number does not match.');
  });
  test('after a rejection the owner can send new proof', async () => {
    const { c } = await newOwner(s);
    const { body } = await c.post('/api/host/listings', validListing());
    await review(body.id, { status: 'rejected', note: 'Unclear scan' });
    const r = await c.post('/api/host/verification?id=' + body.id, { businessName: 'Test Garden PLC', licenseNo: 'AA/123/2026', relation: 'owner', docs: [PDF] });
    assert.equal(r.status, 200); assert.equal(r.body.status, 'pending');
  });
  test('the admin can open a proof document, but no path tricks', async () => {
    const { c } = await newOwner(s);
    const { body } = await c.post('/api/host/listings', validListing());
    const doc = (await record(body.id)).verification.docs[0];
    const r = await admin.get('/api/admin/doc?name=' + doc);
    assert.equal(r.status, 200); assert.match(r.body.dataUrl, /^data:application\/pdf;base64,/);
    for (const name of ['../users.json', '..%2Fusers.json', 'users.json', '']) assert.equal((await admin.get('/api/admin/doc?name=' + name)).status, 400, name);
  });
  test('an owner cannot use admin routes', async () => {
    const { c } = await newOwner(s);
    for (const p of ['/api/admin/records', '/api/admin/payments', '/api/admin/feedback', '/api/admin/doc?name=a.pdf']) assert.equal((await c.get(p)).status, 403, p);
    assert.equal((await c.post('/api/admin/review', {})).status, 403);
  });
  test('bad review input', async () => {
    const { c } = await newOwner(s);
    const { body } = await c.post('/api/host/listings', validListing());
    assert.equal((await review(body.id, { status: 'published' })).status, 400);
    assert.equal((await admin.post('/api/admin/review', { id: body.id, createdAt: 'wrong', status: 'approved' })).status, 404);
  });
});

describe('claiming an existing hotel', () => {
  const claim = (id) => validListing({ mode: 'claim', claimId: id, fields: { phone: '0911234567' } });
  let target;
  before(async () => { target = (await s.client().get('/api/search?where=Gondar')).body.results.find((p) => !p.owner).id; });

  test('several people may claim; approving one rejects the others and frees no one else', async () => {
    const a = await newOwner(s), b = await newOwner(s);
    assert.equal((await a.c.post('/api/host/listings', claim(target))).status, 201);
    assert.equal((await b.c.post('/api/host/listings', claim(target))).status, 201, 'a pending claim does not block the real owner');
    const recs = (await admin.get('/api/admin/records')).body.filter((r) => r.id === target);
    const aRec = recs.find((r) => r.owner.email === a.email);
    await admin.post('/api/admin/review', { id: target, createdAt: aRec.createdAt, status: 'approved' });
    const bMine = (await b.c.get('/api/host/mine')).body[0];
    assert.equal(bMine.status, 'rejected');
    assert.equal((await s.client().get('/api/listings/' + target)).body.owner, true);
  });
  test('once verified, nobody else can claim it', async () => {
    const c = await newOwner(s);
    assert.equal((await c.c.post('/api/host/listings', claim(target))).status, 409);
  });
  test('claiming a listing that does not exist is 404', async () => {
    const c = await newOwner(s);
    assert.equal((await c.c.post('/api/host/listings', claim('n0'))).status, 404);
  });
});

describe('editing a live listing', () => {
  test('price and phone change at once', async () => {
    const { c, id } = await approvedListing();
    const cur = (await c.get('/api/host/manage?id=' + id)).body;
    const r = await c.put('/api/host/manage?id=' + id, { fields: { ...cur.fields, priceEtb: 2200, phone: '0922222222' } });
    assert.equal(r.status, 200); assert.equal(r.body.hasEdit, false);
    const p = (await s.client().get('/api/listings/' + id)).body;
    assert.equal(p.priceEtb, 2200); assert.equal(p.phone, '0922222222');
  });
  test('a new name or website waits for the admin; the public page keeps the old one', async () => {
    const { c, id } = await approvedListing();
    const cur = (await c.get('/api/host/manage?id=' + id)).body;
    const r = await c.put('/api/host/manage?id=' + id, { fields: { ...cur.fields, title: 'FREE MONEY CLICK HERE', website: 'evil.example' } });
    assert.equal(r.body.hasEdit, true);
    assert.equal((await s.client().get('/api/listings/' + id)).body.title, 'Test Garden Guest House');
    await review(id, { action: 'edit-approve' });
    assert.equal((await s.client().get('/api/listings/' + id)).body.title, 'FREE MONEY CLICK HERE');
  });
  test('the admin can discard a held edit', async () => {
    const { c, id } = await approvedListing();
    const cur = (await c.get('/api/host/manage?id=' + id)).body;
    await c.put('/api/host/manage?id=' + id, { fields: { ...cur.fields, title: 'Spam name' } });
    await review(id, { action: 'edit-discard' });
    assert.equal((await s.client().get('/api/listings/' + id)).body.title, 'Test Garden Guest House');
    assert.equal((await review(id, { action: 'edit-discard' })).status, 409, 'nothing waiting any more');
  });
  test('new photos wait for review too', async () => {
    const { c, id } = await approvedListing();
    const cur = (await c.get('/api/host/manage?id=' + id)).body;
    const r = await c.put('/api/host/manage?id=' + id, { fields: cur.fields, photos: [PNG] });
    assert.equal(r.body.hasEdit, true);
    assert.equal((await s.client().get('/api/listings/' + id)).body.photos.filter((p) => p.license === 'Provided by the owner').length, 1);
  });
  test('owners only ever reach their own listing', async () => {
    const { id } = await approvedListing();
    const other = await newOwner(s);
    assert.equal((await other.c.get('/api/host/manage?id=' + id)).status, 404);
    assert.equal((await other.c.put('/api/host/manage?id=' + id, { fields: { title: 'Taken over', phone: '0911111111' } })).status, 404);
    assert.equal((await other.c.get('/api/host/stats?id=' + id)).status, 404);
  });
  test('deleting the owner account takes the listing down', async () => {
    const { c, id } = await approvedListing();
    await c.post('/api/auth/delete', { password: 'Long-enough-pass-1' });
    assert.equal(await live(id), false);
  });
});

describe('reports and feedback', () => {
  test('anyone can report a listing; the admin sees and closes it', async () => {
    const id = (await s.client().get('/api/search?where=Adama')).body.results[0].id;
    assert.equal((await s.client().post('/api/report', { listingId: id, kind: 'Wrong phone number', message: 'Number is off' })).status, 201);
    const rep = (await admin.get('/api/admin/reports')).body[0];
    assert.equal(rep.listingId, id);
    assert.equal((await admin.post('/api/admin/reports', { id: rep.id, status: 'done' })).body.status, 'done');
  });
  test('feedback is saved for the admin', async () => {
    assert.equal((await s.client().post('/api/feedback', { message: 'Search was fast', role: 'guest', worked: true })).status, 201);
    assert.equal((await s.client().post('/api/feedback', { message: '' })).status, 400);
    assert.ok((await admin.get('/api/admin/feedback')).body.some((f) => f.message === 'Search was fast'));
  });
});
