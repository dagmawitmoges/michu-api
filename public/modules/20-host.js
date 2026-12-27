// Hosts: sign in, list or claim a property with photos, a price and proof of ownership, manage it and answer booking requests.
(() => {
  const { esc, api, send, birr, fmtDate, app } = Michu;
  const opts = api('/api/host/options').catch(() => ({ amenities: [], maxPhotos: 8 }));
  const STATUS = { pending: ['Waiting for review', 'pending'], approved: ['Live on Michu', 'live'], rejected: ['Not approved', 'rejected'] };
  Michu.hostStatus = STATUS;

  // Hooks into the core pages.
  Michu.hooks.navMain.push(() => '<a href="#/host/new" class="btn ghost">List your property</a>');
  Michu.hooks.homeSide.push(() => `<div class="panel host-cta">
      <h3>Own a hotel or apartment?</h3>
      <p>List it on Michu for free. Add your photos, prices and phone number, and guests contact you directly.</p>
      <a class="btn" href="#/host/new">List your property</a>
      <a class="link" href="#/host/new?mode=claim">Already listed? Claim it</a>
    </div>`);
  Michu.hooks.cardPhoto.push((l) => (l.owner ? '<span class="badge own">Owner verified</span>' : ''));
  Michu.hooks.roomSections.push((l) => (!l.owner && !l.claimed && l.osm
    ? `<p class="claim">Is this your property? <a href="#/host/new?mode=claim&id=${l.id}">Claim it</a> to add photos and prices.</p>` : ''));

  // Shrink photos in the browser before upload (max 1600 px, JPEG), so uploads stay small.
  function shrink(file) {
    return new Promise((resolve, reject) => {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return reject(new Error(`${file.name} is not a JPEG, PNG or WebP image.`));
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        resolve(c.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = () => reject(new Error(`Could not read ${file.name}.`));
      img.src = URL.createObjectURL(file);
    });
  }

  function fieldsHtml(f, o, isNew) {
    const opt = (list, cur) => list.map((v) => `<option ${v === cur ? 'selected' : ''}>${esc(v)}</option>`).join('');
    const req = isNew ? '<em>required</em>' : '';
    return `
      <fieldset><legend>The property</legend>
        <label>Property name ${req}<input name="title" value="${esc(f.title)}" maxlength="120" ${isNew ? 'required' : ''}></label>
        <label>Name in Amharic <em>optional</em><input name="nameAm" value="${esc(f.nameAm)}" maxlength="120" class="am"></label>
        <div class="two">
          <label>Type ${req}<select name="type" ${isNew ? 'required' : ''}><option value="">Choose…</option>${opt(Michu.meta.types, f.type)}</select></label>
          ${isNew ? `<label>Town <em>required</em><select name="city" required><option value="">Choose…</option>${opt(Michu.meta.townList, f.city)}</select></label>`
            : `<label>Town<input value="${esc(f.city)}" disabled></label>`}
        </div>
        <label>Area or street <em>optional</em><input name="area" value="${esc(f.area)}" maxlength="120" placeholder="e.g. Bole, near Edna Mall"></label>
        <label>Description <em>optional</em><textarea name="description" rows="4" maxlength="2000" placeholder="What makes your place good to stay in?">${esc(f.description)}</textarea></label>
      </fieldset>
      <fieldset><legend>Price and rooms</legend>
        <div class="three">
          <label>Price per night (birr)<input name="priceEtb" type="number" min="100" max="500000" value="${esc(f.priceEtb ?? '')}" placeholder="e.g. 3500"></label>
          <label>Max guests<input name="maxGuests" type="number" min="1" max="200" value="${esc(f.maxGuests ?? '')}"></label>
          <label>Rooms<input name="rooms" type="number" min="1" max="2000" value="${esc(f.rooms ?? '')}"></label>
        </div>
        <div class="checks">${o.amenities.map((a) => `<label><input type="checkbox" name="amenities" value="${esc(a)}" ${(f.amenities || []).includes(a) ? 'checked' : ''}> ${esc(a)}</label>`).join('')}</div>
      </fieldset>
      <fieldset><legend>How guests reach you</legend>
        <p class="sub small">Give at least a phone number or an email.</p>
        <div class="three">
          <label>Phone<input name="phone" value="${esc(f.phone)}" maxlength="60" placeholder="+251 9…"></label>
          <label>Email<input name="email" type="email" value="${esc(f.email)}" maxlength="120"></label>
          <label>Website<input name="website" value="${esc(f.website)}" maxlength="200"></label>
        </div>
      </fieldset>`;
  }

  function readFields(form) {
    const fd = new FormData(form);
    const f = {};
    for (const k of ['title', 'nameAm', 'type', 'city', 'area', 'description', 'priceEtb', 'maxGuests', 'rooms', 'phone', 'email', 'website']) f[k] = fd.get(k) ?? '';
    f.amenities = fd.getAll('amenities');
    return f;
  }

  const pickerHtml = (label, max) => `<fieldset class="pick"><legend>${label}</legend>
    <p class="sub small">Up to ${max} photos. Bright photos of rooms, the building and the view work best. They are resized before upload.</p>
    <label class="upload">＋ Add photos<input type="file" accept="image/jpeg,image/png,image/webp" multiple hidden></label>
    <div class="previews new"></div><p class="msg err pick-msg"></p></fieldset>`;

  function photoPicker(root, max, existing = 0) {
    const input = root.querySelector('.pick input[type=file]');
    const previews = root.querySelector('.previews.new');
    const picked = [];
    const draw = () => {
      previews.innerHTML = picked.map((d, i) => `<figure><img src="${d}" alt="New photo ${i + 1}"><button type="button" data-i="${i}" aria-label="Remove photo">×</button></figure>`).join('');
      previews.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { picked.splice(Number(b.dataset.i), 1); draw(); }));
    };
    input.addEventListener('change', async () => {
      const msg = root.querySelector('.pick-msg');
      msg.textContent = '';
      for (const file of input.files) {
        if (existing + picked.length >= max) { msg.textContent = `Up to ${max} photos.`; break; }
        try { picked.push(await shrink(file)); } catch (e) { msg.textContent = e.message; }
      }
      input.value = '';
      draw();
    });
    return () => picked;
  }

  // Proof of ownership: only what is needed to check that the person may list this property.
  const verifyHtml = () => `<fieldset class="verify"><legend>Prove this property is yours</legend>
      <p class="sub small">Michu checks this before your listing goes live, then shows a <b>Verified</b> badge to guests. Only the Michu admin can see what you send here. The scan is deleted as soon as it has been checked; only the licence number is kept.
        Do not send your ID card or bank details.</p>
      <div class="two"><label>You are the <em>required</em><select name="relation" required><option value="">Choose…</option><option value="owner">Owner</option><option value="manager">Manager or authorised person</option></select></label>
      <label>Business name on the licence <em>required</em><input name="businessName" maxlength="120" required></label></div>
      <div class="two"><label>Business licence number <em>required</em><input name="licenseNo" maxlength="40" required></label>
      <label>TIN <em>optional</em><input name="tin" inputmode="numeric" maxlength="12"></label></div>
      <label class="upload2">Photo or scan of the business licence <em>required</em><input type="file" name="docs" accept="image/jpeg,image/png,image/webp,application/pdf" multiple required></label>
      <p class="sub small">JPEG, PNG or PDF, up to 3 files, 4 MB each.</p></fieldset>`;
  function fileToData(file) {
    if (file.size > 4 * 1024 * 1024 && file.type === 'application/pdf') return Promise.reject(new Error(`${file.name} is over 4 MB.`));
    if (file.type === 'application/pdf') return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(new Error('Could not read ' + file.name)); fr.readAsDataURL(file); });
    return shrink(file);
  }
  async function readVerification(form) {
    const fd = new FormData(form), files = [...form.querySelector('input[name=docs]').files];
    if (!files.length) throw new Error('Add a photo or scan of your business licence.');
    return { relation: fd.get('relation'), businessName: fd.get('businessName'), licenseNo: fd.get('licenseNo'), tin: fd.get('tin'), docs: await Promise.all(files.slice(0, 3).map(fileToData)) };
  }

  async function renderNew(m, q) {
    if (!(await Michu.needUser())) return;
    if (Michu.user.role === 'admin') { app.innerHTML = '<div class="host"><h1>Owner accounts only</h1><p class="empty">The admin account cannot list properties. Sign out and use an owner account.</p></div>'; return; }
    const o = await opts;
    const mode = q.get('mode') === 'claim' ? 'claim' : 'new';
    document.title = 'List your property · Michu';
    let claimed = null;
    if (mode === 'claim' && q.get('id')) { try { claimed = await api('/api/listings/' + q.get('id')); } catch { claimed = null; } }
    app.innerHTML = `<div class="host">
      <h1>List your property on Michu</h1>
      <p class="sub">Free for owners. Guests see your photos, price and phone number, and contact you directly.</p>
      <div class="tabs" role="tablist">
        <a role="tab" href="#/host/new" aria-selected="${mode === 'new'}">Add a new property</a>
        <a role="tab" href="#/host/new?mode=claim" aria-selected="${mode === 'claim'}">Claim an existing listing</a>
      </div>
      ${mode === 'claim' && !claimed ? `<div class="panel">
          <label>Find your property by name<input id="find" placeholder="e.g. Ghion Hotel" autocomplete="off"></label>
          <ul class="found" id="found"></ul>
          <p class="sub small">Can't find it? <a href="#/host/new">Add it as a new property</a>.</p></div>` : ''}
      ${mode === 'new' || claimed ? `<form id="hostForm" class="hostform" novalidate>
        ${claimed ? `<div class="panel claiming"><b>Claiming:</b> ${esc(claimed.title)} · ${esc(claimed.type)} in ${esc(claimed.city)}
          ${claimed.claimed ? '<p class="msg err">This listing has already been claimed.</p>' : ''}</div>` : ''}
        <p class="sub small">Signed in as <b>${esc(Michu.user.name)}</b> (${esc(Michu.user.email)}).</p>
        ${fieldsHtml(claimed || {}, o, !claimed)}
        ${pickerHtml('Photos', o.maxPhotos)}
        ${verifyHtml()}
        <p class="sub small">Michu checks every new listing and claim before it goes live, usually within a day.</p>
        <button class="reserve" ${claimed?.claimed ? 'disabled' : ''}>${claimed ? 'Send claim' : 'Submit listing'}</button>
        <p class="msg" id="hostMsg"></p>
      </form>` : ''}
    </div>`;

    const find = app.querySelector('#find');
    if (find) {
      let t;
      find.addEventListener('input', () => {
        clearTimeout(t);
        t = setTimeout(async () => {
          const list = (await api('/api/suggest?q=' + encodeURIComponent(find.value))).filter((s) => s.id && !s.id.startsWith('h'));
          app.querySelector('#found').innerHTML = find.value && !list.length ? '<li class="sub">No match.</li>'
            : list.map((s) => `<li><a href="#/host/new?mode=claim&id=${s.id}"><b>${esc(s.label)}</b> <span class="sub">${esc(s.hint)}</span></a></li>`).join('');
        }, 200);
      });
      find.focus();
    }

    const formEl = app.querySelector('#hostForm');
    if (!formEl) return;
    const getPhotos = photoPicker(formEl, o.maxPhotos);
    formEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = app.querySelector('#hostMsg'), btn = formEl.querySelector('.reserve');
      msg.className = 'msg'; msg.textContent = 'Uploading…'; btn.disabled = true;
      try {
        const body = { mode: claimed ? 'claim' : 'new', claimId: claimed?.id, fields: readFields(formEl), photos: getPhotos(), verification: await readVerification(formEl) };
        await send('POST', '/api/host/listings', body);
        showDone(!!claimed);
      } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; btn.disabled = false; }
    });
  }

  function showDone(isClaim) {
    app.innerHTML = `<div class="host"><div class="panel done">
      <h1>Thank you! ${isClaim ? 'Your claim was sent.' : 'Your listing was submitted.'}</h1>
      <p>Michu will check your business licence, and may call the phone number you gave. This usually takes a day. After that your listing goes live with a <b>Verified</b> badge.</p>
      <p><a class="btn" href="#/host">See my listings</a></p>
    </div></div>`;
  }

  async function renderDash() {
    document.title = 'My listings · Michu';
    await Michu.userReady;
    const u = Michu.user;
    if (!u) {
      app.innerHTML = `<div class="host narrow"><h1>List your property on Michu</h1>
        <p class="sub">Free for owners. Guests see your photos, price and phone number, and contact you directly.</p>
        <div class="panel"><ol class="steps"><li><b>Create an owner account</b> with your name, email and phone.</li><li><b>Add your property</b> and photos, or claim the one already on Michu.</li><li><b>Prove it is yours</b> with your business licence. We check it, then show a Verified badge.</li></ol>
          <p><a class="btn" href="#/register?next=${encodeURIComponent('/host')}">Create an account</a> <a class="btn ghost" href="#/signin?next=${encodeURIComponent('/host')}">Sign in</a></p></div></div>`;
      return;
    }
    if (u.role === 'admin') { location.hash = '#/admin'; return; }
    let list;
    try { list = await api('/api/host/mine'); } catch (e) { app.innerHTML = `<div class="host"><p class="empty">${esc(e.message)}</p></div>`; return; }
    const VS = { pending: 'Documents being checked', verified: 'Verified', rejected: 'Not verified' };
    app.innerHTML = `<div class="host"><h1>My listings</h1>
      <p><a class="btn" href="#/host/new">Add a property</a> <a class="btn ghost" href="#/host/new?mode=claim">Claim an existing listing</a></p>
      ${list.length ? list.map((r) => { const [label, cls] = STATUS[r.status]; return `<div class="panel"><div class="review-head"><span class="status ${cls}">${label}</span> ${r.verification ? `<span class="sub small">${VS[r.verification.status] || ''}</span>` : ''}</div>
        <h3>${esc(r.fields.title || r.base?.title)} <small class="sub">${esc(r.fields.city || r.base?.city || '')}</small></h3><p><a class="btn ghost" href="#/host/manage?id=${esc(r.id)}">Manage</a> ${r.status === 'approved' ? `<a href="#/rooms/${esc(r.id)}">View public page ›</a>` : ''}</p></div>`; }).join('')
        : '<p class="empty">You have not added a property yet.</p>'}</div>`;
  }

  const REQ = { pending: ['New', 'pending'], accepted: ['Accepted', 'live'], declined: ['Declined', 'rejected'], cancelled: ['Cancelled by guest', 'rejected'] };

  function inboxHtml(list) {
    if (!list.length) return '<p class="sub">No booking requests yet.</p>';
    return `<ul class="inbox">${list.map((r) => `<li class="panel">
        <div class="review-head"><span class="status ${REQ[r.status][1]}">${REQ[r.status][0]}</span> <b>${esc(r.name)}</b> · ☎ <a href="tel:${esc(r.phone)}">${esc(r.phone)}</a></div>
        <p><b>${fmtDate(r.in)} – ${fmtDate(r.out)}</b> · ${r.guests} guest${r.guests > 1 ? 's' : ''} · sent ${new Date(r.createdAt).toLocaleDateString()}</p>
        ${r.message ? `<p class="sub">“${esc(r.message)}”</p>` : ''}
        ${r.payment ? `<p class="sub"><b>Payment:</b> ${({ initiated: 'started, not finished', paid: 'paid', failed: 'failed', refunded: 'refunded', refund_pending: 'refund pending' })[r.payment.status] || r.payment.status} · ${Number(r.payment.amountEtb).toLocaleString()} birr${r.payment.provider === 'test' ? ' (test payment, not real money)' : ''}</p>` : ''}
        ${r.status === 'pending' ? `<div class="actions"><button class="btn" data-req="${r.id}" data-s="accepted">Accept</button><button class="btn ghost" data-req="${r.id}" data-s="declined">Decline</button></div>` : ''}
      </li>`).join('')}</ul>`;
  }

  const verifyBanner = (r) => {
    const v = r.verification;
    if (!v) return '';
    if (v.status === 'verified') return '<div class="panel done"><b>✔ Verified.</b> Guests see a Verified badge on your listing.</div>';
    if (v.status === 'pending') return '<div class="panel"><b>We are checking your documents.</b> This usually takes a day. We may call the phone number you gave.</div>';
    return `<div class="panel err"><b>We could not verify this listing.</b> ${v.note ? esc(v.note) : ''}<form id="reverify" class="hostform">${verifyHtml()}<button class="btn">Send documents again</button><p class="msg" id="rvmsg"></p></form></div>`;
  };

  async function renderManage(m, q) {
    document.title = 'Manage your listing · Michu';
    if (!(await Michu.needUser())) return;
    const key = q.get('id');
    if (!key) { location.hash = '#/host'; return; }
    const o = await opts;
    let r, inbox;
    try { [r, inbox] = await Promise.all([api('/api/host/manage?id=' + encodeURIComponent(key)), api('/api/host/requests?id=' + encodeURIComponent(key))]); }
    catch (e) { app.innerHTML = `<div class="host"><p class="empty">${esc(e.message)} <a href="#/host">Back to my listings</a></p></div>`; return; }
    const [label, cls] = STATUS[r.status];
    const f = { ...r.fields, city: r.fields.city || r.base?.city };
    const waiting = inbox.filter((x) => x.status === 'pending').length;
    const st = r.status === 'approved' ? await api('/api/host/stats?id=' + encodeURIComponent(key)).catch(() => null) : null;
    const statsHtml = st ? `<h2>This month</h2><div class="panel"><dl class="nums"><div><dt>${st.views30}</dt><dd>page views</dd></div><div><dt>${st.requests}</dt><dd>requests</dd></div><div><dt>${st.accepted}</dt><dd>accepted</dd></div><div><dt>${st.pending}</dt><dd>waiting</dd></div></dl>
      ${st.verified ? '<p><span class="vbadge inline">✔ Verified by Michu</span></p>' : '<p class="sub small">Not verified yet. Michu may call your listed phone number to confirm it is yours.</p>'}</div>
      <h2>Dates you are not available</h2><div class="panel" id="blockBox"><p class="sub small">Guests cannot request these dates, and your listing is hidden from searches for them.</p>
        <ul id="blockList" class="trips">${st.blocked.map((b, i) => `<li><span>${Michu.fmtDate(b.from)} – ${Michu.fmtDate(b.to)}</span> <button class="linkbtn" data-rm="${i}">Remove</button></li>`).join('') || '<li class="sub">None</li>'}</ul>
        <form id="blockForm" class="fields"><label>From<input type="date" name="from" required></label><label>Until (check-out day)<input type="date" name="to" required></label><button class="btn ghost">Block these dates</button></form></div>` : '';
    app.innerHTML = `<div class="host">
      <h1>${esc(r.fields.title || r.base?.title)}</h1>
      <p><span class="status ${cls}">${label}</span> ${r.status === 'approved' ? `<a href="#/rooms/${r.id}">View the public page ›</a>` : ''}</p>
      ${r.hasEdit ? '<div class="panel done"><b>Your changes are waiting for review.</b> Price, phone and facilities are already live. Name, town and photo changes go live once Michu approves them.</div>' : ''}
      ${verifyBanner(r)}
      ${statsHtml}
      ${r.status === 'approved' ? `<h2>Booking requests ${waiting ? `<span class="status pending">${waiting} new</span>` : ''}</h2><div id="inbox">${inboxHtml(inbox)}</div>` : ''}
      <h2>Listing details</h2>
      <form id="hostForm" class="hostform" novalidate>
        ${fieldsHtml(f, o, r.kind === 'new')}
        <fieldset><legend>Current photos</legend>
          ${r.uploads.length ? `<div class="previews">${r.uploads.map((u, i) => `<figure><img src="/uploads/${esc(u)}" alt="Photo ${i + 1}"><label class="rm"><input type="checkbox" name="remove" value="${esc(u)}"> Remove</label></figure>`).join('')}</div>` : '<p class="sub">No photos yet.</p>'}
        </fieldset>
        ${pickerHtml('Add photos', o.maxPhotos)}
        <button class="reserve">Save changes</button>
        <p class="msg" id="hostMsg"></p>
      </form></div>`;

    app.querySelector('#inbox')?.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-req]');
      if (!b) return;
      b.disabled = true;
      try {
        await send('POST', `/api/host/requests/${b.dataset.req}?id=${encodeURIComponent(key)}`, { status: b.dataset.s });
        app.querySelector('#inbox').innerHTML = inboxHtml(await api('/api/host/requests?id=' + encodeURIComponent(key)));
      } catch (err) { alert(err.message); b.disabled = false; }
    });

    app.querySelector('#reverify')?.addEventListener('submit', async (e) => {
      e.preventDefault(); const msg = app.querySelector('#rvmsg');
      try { await send('POST', '/api/host/verification?id=' + encodeURIComponent(key), await readVerification(e.target)); await renderManage(m, q); }
      catch (err) { msg.className = 'msg err'; msg.textContent = err.message; }
    });
    const saveBlocks = async (ranges) => { try { await send('PUT', '/api/host/blocked?id=' + encodeURIComponent(key), { ranges }); renderManage(m, q); } catch (e) { alert(e.message); } };
    app.querySelector('#blockForm')?.addEventListener('submit', (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); if (v.to <= v.from) { alert('Check-out must be after the first date.'); return; } saveBlocks([...st.blocked, { from: v.from, to: v.to }]); });
    app.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => saveBlocks(st.blocked.filter((_, i) => i !== Number(b.dataset.rm)))));
    const formEl = app.querySelector('#hostForm');
    const getPhotos = photoPicker(formEl, o.maxPhotos, r.uploads.length);
    formEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = app.querySelector('#hostMsg'), btn = formEl.querySelector('.reserve');
      msg.className = 'msg'; msg.textContent = 'Saving…'; btn.disabled = true;
      try {
        await send('PUT', '/api/host/manage?id=' + encodeURIComponent(key), { fields: readFields(formEl), photos: getPhotos(), removePhotos: new FormData(formEl).getAll('remove') });
        await renderManage(m, q);
        const ok = app.querySelector('#hostMsg'); ok.className = 'msg ok'; ok.textContent = r.status === 'approved' ? 'Saved. Changes are live.' : 'Saved.';
      } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; btn.disabled = false; }
    });
  }

  Michu.routes.push({ re: /^\/host$/, render: renderDash });
  Michu.routes.push({ re: /^\/host\/new$/, render: renderNew });
  Michu.routes.push({ re: /^\/host\/manage$/, render: renderManage });
})();
