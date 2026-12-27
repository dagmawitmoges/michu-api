// Paying for an accepted request: a pay box on the request page, a fake test checkout, and the return page.
(() => {
  const { esc, api, send, fmtDate, app } = Michu;
  const birr = (n) => `${Number(n).toLocaleString()} birr`;

  Michu.hooks.requestPage.push((r, code) => `<div id="paybox" class="panel" data-id="${r.id}" data-code="${esc(code || '')}" data-status="${r.status}" hidden></div>`);

  async function fillPayBox() {
    const box = app.querySelector('#paybox');
    if (!box) return;
    let d;
    try { d = await api(`/api/requests/${box.dataset.id}/payment?code=${encodeURIComponent(box.dataset.code)}`); } catch (e) { return; }
    const p = d.payment, q = d.quote;
    if (d.mode === 'off' || !q) { if (!p) return; }
    const test = d.mode === 'test' ? '<span class="status pending">Test mode: no real money</span> ' : '';
    let h = '<h2 style="margin:0 0 8px;font-size:18px">Payment</h2>' + test;
    if (p && p.status === 'paid') h += `<p><span class="status live">Paid</span> ${birr(p.amountEtb)} on ${fmtDate(p.paidAt.slice(0, 10))}. Show this page (reference ${esc(box.dataset.id)}) when you arrive.</p>`;
    else if (p && p.status === 'refunded') h += `<p><span class="status rejected">Refunded</span> ${birr(p.refundEtb)} goes back to you through the payment service.</p>`;
    else if (p && p.status === 'refund_pending') h += '<p><span class="status pending">Refund pending</span> The team will send your refund by hand.</p>';
    else if (q && box.dataset.status === 'accepted') h += `<p>${q.nights} night${q.nights > 1 ? 's' : ''} × ${birr(q.nightlyEtb)} = <b>${birr(q.totalEtb)}</b></p>
      <p class="sub small">Pay with Telebirr, CBE Birr or a card. Free cancellation until ${d.refundHours} hours before check-in; after that the payment is not refunded.</p>
      ${d.canPay ? '<button class="btn" id="payNow">Pay now</button><p class="msg" id="payMsg"></p>' : ''}`;
    else if (q) h += `<p class="sub">Total if accepted: <b>${birr(q.totalEtb)}</b> (${q.nights} night${q.nights > 1 ? 's' : ''}). You can pay once the property accepts.</p>`;
    else return;
    box.innerHTML = h; box.hidden = false;
    box.querySelector('#payNow')?.addEventListener('click', async (e) => {
      const msg = box.querySelector('#payMsg'); e.target.disabled = true; msg.className = 'msg'; msg.textContent = 'Opening the payment page…';
      try { const r = await send('POST', `/api/requests/${box.dataset.id}/pay?code=${encodeURIComponent(box.dataset.code)}`); location.href = r.checkoutUrl; }
      catch (err) { msg.className = 'msg err'; msg.textContent = err.message; e.target.disabled = false; }
    });
  }
  Michu.hooks.afterRender.push(() => { fillPayBox(); });

  // Fake checkout used only in test mode.
  Michu.routes.push({ re: /^\/pay-test\/(michu-RQ[0-9A-F]+-[0-9a-f]+)$/, render: async (m) => {
    let d;
    try { d = await api(`/api/pay/test/${m[1]}`); } catch (e) { app.innerHTML = `<div class="host"><p class="empty">${esc(e.message)}</p></div>`; return; }
    app.innerHTML = `<div class="host paytest"><div class="panel"><span class="status pending">Test checkout: no real money</span>
      <h1>Pay ${birr(d.amountEtb)}</h1><p>${esc(d.listingTitle)}</p>
      <p class="sub">This page stands in for Telebirr, CBE Birr and card payment while Michu is being tested.</p>
      <button class="btn" id="tPay">Pretend to pay</button> <button class="btn ghost" id="tFail">Pretend it failed</button><p class="msg" id="tMsg"></p></div></div>`;
    const go = async (what) => {
      try { await send('POST', `/api/pay/test/${m[1]}/${what}`); location.hash = `#/pay-done/${d.requestId}`; }
      catch (e) { const t = app.querySelector('#tMsg'); t.className = 'msg err'; t.textContent = e.message; }
    };
    app.querySelector('#tPay').onclick = () => go('pay'); app.querySelector('#tFail').onclick = () => go('fail');
  } });

  // After paying we need the guest's private code to show the request. It is in this browser's "My trips" list.
  Michu.routes.push({ re: /^\/pay-done\/(RQ[0-9A-F]*)$/, render: (m) => {
    let code = '';
    try { code = (JSON.parse(localStorage.getItem('michu.trips') || '[]').find((t) => t.id === m[1]) || {}).code || ''; } catch (e) { /* none */ }
    if (m[1] && code) { location.replace(`#/request/${m[1]}?code=${encodeURIComponent(code)}`); return; }
    app.innerHTML = '<div class="host"><div class="panel done"><h1>Thank you</h1><p>If your payment went through you will see it under <a href="#/trips">My trips</a>, or use your reference and private code to open the request.</p></div></div>';
  } });
})();
