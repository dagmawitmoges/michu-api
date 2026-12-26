// Admin: approve or reject host listings and claims.
(() => {
  const { esc, api, send, birr, app } = Michu;
  const STATUS = Michu.hostStatus || { pending: ['Waiting for review', 'pending'], approved: ['Live on Michu', 'live'], rejected: ['Not approved', 'rejected'] };

  async function renderAdmin() {
    document.title = 'Review listings · Michu';
    const key = sessionStorage.getItem('michuAdmin');
    if (!key) {
      app.innerHTML = `<div class="host"><h1>Review listings</h1><form id="k" class="panel"><label>Admin key<input name="k" type="password" required></label><button class="btn">Open</button>
        <p class="sub small">The key is in data/admin-key.txt on the server.</p></form></div>`;
      app.querySelector('#k').addEventListener('submit', (e) => { e.preventDefault(); sessionStorage.setItem('michuAdmin', new FormData(e.target).get('k').trim()); renderAdmin(); });
      return;
    }
    let list;
    try { list = await api('/api/admin/records?key=' + encodeURIComponent(key)); }
    catch (e) {
      sessionStorage.removeItem('michuAdmin');
      app.innerHTML = `<div class="host"><p class="empty">${esc(e.message)} <a href="#/admin" id="retry">Try again</a></p></div>`;
      app.querySelector('#retry').addEventListener('click', (ev) => { ev.preventDefault(); renderAdmin(); });
      return;
    }
    const row = (r) => {
      const f = r.fields, [label, cls] = STATUS[r.status];
      return `<article class="panel review">
        <div class="review-head"><span class="status ${cls}">${label}</span> <b>${r.kind === 'claim' ? 'Claim' : 'New listing'}</b> · sent ${new Date(r.createdAt).toLocaleString()} by ${esc(r.contactName)}</div>
        <h3>${esc(f.title || r.base?.title)} <small class="sub">${esc(f.type || r.base?.type)} · ${esc(f.city || r.base?.city)}</small></h3>
        ${r.kind === 'claim' ? `<p class="sub small">Existing listing: ${esc(r.base.title)}. Phone on file: ${esc(r.base.phone || 'none')}. Check the claimant by calling that number.</p>` : ''}
        <p>${f.priceEtb ? birr(f.priceEtb) + ' / night · ' : ''}${esc(f.phone || '')} ${esc(f.email || '')} ${f.website ? `· <a href="${esc(f.website)}" target="_blank" rel="noopener nofollow">website</a>` : ''}</p>
        ${f.description ? `<p class="sub">${esc(f.description)}</p>` : ''}
        ${r.hasEdit ? `<div class="panel edit"><b>Edit waiting for review</b><dl class="facts">${Object.keys(r.fields).filter((k) => JSON.stringify(r.fields[k]) !== JSON.stringify((r.liveFields || {})[k])).map((k) => `<div><dt>${esc(k)}</dt><dd><s>${esc((r.liveFields || {})[k] ?? '')}</s> → <b>${esc(r.fields[k] ?? '')}</b></dd></div>`).join('') || '<div><dt>Photos</dt><dd>changed</dd></div>'}</dl>
          <div class="actions"><button class="btn" data-a="edit-approve" data-id="${esc(r.id)}" data-c="${esc(r.createdAt)}">Approve edit</button><button class="btn ghost" data-a="edit-discard" data-id="${esc(r.id)}" data-c="${esc(r.createdAt)}">Discard edit</button></div></div>` : ''}
        ${r.photos.length ? `<div class="previews">${r.photos.map((p) => `<figure><img src="${esc(p.src)}" alt=""></figure>`).join('')}</div>` : ''}
        <div class="actions">
          ${r.status !== 'approved' ? `<button class="btn" data-s="approved" data-id="${esc(r.id)}" data-c="${esc(r.createdAt)}">Approve</button>` : ''}
          ${r.status !== 'rejected' ? `<button class="btn ghost" data-s="rejected" data-id="${esc(r.id)}" data-c="${esc(r.createdAt)}">Reject</button>` : ''}
        </div></article>`;
    };
    const [reports, vids] = await Promise.all([api('/api/admin/reports?key=' + encodeURIComponent(key)).catch(() => []), api('/api/admin/verified?key=' + encodeURIComponent(key)).catch(() => [])]);
    const openReports = reports.filter((x) => x.status === 'open');
    const reportsHtml = `<h2>Problem reports ${openReports.length ? `<span class="status pending">${openReports.length} open</span>` : ''}</h2>${reports.length ? reports.map((x) => `<article class="panel review"><div class="review-head"><span class="status ${x.status === 'open' ? 'pending' : 'live'}">${x.status === 'open' ? 'Open' : 'Done'}</span> <b>${esc(x.kind)}</b> · ${new Date(x.at).toLocaleString()}</div>
        <p><a href="#/rooms/${esc(x.listingId)}">${esc(x.title)}</a> <small class="sub">${esc(x.city)}</small></p>${x.message ? `<p class="sub">${esc(x.message)}</p>` : ''}${x.contact ? `<p class="sub small">Reporter: ${esc(x.contact)}</p>` : ''}
        <div class="actions"><button class="btn ghost" data-rp="${esc(x.id)}" data-st="${x.status === 'open' ? 'done' : 'open'}">${x.status === 'open' ? 'Mark done' : 'Reopen'}</button></div></article>`).join('') : '<p class="empty">No reports.</p>'}`;
    const verifyHtml = `<h2>Verify a listing</h2><div class="panel"><p class="sub small">After you call the number on file and confirm it belongs to the owner, mark it verified. It then shows a badge to guests.</p>
      <form id="vf"><label>Find a listing<input name="q" placeholder="Name of the hotel"></label><button class="btn ghost">Search</button></form><div id="vres"></div><p class="sub small">${vids.length} verified so far.</p></div>`;
    const pending = list.filter((r) => r.status === 'pending' || r.hasEdit);
    app.innerHTML = `<div class="host wide"><h1>Review listings</h1>
      <p class="sub">${pending.length} waiting · ${list.length} in total</p>
      ${list.length ? list.map(row).join('') : '<p class="empty">Nothing submitted yet.</p>'}${reportsHtml}${verifyHtml}</div>`;
    app.querySelectorAll('[data-rp]').forEach((b) => b.addEventListener('click', async () => { try { await send('POST', '/api/admin/reports?key=' + encodeURIComponent(key), { id: b.dataset.rp, status: b.dataset.st }); renderAdmin(); } catch (e) { alert(e.message); } }));
    app.querySelector('#vf').addEventListener('submit', async (e) => {
      e.preventDefault();
      const term = new FormData(e.target).get('q');
      const r = await api('/api/search?where=' + encodeURIComponent(term));
      const vset = new Set(vids);
      app.querySelector('#vres').innerHTML = r.results.slice(0, 12).map((l) => `<div class="actions" style="margin:8px 0"><span><b>${esc(l.title)}</b> <small class="sub">${esc(l.city)} · ${esc(l.phone || 'no phone')}</small></span> <button class="btn${vset.has(l.id) ? '' : ' ghost'}" data-v="${esc(l.id)}" data-on="${vset.has(l.id) ? 0 : 1}">${vset.has(l.id) ? '✔ Verified (remove)' : 'Mark verified'}</button></div>`).join('') || '<p class="sub">No match.</p>';
      app.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', async () => { try { await send('POST', '/api/admin/verify?key=' + encodeURIComponent(key), { id: b.dataset.v, verified: b.dataset.on === '1' }); renderAdmin(); } catch (er) { alert(er.message); } }));
    });
    app.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { await send('POST', '/api/admin/review?key=' + encodeURIComponent(key), { id: b.dataset.id, createdAt: b.dataset.c, action: b.dataset.a }); renderAdmin(); }
      catch (e) { alert(e.message); b.disabled = false; }
    }));
    app.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { await send('POST', '/api/admin/review?key=' + encodeURIComponent(key), { id: b.dataset.id, createdAt: b.dataset.c, status: b.dataset.s }); renderAdmin(); }
      catch (e) { alert(e.message); b.disabled = false; }
    }));
  }

  Michu.routes.push({ re: /^\/admin$/, render: renderAdmin });
})();
