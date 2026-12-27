// Admin: approve or reject host listings and claims.
(() => {
  const { esc, api, send, birr, app } = Michu;
  const STATUS = Michu.hostStatus || { pending: ['Waiting for review', 'pending'], approved: ['Live on Michu', 'live'], rejected: ['Not approved', 'rejected'] };

  const VBADGE = { pending: 'Documents to check', verified: 'Verified', rejected: 'Not verified' };
  const verifyBox = (r) => {
    const v = r.verification, o = r.owner;
    return `<div class="panel proof"><b>Proof of ownership</b> ${v ? `<span class="status ${v.status === 'verified' ? 'live' : v.status === 'rejected' ? 'rejected' : 'pending'}">${VBADGE[v.status]}</span>` : '<span class="status rejected">None sent</span>'}
      ${o ? `<p class="sub small">Account: ${esc(o.name)} · ${esc(o.email)} · ${esc(o.phone)}</p>` : '<p class="sub small">No account (old submission).</p>'}
      ${v ? `<dl class="facts"><div><dt>Relation</dt><dd>${esc(v.relation)}</dd></div><div><dt>Business name</dt><dd>${esc(v.businessName)}</dd></div><div><dt>Licence no.</dt><dd>${esc(v.licenseNo)}</dd></div><div><dt>TIN</dt><dd>${esc(v.tin || '–')}</dd></div></dl>
        ${(v.docs || []).map((d) => `<button class="linkbtn" data-doc="${esc(d)}">View document</button>`).join(' ')}<div class="docview"></div>
        ${v.note ? `<p class="sub small">Note to owner: ${esc(v.note)}</p>` : ''}` : ''}
      <p class="sub small">Approving means you checked the licence (and called the phone number if it is a claim). The scan is then deleted.</p></div>`;
  };

  async function renderAdmin() {
    document.title = 'Review listings · Michu';
    if (!(await Michu.needUser('admin'))) return;
    let list;
    try { list = await api('/api/admin/records'); }
    catch (e) {
      app.innerHTML = `<div class="host"><p class="empty">${esc(e.message)} <a href="#/signin?next=%2Fadmin">Sign in again</a></p></div>`;
      return;
    }
    const row = (r) => {
      const f = r.fields, [label, cls] = STATUS[r.status];
      return `<article class="panel review">
        <div class="review-head"><span class="status ${cls}">${label}</span> <b>${r.kind === 'claim' ? 'Claim' : 'New listing'}</b> · sent ${new Date(r.createdAt).toLocaleString()} by ${esc(r.contactName)}</div>
        ${verifyBox(r)}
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
    const [reports, vids] = await Promise.all([api('/api/admin/reports').catch(() => []), api('/api/admin/verified').catch(() => [])]);
    const openReports = reports.filter((x) => x.status === 'open');
    const reportsHtml = `<h2>Problem reports ${openReports.length ? `<span class="status pending">${openReports.length} open</span>` : ''}</h2>${reports.length ? reports.map((x) => `<article class="panel review"><div class="review-head"><span class="status ${x.status === 'open' ? 'pending' : 'live'}">${x.status === 'open' ? 'Open' : 'Done'}</span> <b>${esc(x.kind)}</b> · ${new Date(x.at).toLocaleString()}</div>
        <p><a href="#/rooms/${esc(x.listingId)}">${esc(x.title)}</a> <small class="sub">${esc(x.city)}</small></p>${x.message ? `<p class="sub">${esc(x.message)}</p>` : ''}${x.contact ? `<p class="sub small">Reporter: ${esc(x.contact)}</p>` : ''}
        <div class="actions"><button class="btn ghost" data-rp="${esc(x.id)}" data-st="${x.status === 'open' ? 'done' : 'open'}">${x.status === 'open' ? 'Mark done' : 'Reopen'}</button></div></article>`).join('') : '<p class="empty">No reports.</p>'}`;
    const verifyHtml = `<h2>Verify a listing</h2><div class="panel"><p class="sub small">After you call the number on file and confirm it belongs to the owner, mark it verified. It then shows a badge to guests.</p>
      <form id="vf"><label>Find a listing<input name="q" placeholder="Name of the hotel"></label><button class="btn ghost">Search</button></form><div id="vres"></div><p class="sub small">${vids.length} verified so far.</p></div>`;
    const pending = list.filter((r) => r.status === 'pending' || r.hasEdit);
    app.innerHTML = `<div class="host wide"><h1>Review listings</h1><p class="sub"><a href="#/feedback-admin">Tester feedback and demo reset ›</a></p>
      <p class="sub">${pending.length} waiting · ${list.length} in total</p>
      ${list.length ? list.map(row).join('') : '<p class="empty">Nothing submitted yet.</p>'}${reportsHtml}${verifyHtml}</div>`;
    app.querySelectorAll('[data-rp]').forEach((b) => b.addEventListener('click', async () => { try { await send('POST', '/api/admin/reports', { id: b.dataset.rp, status: b.dataset.st }); renderAdmin(); } catch (e) { alert(e.message); } }));
    app.querySelector('#vf').addEventListener('submit', async (e) => {
      e.preventDefault();
      const term = new FormData(e.target).get('q');
      const r = await api('/api/search?where=' + encodeURIComponent(term));
      const vset = new Set(vids);
      app.querySelector('#vres').innerHTML = r.results.slice(0, 12).map((l) => `<div class="actions" style="margin:8px 0"><span><b>${esc(l.title)}</b> <small class="sub">${esc(l.city)} · ${esc(l.phone || 'no phone')}</small></span> <button class="btn${vset.has(l.id) ? '' : ' ghost'}" data-v="${esc(l.id)}" data-on="${vset.has(l.id) ? 0 : 1}">${vset.has(l.id) ? '✔ Verified (remove)' : 'Mark verified'}</button></div>`).join('') || '<p class="sub">No match.</p>';
      app.querySelectorAll('[data-v]').forEach((b) => b.addEventListener('click', async () => { try { await send('POST', '/api/admin/verify', { id: b.dataset.v, verified: b.dataset.on === '1' }); renderAdmin(); } catch (er) { alert(er.message); } }));
    });
    app.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      try { await send('POST', '/api/admin/review', { id: b.dataset.id, createdAt: b.dataset.c, action: b.dataset.a }); renderAdmin(); }
      catch (e) { alert(e.message); b.disabled = false; }
    }));
    app.querySelectorAll('[data-s]').forEach((b) => b.addEventListener('click', async () => {
      b.disabled = true;
      let note = '';
      if (b.dataset.s === 'rejected') { note = prompt('Why is it not approved? The owner will see this (optional).') ; if (note === null) { b.disabled = false; return; } }
      try { await send('POST', '/api/admin/review', { id: b.dataset.id, createdAt: b.dataset.c, status: b.dataset.s, note }); renderAdmin(); }
      catch (e) { alert(e.message); b.disabled = false; }
    }));
    app.querySelectorAll('[data-doc]').forEach((b) => b.addEventListener('click', async () => {
      const box = b.parentNode.querySelector('.docview');
      try {
        const d = await api('/api/admin/doc?name=' + encodeURIComponent(b.dataset.doc));
        box.innerHTML = d.mime === 'application/pdf' ? `<a href="${d.dataUrl}" target="_blank" rel="noopener">Open PDF</a>` : `<img src="${d.dataUrl}" alt="Document" style="max-width:100%;max-height:520px;margin-top:8px">`;
      } catch (e) { alert(e.message); }
    }));
  }

  Michu.routes.push({ re: /^\/admin$/, render: renderAdmin });
})();
