// Payments: test mode end to end, and Chapa mode against a fake Chapa server (no real money, no network).
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { startServer, DEMO, ADMIN, today, addDays } = require('../helpers');

let phoneN = 0;
const phone = () => '092' + String(1000000 + phoneN++);

// Make an accepted request on a demo stay. `days` is how far ahead check-in is.
async function accepted(s, owner, { days, nights = 2, listing = 'hdemo1' } = {}) {
  const r = await s.client().post('/api/requests', { listingId: listing, name: 'Hana Girma', phone: phone(), guests: 2, in: addDays(today(), days), out: addDays(today(), days + nights) });
  assert.equal(r.status, 201, r.text);
  assert.equal((await owner.post(`/api/host/requests/${r.body.id}?id=${listing}`, { status: 'accepted' })).status, 200);
  const q = `/api/requests/${r.body.id}`, code = `?code=${r.body.code}`;
  return { ...r.body, q, code, info: () => s.client().get(q + '/payment' + code), pay: () => s.client().post(q + '/pay' + code), cancel: () => s.client().post(q + '/cancel' + code) };
}

describe('test mode', () => {
  let s, owner, slot = 10;
  const next = (o = {}) => { const d = slot; slot += 5; return accepted(s, owner, { days: d, ...o }); };
  before(async () => { s = await startServer({ MICHU_COMMISSION_PCT: '10' }); owner = s.client(); await owner.login(DEMO); });
  after(() => s.stop());

  test('config says test mode and ETB', async () => {
    const c = (await s.client().get('/api/payments/config')).body;
    assert.equal(c.mode, 'test'); assert.equal(c.currency, 'ETB'); assert.equal(c.commissionPct, 10);
  });
  test('a pending request cannot be paid', async () => {
    const r = (await s.client().post('/api/requests', { listingId: 'hdemo1', name: 'A B', phone: phone(), guests: 1, in: addDays(today(), 300), out: addDays(today(), 301) })).body;
    assert.equal((await s.client().post(`/api/requests/${r.id}/pay?code=${r.code}`)).status, 409);
  });
  test('the quote is nights × nightly price', async () => {
    const b = await next({ nights: 3 });
    const q = (await b.info()).body.quote;
    assert.deepEqual(q, { nights: 3, nightlyEtb: 1800, totalEtb: 5400 });
  });
  test('pay → paid, with commission and payout worked out, and no paying twice', async () => {
    const b = await next();
    const start = await b.pay();
    assert.equal(start.status, 200);
    const ref = start.body.checkoutUrl.split('/pay-test/')[1];
    assert.match(ref, /^michu-RQ[0-9A-F]+-[0-9a-f]+$/);
    assert.equal((await s.client().post(`/api/pay/test/${ref}/pay`)).body.status, 'paid');
    const info = (await b.info()).body;
    assert.equal(info.payment.status, 'paid'); assert.equal(info.payment.amountEtb, 3600); assert.equal(info.canPay, false);
    assert.equal((await b.pay()).status, 409, 'already paid');
    assert.equal((await s.client().post(`/api/pay/test/${ref}/pay`)).status, 409, 'test checkout is single use');
    const admin = s.client(); await admin.login(ADMIN);
    const row = (await admin.get('/api/admin/payments')).body.payments.find((x) => x.txRef === ref);
    assert.equal(row.commissionEtb, 360); assert.equal(row.payoutEtb, 3240);
  });
  test('a failed payment can be tried again', async () => {
    const b = await next();
    const ref = (await b.pay()).body.checkoutUrl.split('/pay-test/')[1];
    assert.equal((await s.client().post(`/api/pay/test/${ref}/fail`)).body.status, 'failed');
    assert.equal((await b.info()).body.canPay, true);
    assert.equal((await b.pay()).status, 200);
  });
  test('starting checkout twice leaves only one live payment', async () => {
    const b = await next();
    const first = (await b.pay()).body.checkoutUrl.split('/pay-test/')[1];
    await b.pay();
    assert.equal((await s.client().post(`/api/pay/test/${first}/pay`)).status, 409, 'the older checkout is abandoned');
  });
  test('cancel 48+ hours before check-in refunds in full', async () => {
    const b = await next();
    const ref = (await b.pay()).body.checkoutUrl.split('/pay-test/')[1];
    await s.client().post(`/api/pay/test/${ref}/pay`);
    await b.cancel();
    const p = (await b.info()).body.payment;
    assert.equal(p.status, 'refunded'); assert.equal(p.refundEtb, p.amountEtb);
  });
  test('cancel less than 48 hours before check-in gives no refund', async () => {
    const b = await accepted(s, owner, { days: 1, nights: 1, listing: 'hdemo2' });
    const ref = (await b.pay()).body.checkoutUrl.split('/pay-test/')[1];
    await s.client().post(`/api/pay/test/${ref}/pay`);
    await b.cancel();
    const p = (await b.info()).body.payment;
    assert.equal(p.status, 'paid'); assert.equal(p.refundEtb, 0);
  });
  test('the Chapa webhook is switched off in test mode', async () => {
    assert.equal((await s.client().post('/api/pay/chapa/webhook', { tx_ref: 'x' })).status, 404);
  });
  test('return page always redirects back into the app', async () => {
    const r = await s.client().get('/api/pay/return?tx_ref=michu-RQABCD-1234');
    assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/#/pay-done/RQABCD');
    const evil = await s.client().get('/api/pay/return?tx_ref=https://evil.example');
    assert.equal(evil.headers.get('location'), '/#/pay-done/', 'never an outside address');
  });
  test('payments can be switched off', async () => {
    const off = await startServer({ MICHU_PAY_PROVIDER: 'off' });
    try {
      const o = off.client(); await o.login(DEMO);
      const b = await accepted(off, o, { days: 30 });
      assert.equal((await b.pay()).status, 409);
    } finally { await off.stop(); }
  });
});

