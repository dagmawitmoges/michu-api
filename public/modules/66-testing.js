// Tester guide (#/test), a feedback form (#/feedback) and the admin's feedback list (#/feedback-admin).
(() => {
  const { esc, api, send, app } = Michu;
  const when = (iso) => new Date(iso).toLocaleString();

  async function renderGuide() {
    document.title = 'Try Michu';
    let demo = { on: false }, pay = { mode: 'test' };
    try { [demo, pay] = await Promise.all([api('/api/demo'), api('/api/payments/config')]); } catch (e) { /* show the guide anyway */ }
    const payStep = pay.mode === 'chapa'
      ? 'You go to Chapa\'s own payment page. <b>Use only Chapa\'s test payment details, never your real card or phone money.</b> No real money moves in test mode.'
      : 'You see a pretend checkout page. Press "Pretend to pay". No real money is involved.';
    app.innerHTML = `<div class="host guide">
      <h1>Try Michu</h1>
      <p class="sub">Michu helps people find and book places to stay in Ethiopia. It is being tested, so some things are unfinished. Thank you for helping.</p>
      <div class="panel"><b>Test mode.</b> Prices, payments and bookings made here are for testing only. Please do not enter real card or bank details.</div>
      <h2>If you are a guest</h2>
      <ol class="steps">
        <li>${demo.on ? `Open one of the demo stays: ${demo.stays.map((s) => `<a href="#/rooms/${s.id}">${esc(s.title.replace(' (test listing)', ''))}</a>`).join(', ')}.` : 'Search for a town and open a stay that shows "Request to book".'}</li>
        <li>Pick dates, give your name and phone number, and press <b>Send request</b>. Save your reference and private code.</li>
        <li>Wait for the owner to accept (do the owner steps below in another tab, or ask a friend).</li>
        <li>Open your request from <a href="#/trips">My trips</a>. When it says <b>Accepted</b>, press <b>Pay now</b>. ${payStep}</li>
        <li>Come back to the request. It should say <b>Paid</b>. You can also try cancelling to see the refund rule.</li>
      </ol>
      <h2>If you are a hotel owner</h2>
      ${demo.on ? `<ol class="steps">
        <li><a href="#/signin">Sign in</a> with the demo owner account: email <b>${esc(demo.ownerEmail)}</b>, password <b>${esc(demo.ownerPassword)}</b>. This account is shared by all testers.</li>
        <li>Open <a href="#/host">your dashboard</a>. New booking requests appear in the inbox. Press <b>Accept</b> or <b>Decline</b>.</li>
        <li>After a guest pays, the request shows the payment status.</li></ol>`
      : `<ol class="steps"><li><a href="#/register">Create an owner account</a>, then <a href="#/host/new">add or claim a property</a> with a nightly price. The Michu team approves it first.</li>
        <li>Open <a href="#/host">your dashboard</a> to answer booking requests.</li></ol>`}
      <h2>Tell us what happened</h2>
      <p>Did something confuse you, break, or feel slow? <a class="btn" href="#/feedback">Send feedback</a> It takes one minute.</p>
    </div>`;
  }

  function renderFeedback() {
    document.title = 'Send feedback · Michu';
    app.innerHTML = `<div class="host"><h1>Send feedback</h1>
      <form id="fbForm" class="panel">
        <label>Who were you?<select name="role"><option value="guest">A guest looking for a stay</option><option value="owner">A hotel owner</option><option value="other">Someone else</option></select></label>
        <label>Did it work?<select name="worked"><option value="">Not sure</option><option value="true">Yes, I could finish what I tried</option><option value="false">No, I got stuck</option></select></label>
        <label>What happened?<textarea name="message" rows="5" maxlength="1500" required placeholder="What you tried, what you expected, what went wrong."></textarea></label>
        <label>Phone or email <span class="opt">optional, if we may ask you more</span><input name="contact" maxlength="80"></label>
        <button class="btn">Send</button><p class="msg" id="fbMsg"></p></form></div>`;
    app.querySelector('#fbForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(e.target)), msg = app.querySelector('#fbMsg');
      try { await send('POST', '/api/feedback', { ...v, worked: v.worked === '' ? null : v.worked === 'true' });
        app.innerHTML = '<div class="host"><div class="panel done"><h1>Thank you</h1><p>Your feedback was sent. It helps us fix Michu.</p><p><a href="#/">Back to Michu</a></p></div></div>'; }
      catch (err) { msg.className = 'msg err'; msg.textContent = err.message; }
    });
  }

  async function renderFeedbackAdmin() {
    document.title = 'Feedback · Michu';
    let list;
    try { list = await api('/api/admin/feedback'); } catch (e) { app.innerHTML = `<div class="host"><p class="empty">${esc(e.message)}</p></div>`; return; }
    app.innerHTML = `<div class="host"><h1>Tester feedback</h1><p class="sub">${list.length} message${list.length === 1 ? '' : 's'}</p>
      ${list.length ? `<ul class="inbox">${list.map((f) => `<li class="panel"><div class="review-head"><b>${esc(f.role)}</b> · ${f.worked === true ? '✔ worked' : f.worked === false ? '✖ stuck' : 'not sure'} · ${esc(when(f.at))}</div>
        <p>${esc(f.message)}</p>${f.contact ? `<p class="sub">Contact: ${esc(f.contact)}</p>` : ''}</li>`).join('')}</ul>` : '<p class="empty">Nothing yet.</p>'}
      <p><button class="btn ghost" id="demoReset">Reset demo requests and payments</button> <span class="msg" id="demoMsg"></span></p></div>`;
    app.querySelector('#demoReset').addEventListener('click', async () => {
      if (!confirm('Delete every request and payment made on the demo stays?')) return;
      const m = app.querySelector('#demoMsg');
      try { const r = await send('POST', '/api/admin/demo/reset'); m.textContent = `Removed ${r.removed} request(s).`; } catch (e) { m.className = 'msg err'; m.textContent = e.message; }
    });
  }

  Michu.routes.push({ re: /^\/test$/, render: renderGuide }, { re: /^\/feedback$/, render: renderFeedback }, { re: /^\/feedback-admin$/, render: renderFeedbackAdmin });
})();
