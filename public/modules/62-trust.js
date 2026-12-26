// Verified badge, distance on cards, report a problem, compare stays, share saved list on WhatsApp.
(() => {
  const { esc, api, send, app, birr } = Michu;
  const CK = 'michu.compare';
  const cmp = () => { try { const v = JSON.parse(localStorage.getItem(CK) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

  Michu.hooks.cardPhoto.push((l) => (l.verified ? '<span class="vbadge">✔ Verified</span>' : ''));
  Michu.hooks.cardBody.push((l) => (l.distKm != null ? `<div class="meta">📍 ${l.distKm} km away</div>` : ''));

  Michu.hooks.roomAside.push((l) => `<div class="panel mini-actions">
      <button class="btn ghost" type="button" id="cmpBtn" data-id="${l.id}">${cmp().includes(l.id) ? '✔ In compare list' : '⇄ Compare'}</button>${cmp().length ? ` <a class="linkbtn" href="#/compare">See compare list (${cmp().length})</a>` : ''}
      <details class="report"><summary>Report a problem with this listing</summary>
        <form id="reportForm" data-id="${l.id}"><label>What is wrong?<select name="kind"><option>Wrong phone number</option><option>Closed or does not exist</option><option>Wrong location</option><option>Wrong details or photo</option><option>Something else</option></select></label>
        <label>Details <span class="opt">optional</span><textarea name="message" rows="2" maxlength="500"></textarea></label>
        <label>Your phone or email <span class="opt">optional</span><input name="contact" maxlength="80"></label>
        <button class="btn">Send report</button><p class="msg" id="reportMsg"></p></form></details></div>`);

  app.addEventListener('click', (e) => {
    const b = e.target.closest('#cmpBtn');
    if (!b) return;
    let l = cmp();
    if (l.includes(b.dataset.id)) l = l.filter((x) => x !== b.dataset.id);
    else if (l.length >= 3) { alert('You can compare up to 3 stays.'); return; }
    else l.push(b.dataset.id);
    localStorage.setItem(CK, JSON.stringify(l));
    Michu.route();
  });
  app.addEventListener('submit', async (e) => {
    if (e.target.id !== 'reportForm') return;
    e.preventDefault();
    const msg = e.target.querySelector('#reportMsg');
    try { await send('POST', '/api/report', { ...Object.fromEntries(new FormData(e.target)), listingId: e.target.dataset.id }); msg.className = 'msg'; msg.textContent = 'Thank you. We will check it.'; e.target.querySelector('button').disabled = true; }
    catch (er) { msg.className = 'msg err'; msg.textContent = er.message; }
  });

  async function renderCompare() {
    document.title = 'Compare stays · Michu';
    const ids = cmp();
    if (!ids.length) { app.innerHTML = '<div class="host"><h1>Compare stays</h1><p class="empty">Nothing to compare yet. Open a stay and press Compare.</p></div>'; return; }
    const { results } = await api('/api/search?ids=' + ids.join(','));
    const rows = [
      ['Type', (l) => esc(l.type)], ['Town', (l) => esc(l.city)], ['Stars', (l) => (l.stars ? '★'.repeat(l.stars) : '–')],
      ['Price per night', (l) => (l.priceEtb ? birr(l.priceEtb) : l.estPriceEtb ? `~${birr(l.estPriceEtb)} (estimate)` : '–')],
      ['Phone', (l) => esc(l.phone || '–')], ['Facilities', (l) => esc((l.amenities || []).join(', ') || '–')], ['Verified', (l) => (l.verified ? '✔ Yes' : 'Not yet')],
    ];
    app.innerHTML = `<div class="host wide"><h1>Compare stays</h1><div class="cmpwrap"><table class="cmp"><thead><tr><th></th>${results.map((l) => `<th><a href="#/rooms/${l.id}">${esc(l.title)}</a> <button class="linkbtn" data-cmprm="${l.id}">Remove</button></th>`).join('')}</tr></thead>
      <tbody>${rows.map(([n, f]) => `<tr><th>${n}</th>${results.map((l) => `<td>${f(l)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
    app.querySelectorAll('[data-cmprm]').forEach((b) => b.addEventListener('click', () => { localStorage.setItem(CK, JSON.stringify(cmp().filter((x) => x !== b.dataset.cmprm))); renderCompare(); }));
  }
  Michu.routes.push({ re: /^\/compare$/, render: renderCompare });

  // Saved page: share the list on WhatsApp.
  Michu.hooks.afterRender.push((r) => {
    if (r !== '/saved' || app.querySelector('#shareList')) return;
    let ids = []; try { ids = JSON.parse(localStorage.getItem('michu.saved') || '[]'); } catch {}
    if (!ids.length) return;
    const url = `${location.origin}/#/s?ids=${ids.join(',')}`;
    const h1 = app.querySelector('h1');
    if (h1) h1.insertAdjacentHTML('afterend', `<p><a id="shareList" class="wabtn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent('My Michu trip list: ' + url)}">💬 Share this list on WhatsApp</a></p>`);
  });
})();
