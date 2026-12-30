// The guest booking flow on the demo stays: request, owner accepts or declines, no double booking, cancel, review.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, DEMO, today, addDays } = require('../helpers');

let s, owner;
before(async () => { s = await startServer(); owner = s.client(); await owner.login(DEMO); });
after(() => s.stop());

// Each test books its own far-apart dates, so they never clash with one another.
let slot = 20;
const dates = (nights = 2) => { const i = addDays(today(), slot); slot += nights + 3; return { in: i, out: addDays(i, nights) }; };
let phoneN = 0;
const phone = () => '091' + String(1000000 + phoneN++);
const ask = (over = {}, c = s.client()) => c.post('/api/requests', { listingId: 'hdemo1', name: 'Selam Tesfaye', phone: phone(), guests: 2, ...dates(), ...over });
const decide = (id, status) => owner.post(`/api/host/requests/${id}?id=hdemo1`, { status });

describe('making a request', () => {
  test('a valid request gets a reference and a private code', async () => {
    const r = await ask();
    assert.equal(r.status, 201);
    assert.match(r.body.id, /^RQ[0-9A-F]+$/);
    assert.match(r.body.code, /^[0-9a-f]{12}$/);
    assert.equal(r.body.status, 'pending');
  });
  test('stays without a Michu owner refuse requests (nobody would see them)', async () => {
    const id = (await s.client().get('/api/search?where=Adama')).body.results.find((p) => !p.owner).id;
    assert.equal((await ask({ listingId: id })).status, 409);
  });
  test('unknown listing is 404', async () => assert.equal((await ask({ listingId: 'n0' })).status, 404));

  const t = today();
  const bad = [
    ['no name', { name: '' }, /name/],
    ['bad phone', { phone: 'call me' }, /phone/],
    ['check-out before check-in', { in: addDays(t, 10), out: addDays(t, 9) }, /before the check-out/],
    ['same day in and out', { in: addDays(t, 10), out: addDays(t, 10) }, /before the check-out/],
    ['past check-in', { in: addDays(t, -1), out: addDays(t, 2) }, /past/],
    ['more than a year ahead', { in: addDays(t, 400), out: addDays(t, 402) }, /year/],
    ['longer than 30 nights', { in: addDays(t, 10), out: addDays(t, 45) }, /30 nights/],
    ['not a date', { in: '2027-02-30x', out: '2027-03-02' }, /check-in date/],
    ['zero guests', { guests: 0 }, /guests/],
    ['more guests than the stay takes', { guests: 5 }, /up to 4/],
  ];
  for (const [name, over, msg] of bad) {
    test(`refuses: ${name}`, async () => {
      const r = await ask(over);
      assert.equal(r.status, 400);
      assert.match(r.body.error, msg);
    });
  }
  test('check-in today is allowed', async () => assert.equal((await ask({ in: t, out: addDays(t, 1) })).status, 201));
});

describe('checking and cancelling', () => {
  test('the status page needs the right code', async () => {
    const { body } = await ask();
    assert.equal((await s.client().get(`/api/requests/${body.id}?code=${body.code}`)).status, 200);
    assert.equal((await s.client().get(`/api/requests/${body.id}?code=000000000000`)).status, 404);
    assert.equal((await s.client().get(`/api/requests/${body.id}`)).status, 404);
  });
  test('the property phone is shown only after it accepts', async () => {
    const { body } = await ask();
    const look = () => s.client().get(`/api/requests/${body.id}?code=${body.code}`);
    assert.equal((await look()).body.contact, null);
    await decide(body.id, 'accepted');
    assert.ok((await look()).body.contact.phone);
  });
  test('the private code is never in the answer', async () => {
    const { body } = await ask();
    const r = await s.client().get(`/api/requests/${body.id}?code=${body.code}`);
    assert.ok(!('codeHash' in r.body) && !r.text.includes(body.code));
  });
  test('a guest can cancel once, then it is final', async () => {
    const { body } = await ask();
    const cancel = () => s.client().post(`/api/requests/${body.id}/cancel?code=${body.code}`);
    assert.equal((await cancel()).body.status, 'cancelled');
    assert.equal((await cancel()).status, 409);
  });
  test('cancelling needs the code', async () => {
    const { body } = await ask();
    assert.equal((await s.client().post(`/api/requests/${body.id}/cancel?code=wrong`)).status, 404);
  });
});

