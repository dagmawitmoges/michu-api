// Payments for accepted booking requests.
// The guest pays through a payment provider; Michu never holds the money itself.
//   MICHU_PAY_PROVIDER=off     payments disabled (the old "contact the property" flow)
//   CHAPA_SECRET_KEY=...       use Chapa (Telebirr, CBE Birr, Awash Birr, cards). Test keys start with CHASECK_TEST-
//   neither                    TEST mode: a fake checkout page, no real money moves
// Saved in payments.json. Prices are in Ethiopian birr (ETB).
const crypto = require('crypto');

const CANCEL_FULL_REFUND_HOURS = 48; // cancelling at least this long before check-in refunds everything

module.exports = (ctx) => {
  const store = ctx.loadJson('payments.json', { payments: [] });
  const save = () => ctx.saveJson('payments.json', store);
  const CHAPA_KEY = process.env.CHAPA_SECRET_KEY || '';
  const MODE = process.env.MICHU_PAY_PROVIDER === 'off' ? 'off' : CHAPA_KEY ? 'chapa' : 'test';
  const COMMISSION_PCT = Math.min(30, Math.max(0, Number(process.env.MICHU_COMMISSION_PCT) || 0));
  const SITE = () => (process.env.MICHU_PUBLIC_URL || '').replace(/\/$/, '');
  const nights = (r) => Math.round((Date.parse(r.out) - Date.parse(r.in)) / 864e5);
  const quote = (r) => {
    const p = ctx.byId.get(r.listingId);
    if (!p || !p.priceEtb) return null;
    const n = nights(r);
    return { nights: n, nightlyEtb: p.priceEtb, totalEtb: n * p.priceEtb };
  };
  const latest = (rid) => [...store.payments].reverse().find((x) => x.requestId === rid && x.status !== 'abandoned');
  const money = (n) => Math.round(n * 100) / 100;

  const summary = (rid) => {
    const x = latest(rid);
    return x ? { id: x.id, status: x.status, amountEtb: x.amountEtb, provider: x.provider, paidAt: x.paidAt || null, refundEtb: x.refundEtb || 0 } : null;
  };
  ctx.payments = { summary, mode: MODE, purge: (requestIds) => { store.payments = store.payments.filter((x) => !requestIds.includes(x.requestId)); save(); } };

  // ---- providers ----
  const test = {
    async init(pay) { return { checkoutUrl: `${SITE()}/#/pay-test/${pay.txRef}` }; },
    async refund() { return { ok: true }; },
  };
  const chapa = {
    async call(path, opt = {}) {
      const res = await fetch((process.env.CHAPA_API_BASE || 'https://api.chapa.co/v1') + path, { ...opt, headers: { Authorization: `Bearer ${CHAPA_KEY}`, 'Content-Type': 'application/json', ...(opt.headers || {}) } });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body.status === 'failed') throw new ctx.HttpError(502, 'The payment service said no: ' + (typeof body.message === 'string' ? body.message : 'please try again.'));
      return body;
    },
    async init(pay, r) {
      const base = SITE() || 'http://localhost:5180';
      const [first, ...rest] = r.name.split(/\s+/);
      const out = await chapa.call('/transaction/initialize', { method: 'POST', body: JSON.stringify({
        amount: String(pay.amountEtb), currency: 'ETB', tx_ref: pay.txRef,
        first_name: first, last_name: rest.join(' ') || '-', phone_number: r.phone.replace(/[^\d+]/g, ''),
        callback_url: `${base}/api/pay/chapa/webhook`,
        return_url: `${base}/api/pay/return?tx_ref=${pay.txRef}`,
        customization: { title: 'Michu', description: `Stay ${r.in} to ${r.out}`.slice(0, 50) },
      }) });
      return { checkoutUrl: out.data.checkout_url };
    },
    async verify(txRef) { return chapa.call('/transaction/verify/' + encodeURIComponent(txRef)); },
    async refund(pay) { await chapa.call('/refund/' + encodeURIComponent(pay.txRef), { method: 'POST', body: JSON.stringify({ reason: 'Cancelled by guest', amount: String(pay.refundEtb) }) }); return { ok: true }; },
  };
  const provider = MODE === 'chapa' ? chapa : test;

  const markPaid = (pay) => {
    if (pay.status === 'paid' || pay.status === 'refunded') return;
    pay.status = 'paid'; pay.paidAt = new Date().toISOString();
    pay.commissionEtb = money(pay.amountEtb * COMMISSION_PCT / 100);
    pay.payoutEtb = money(pay.amountEtb - pay.commissionEtb);
    save();
  };

  // ---- routes ----
  ctx.route('GET', '/api/payments/config', () => ({ mode: MODE, currency: 'ETB', commissionPct: COMMISSION_PCT, refundHours: CANCEL_FULL_REFUND_HOURS }));

  // What the guest owes and the state of their payment.
  ctx.route('GET', '/api/requests/(RQ[0-9A-F]+)/payment', ({ q, params }) => {
    const r = ctx.requests.check(params[0], q.get('code'));
    if (!r) throw new ctx.HttpError(404, 'Request not found.');
    return { mode: MODE, refundHours: CANCEL_FULL_REFUND_HOURS, quote: quote(r), payment: summary(r.id), canPay: MODE !== 'off' && r.status === 'accepted' && !!quote(r) && !['paid', 'refunded'].includes(summary(r.id)?.status) };
  });

  ctx.route('POST', '/api/requests/(RQ[0-9A-F]+)/pay', async ({ req, q, params }) => {
    ctx.rateLimit(req, 'pay', 15, 3600e3, 'payment attempts');
    if (MODE === 'off') throw new ctx.HttpError(409, 'Online payment is not switched on yet. Contact the property to pay.');
    const r = ctx.requests.check(params[0], q.get('code'));
    if (!r) throw new ctx.HttpError(404, 'Request not found.');
    if (r.status !== 'accepted') throw new ctx.HttpError(409, 'You can pay once the property has accepted your request.');
    if (r.in < ctx.today()) throw new ctx.HttpError(409, 'The check-in date has passed.');
    const cur = summary(r.id);
    if (cur && ['paid', 'refunded'].includes(cur.status)) throw new ctx.HttpError(409, 'This stay is already paid.');
    const qt = quote(r);
    if (!qt) throw new ctx.HttpError(409, 'The property has not set a price yet. Contact them to agree one.');
    for (const x of store.payments) if (x.requestId === r.id && x.status === 'initiated') x.status = 'abandoned';
    const pay = { id: 'PY' + ctx.token(4).toUpperCase(), txRef: 'michu-' + r.id + '-' + ctx.token(4), requestId: r.id, listingId: r.listingId,
      amountEtb: qt.totalEtb, nights: qt.nights, provider: MODE, status: 'initiated', createdAt: new Date().toISOString() };
    const out = await provider.init(pay, r);
    store.payments.push(pay); save();
    return { checkoutUrl: out.checkoutUrl, mode: MODE };
  });

  // Test-mode checkout: the fake page calls these. They do nothing in real (Chapa) mode.
  const testPay = (ref) => {
    if (MODE !== 'test') throw new ctx.HttpError(404, 'Not available.');
    const pay = store.payments.find((x) => x.txRef === ref && x.provider === 'test');
    if (!pay) throw new ctx.HttpError(404, 'Payment not found.');
    return pay;
  };
  ctx.route('GET', '/api/pay/test/(michu-RQ[0-9A-F]+-[0-9a-f]+)', ({ params }) => {
    const pay = testPay(params[0]), r = ctx.requests.find(pay.requestId);
    return { amountEtb: pay.amountEtb, status: pay.status, listingTitle: r.listingTitle, requestId: r.id };
  });
  ctx.route('POST', '/api/pay/test/(michu-RQ[0-9A-F]+-[0-9a-f]+)/(pay|fail)', ({ params }) => {
    const pay = testPay(params[0]);
    if (pay.status !== 'initiated') throw new ctx.HttpError(409, 'This test payment is already finished.');
    if (params[1] === 'pay') markPaid(pay); else { pay.status = 'failed'; save(); }
    return { status: pay.status };
  });

  // Chapa tells us a payment finished. Never trust the message alone: check the signature, then ask Chapa.
  async function settle(txRef) {
    const pay = store.payments.find((x) => x.txRef === txRef && x.provider === 'chapa');
    if (!pay || pay.status !== 'initiated') return pay;
    const v = await chapa.verify(txRef);
    const d = v.data || {};
    if (d.status === 'success' && Number(d.amount) >= pay.amountEtb && (d.currency || 'ETB') === 'ETB') markPaid(pay);
    else if (d.status === 'failed') { pay.status = 'failed'; save(); }
    return pay;
  }
  ctx.route('POST', '/api/pay/chapa/webhook', async ({ req }) => {
    if (MODE !== 'chapa') throw new ctx.HttpError(404, 'Not available.');
    const raw = JSON.stringify(await ctx.readJson(req, 2e4)); // Chapa signs the JSON body
    const secret = process.env.CHAPA_WEBHOOK_SECRET;
    const body = JSON.parse(raw);
    if (secret) {
      const sig = String(req.headers['x-chapa-signature'] || req.headers['chapa-signature'] || '');
      const want = crypto.createHmac('sha256', secret).update(raw).digest('hex');
      if (!sig || sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) throw new ctx.HttpError(401, 'Bad signature.');
    }
    if (body.tx_ref || body.trx_ref) await settle(body.tx_ref || body.trx_ref);
    return { ok: true };
  });
  // Where Chapa sends the guest back to. We confirm with Chapa, then show the request page.
  ctx.route('GET', '/api/pay/return', async ({ res, q }) => {
    const ref = q.get('tx_ref') || '';
    const m = /^michu-(RQ[0-9A-F]+)-[0-9a-f]+$/.exec(ref);
    if (MODE === 'chapa' && m) { try { await settle(ref); } catch (e) { console.error('verify failed', e.message); } }
    res.writeHead(302, { Location: '/#/pay-done/' + (m ? m[1] : ''), 'Cache-Control': 'no-store' });
    res.end();
  });

  // ---- refunds when the guest cancels ----
  ctx.requests.cancelHooks.push(async (r) => {
    const pay = store.payments.find((x) => x.requestId === r.id && x.status === 'paid');
    if (!pay) return;
    const hoursLeft = (Date.parse(r.in + 'T14:00:00+03:00') - Date.now()) / 36e5;
    pay.refundEtb = hoursLeft >= CANCEL_FULL_REFUND_HOURS ? pay.amountEtb : 0;
    pay.cancelledAt = new Date().toISOString();
    if (!pay.refundEtb) { pay.refundNote = `Cancelled less than ${CANCEL_FULL_REFUND_HOURS} hours before check-in: no refund.`; save(); return; }
    try { await provider.refund(pay); pay.status = 'refunded'; pay.refundNote = 'Refunded in full.'; }
    catch (e) { pay.status = 'refund_pending'; pay.refundNote = 'The refund could not be sent automatically. The team will send it by hand.'; console.error('refund failed', pay.id, e.message); }
    save();
  });

  // Admin can see every payment (used by the admin page later).
  ctx.route('GET', '/api/admin/payments', ({ req }) => {
    ctx.auth.needAdmin(req);
    return { mode: MODE, payments: store.payments.slice(-200).reverse() };
  });
};