describe('Chapa mode (fake Chapa server)', () => {
  const SECRET = 'whsec-test-123';
  let s, owner, chapa, slot = 10;
  const calls = [], verify = new Map(); // tx_ref → what Chapa's verify answers
  const next = () => { const d = slot; slot += 5; return accepted(s, owner, { days: d }); };
  const sign = (body) => crypto.createHmac('sha256', SECRET).update(JSON.stringify(body)).digest('hex');
  const hook = (body, sig = sign(body)) => s.client().post('/api/pay/chapa/webhook', body, { 'x-chapa-signature': sig });
  const lastRef = () => calls.filter((c) => c.path === '/transaction/initialize').at(-1).body.tx_ref;

  before(async () => {
    chapa = http.createServer((req, res) => {
      let b = ''; req.on('data', (d) => { b += d; });
      req.on('end', () => {
        const body = b ? JSON.parse(b) : null;
        calls.push({ method: req.method, path: req.url, auth: req.headers.authorization, body });
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/transaction/initialize') return res.end(JSON.stringify({ status: 'success', data: { checkout_url: 'https://checkout.chapa.test/' + body.tx_ref } }));
        const v = /^\/transaction\/verify\/(.+)$/.exec(req.url);
        if (v) return res.end(JSON.stringify({ status: 'success', data: verify.get(decodeURIComponent(v[1])) || { status: 'pending' } }));
        if (req.url.startsWith('/refund/')) return res.end(JSON.stringify({ status: 'success' }));
        res.statusCode = 404; res.end('{}');
      });
    }).listen(0);
    await new Promise((r) => chapa.once('listening', r));
    s = await startServer({ CHAPA_SECRET_KEY: 'CHASECK_TEST-fake', CHAPA_WEBHOOK_SECRET: SECRET, CHAPA_API_BASE: `http://127.0.0.1:${chapa.address().port}`, MICHU_PUBLIC_URL: 'https://michu.example' });
    owner = s.client(); await owner.login(DEMO);
  });
  after(async () => { await s.stop(); chapa.close(); });

  test('checkout is created with the right amount, currency, key and return addresses', async () => {
    const b = await next();
    const r = await b.pay();
    assert.equal(r.status, 200);
    assert.match(r.body.checkoutUrl, /^https:\/\/checkout\.chapa\.test\//);
    const init = calls.at(-1);
    assert.equal(init.auth, 'Bearer CHASECK_TEST-fake');
    assert.equal(init.body.amount, '3600'); assert.equal(init.body.currency, 'ETB');
    assert.equal(init.body.callback_url, 'https://michu.example/api/pay/chapa/webhook');
    assert.match(init.body.return_url, /^https:\/\/michu\.example\/api\/pay\/return\?tx_ref=michu-RQ/);
  });
  test('a webhook with a wrong or missing signature is refused', async () => {
    await (await next()).pay();
    const body = { tx_ref: lastRef(), status: 'success' };
    assert.equal((await hook(body, 'f'.repeat(64))).status, 401);
    assert.equal((await hook(body, '')).status, 401);
  });
  test('a correctly signed webhook still is not trusted alone: Michu asks Chapa first', async () => {
    const b = await next();
    await b.pay();
    const ref = lastRef();
    // Chapa says it is still pending, whatever the webhook claims.
    assert.equal((await hook({ tx_ref: ref, status: 'success' })).status, 200);
    assert.equal((await b.info()).body.payment.status, 'initiated');
    // Now Chapa confirms the full amount.
    verify.set(ref, { status: 'success', amount: '3600', currency: 'ETB' });
    await hook({ tx_ref: ref, status: 'success' });
    assert.equal((await b.info()).body.payment.status, 'paid');
  });
  test('paying less than the price is never marked paid', async () => {
    const b = await next();
    await b.pay();
    const ref = lastRef();
    verify.set(ref, { status: 'success', amount: '1', currency: 'ETB' });
    await hook({ tx_ref: ref });
    assert.equal((await b.info()).body.payment.status, 'initiated');
  });
  test('paying in another currency is never marked paid', async () => {
    const b = await next();
    await b.pay();
    const ref = lastRef();
    verify.set(ref, { status: 'success', amount: '3600', currency: 'USD' });
    await hook({ tx_ref: ref });
    assert.equal((await b.info()).body.payment.status, 'initiated');
  });
  test('coming back from Chapa checks the payment too', async () => {
    const b = await next();
    await b.pay();
    const ref = lastRef();
    verify.set(ref, { status: 'success', amount: '3600', currency: 'ETB' });
    const r = await s.client().get('/api/pay/return?tx_ref=' + ref);
    assert.equal(r.status, 302);
    assert.equal((await b.info()).body.payment.status, 'paid');
  });
  test('the fake test checkout is closed in Chapa mode', async () => {
    await (await next()).pay();
    assert.equal((await s.client().post(`/api/pay/test/${lastRef()}/pay`)).status, 404);
  });
  test('cancelling a paid stay early asks Chapa for the refund', async () => {
    const b = await next();
    await b.pay();
    const ref = lastRef();
    verify.set(ref, { status: 'success', amount: '3600', currency: 'ETB' });
    await hook({ tx_ref: ref });
    await b.cancel();
    assert.ok(calls.some((c) => c.path === '/refund/' + ref && c.body.amount === '3600'));
    assert.equal((await b.info()).body.payment.status, 'refunded');
  });
});
