// Booking requests: a request form on each listing, a status page per request, and "My trips".
(() => {
  const { esc, api, send, fmtDate, app } = Michu;
  const KEY = 'michu.trips';
  const trips = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } };
  const remember = (t) => localStorage.setItem(KEY, JSON.stringify([t, ...trips().filter((x) => x.id !== t.id)].slice(0, 50)));
  const today = () => new Date().toISOString().slice(0, 10);
  Michu.hooks.requestPage = Michu.hooks.requestPage || []; // (request, code) => html, for later modules
  const LABEL = { pending: ['Waiting for the property', 'pending'], accepted: ['Accepted', 'live'], declined: ['Declined', 'rejected'], cancelled: ['Cancelled', 'rejected'] };

  Michu.hooks.nav.push(() => '<a href="#/trips" class="navlink">My trips</a>');

  Michu.hooks.roomAside.push((l, q) => !l.owner ? `<div class="book"><h2 style="margin:0 0 6px;font-size:19px">Booking</h2><p class="sub small" style="margin:0">This property does not take requests on Michu yet. ${l.phone || l.email || l.website ? 'Contact them directly above.' : 'We have no contact details for it.'} Is it yours? <a href="#/host">Claim this listing</a> to receive requests here.</p></div>` : `<form class="book request" id="requestForm" data-id="${l.id}">
      <h2 style="margin:0 0 4px;font-size:19px">Request to book</h2>
      <p class="sub small" style="margin:0 0 10px">${l.priceEtb ? 'The property confirms availability and the final price.' : 'No price listed yet. The property replies with a price and availability.'}</p>
      <div class="fields">
        <label>Check in<input type="date" name="in" min="${today()}" value="${esc(q.get('in') || '')}" required></label>
        <label>Check out<input type="date" name="out" min="${today()}" value="${esc(q.get('out') || '')}" required></label>
        <label class="wide">Guests<input type="number" name="guests" min="1" max="30" value="${esc(q.get('guests') || 1)}" required></label>
        <label class="wide">Your name<input name="name" maxlength="80" autocomplete="name" required></label>
        <label class="wide">Phone<input name="phone" type="tel" maxlength="40" autocomplete="tel" placeholder="+251 9…" required></label>
        <label class="wide">Message <span class="opt">optional</span><textarea name="message" rows="2" maxlength="1000"></textarea></label>
      </div>
      <button class="reserve">Send request</button>
      <p class="msg" id="requestMsg"></p>
    </form>`);

  app.addEventListener('change', (e) => {
    const f = e.target.form;
    if (f?.id === 'requestForm' && e.target.name === 'in') f.elements.out.min = e.target.value;
  });
  app.addEventListener('submit', async (e) => {
    if (e.target.id !== 'requestForm') return;
    e.preventDefault();
    const f = e.target, msg = f.querySelector('#requestMsg'), btn = f.querySelector('.reserve');
    const v = Object.fromEntries(new FormData(f));
    btn.disabled = true; msg.className = 'msg'; msg.textContent = 'Sending…';
    try {
      const r = await send('POST', '/api/requests', { ...v, guests: Number(v.guests), listingId: f.dataset.id });
      remember({ id: r.id, code: r.code, title: document.querySelector('.room h1')?.textContent || '', in: v.in, out: v.out });
      location.hash = `#/request/${r.id}?code=${r.code}&new=1`;
    } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; btn.disabled = false; }
  });

  async function renderRequest(m, q) {
    const id = m[1], code = q.get('code');
    let r;
    try { r = await api(`/api/requests/${id}?code=${encodeURIComponent(code || '')}`); }
    catch (e) { app.innerHTML = `<div class="host"><p class="empty">${esc(e.message)}</p></div>`; return; }
    remember({ id: r.id, code, title: r.listingTitle, in: r.in, out: r.out });
    const [label, cls] = LABEL[r.status];
    document.title = `Request ${r.id} · Michu`;
    app.innerHTML = `<div class="host">
      ${q.get('new') ? `<div class="panel done"><h1>Request sent</h1><p>The property will reply soon. Your reference is <b>${r.id}</b> and your private code is <b>${esc(code)}</b>. Save both: they are the only way to see your request on another phone or browser.</p><p><button class="btn ghost" id="copyLink">Copy my request link</button></p></div>` : ''}
      <h1>${esc(r.listingTitle)}</h1>
      <p><span class="status ${cls}">${label}</span></p>
      <div class="panel">
        <dl class="facts">
          <div><dt>Reference</dt><dd>${r.id}</dd></div>
          <div><dt>Dates</dt><dd>${fmtDate(r.in)} – ${fmtDate(r.out)}</dd></div>
          <div><dt>Guests</dt><dd>${r.guests}</dd></div>
          <div><dt>Name</dt><dd>${esc(r.name)}</dd></div>
        </dl>
        ${r.contact ? `<p>The property accepted. Contact them to confirm payment and arrival: ${[r.contact.phone && `☎ <a href="tel:${esc(r.contact.phone)}">${esc(r.contact.phone)}</a>`, r.contact.email && `✉ <a href="mailto:${esc(r.contact.email)}">${esc(r.contact.email)}</a>`].filter(Boolean).join(' · ') || 'they will call you.'}</p>` : ''}
        ${r.listing ? `<p><a href="#/rooms/${r.listing.id}">View the listing ›</a></p>` : ''}
        ${['pending', 'accepted'].includes(r.status) ? '<button class="btn ghost" id="cancelReq">Cancel request</button>' : ''}
      </div>
      ${Michu.run('requestPage', r, code)}
    </div>`;
    app.querySelector('#copyLink')?.addEventListener('click', async (e) => { try { await navigator.clipboard.writeText(location.href.replace('&new=1', '')); e.target.textContent = 'Link copied'; } catch { e.target.textContent = location.href; } });
    app.querySelector('#cancelReq')?.addEventListener('click', async () => {
      if (!confirm('Cancel this request?')) return;
      try { await send('POST', `/api/requests/${id}/cancel?code=${encodeURIComponent(code)}`); renderRequest(m, new URLSearchParams({ code })); }
      catch (e) { alert(e.message); }
    });
  }

  function renderTrips() {
    document.title = 'My trips · Michu';
    const list = trips();
    app.innerHTML = `<div class="host"><h1>My trips</h1>
      <p class="sub">Requests you sent from this browser.</p>
      ${list.length ? `<ul class="trips">${list.map((t) => `<li><a href="#/request/${t.id}?code=${encodeURIComponent(t.code)}"><b>${esc(t.title)}</b><span class="sub">${fmtDate(t.in)} – ${fmtDate(t.out)} · ${t.id}</span></a></li>`).join('')}</ul>`
        : '<p class="empty">No requests yet. Find a place and send a request.</p>'}
      <form id="findReq" class="panel"><h2 style="margin:0 0 8px;font-size:18px">Find a request from another device</h2>
        <label>Reference<input name="id" placeholder="RQ…" required></label><label>Private code<input name="code" required></label>
        <button class="btn">Find</button><p class="msg" id="findMsg"></p></form></div>`;
    app.querySelector('#findReq').addEventListener('submit', (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); location.hash = `#/request/${v.id.trim().toUpperCase()}?code=${encodeURIComponent(v.code.trim())}`; });
  }

  Michu.routes.push({ re: /^\/request\/(RQ[0-9A-Fa-f]+)$/i, render: (m, q) => renderRequest([m[0], m[1].toUpperCase()], q) });
  Michu.routes.push({ re: /^\/trips$/, render: renderTrips });
})();