describe('owner inbox and double booking', () => {
  test('the owner sees the request and can decline it', async () => {
    const { body } = await ask();
    const inbox = (await owner.get('/api/host/requests?id=hdemo1')).body;
    assert.ok(inbox.some((r) => r.id === body.id));
    assert.ok(inbox.every((r) => !('codeHash' in r)));
    assert.equal((await decide(body.id, 'declined')).body.status, 'declined');
    assert.equal((await decide(body.id, 'accepted')).status, 409, 'a decision is final');
  });
  test('only accept or decline are allowed', async () => {
    const { body } = await ask();
    assert.equal((await decide(body.id, 'paid')).status, 400);
  });
  test('after one stay is accepted, overlapping requests are refused', async () => {
    const d = dates(3);
    const first = (await ask(d)).body;
    await decide(first.id, 'accepted');
    const overlap = await ask({ in: addDays(d.in, 1), out: addDays(d.out, 1) });
    assert.equal(overlap.status, 400);
    assert.match(overlap.body.error, /already accepted/);
    // Checking in on the day the other guest leaves is fine.
    assert.equal((await ask({ in: d.out, out: addDays(d.out, 2) })).status, 201);
  });
  test('the owner cannot accept two overlapping pending requests', async () => {
    const d = dates(2);
    const a = (await ask(d)).body, b = (await ask(d)).body;
    assert.equal((await decide(a.id, 'accepted')).status, 200);
    assert.equal((await decide(b.id, 'accepted')).status, 409);
  });
  test('search with dates hides a stay that is taken', async () => {
    const d = dates(2);
    const a = (await ask(d)).body;
    await decide(a.id, 'accepted');
    const r = await s.client().get(`/api/search?where=Hawassa&in=${d.in}&out=${d.out}`);
    assert.ok(!r.body.results.some((p) => p.id === 'hdemo1'));
  });
  test('blocked dates refuse requests', async () => {
    const d = dates(2);
    assert.equal((await owner.put('/api/host/blocked?id=hdemo1', { ranges: [{ from: d.in, to: d.out }] })).status, 200);
    assert.equal((await ask(d)).status, 400);
    await owner.put('/api/host/blocked?id=hdemo1', { ranges: [] });
  });
  test('another owner cannot read or answer this inbox', async () => {
    const { c } = await require('../helpers').newOwner(s);
    const { body } = await ask();
    assert.equal((await c.get('/api/host/requests?id=hdemo1')).status, 404);
    assert.equal((await c.post(`/api/host/requests/${body.id}?id=hdemo1`, { status: 'accepted' })).status, 404);
  });
  test('an owner cannot answer a request for another listing through their own', async () => {
    const other = (await ask({ listingId: 'hdemo2', guests: 2 })).body;
    assert.equal((await owner.post(`/api/host/requests/${other.id}?id=hdemo1`, { status: 'accepted' })).status, 404);
  });
});

describe('limits', () => {
  test('one phone number can have at most 10 open requests', async () => {
    const c = s.client();
    const phone = '0987654321';
    for (let i = 0; i < 10; i++) assert.equal((await ask({ phone }, c)).status, 201);
    assert.equal((await ask({ phone }, c)).status, 429);
  });
  test('one visitor can send at most 20 requests an hour', async () => {
    const c = s.client();
    let last;
    for (let i = 0; i < 21; i++) last = await ask({}, c);
    assert.equal(last.status, 429);
  });
});

describe('reviews', () => {
  test('a pending or future stay cannot be reviewed', async () => {
    const { body } = await ask();
    const review = () => s.client().post('/api/reviews', { requestId: body.id, code: body.code, rating: 5, text: 'Lovely place, very clean.' });
    assert.equal((await review()).status, 409, 'not accepted yet');
    await decide(body.id, 'accepted');
    assert.equal((await review()).status, 409, 'stay has not ended');
  });
  test('a wrong code cannot review', async () => {
    const { body } = await ask();
    assert.equal((await s.client().post('/api/reviews', { requestId: body.id, code: 'x', rating: 5, text: 'Lovely place, very clean.' })).status, 404);
  });
});
