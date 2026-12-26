// Hosts: list or claim a property with photos and a price, manage it with a private link,
// and answer booking requests from an inbox.
(() => {
  const { esc, api, send, birr, fmtDate, app } = Michu;
  const opts = api('/api/host/options').catch(() => ({ amenities: [], maxPhotos: 8 }));
  const STATUS = { pending: ['Waiting for review', 'pending'], approved: ['Live on Michu', 'live'], rejected: ['Not approved', 'rejected'] };
  Michu.hostStatus = STATUS;

  // Hooks into the core pages.
  Michu.hooks.nav.push(() => '<a href="#/host" class="btn ghost">List your property</a>');
  Michu.hooks.homeSide.push(() => `<div class="panel host-cta">
      <h3>Own a hotel or apartment?</h3>
      <p>List it on Michu for free. Add your photos, prices and phone number, and guests contact you directly.</p>
      <a class="btn" href="#/host">List your property</a>
      <a class="link" href="#/host?mode=claim">Already listed? Claim it</a>
    </div>`);
  Michu.hooks.cardPhoto.push((l) => (l.owner ? '<span class="badge own">Owner verified</span>' : ''));
  Michu.hooks.roomSections.push((l) => (!l.owner && !l.claimed && l.osm
    ? `<p class="claim">Is this your property? <a href="#/host?mode=claim&id=${l.id}">Claim it</a> to add photos and prices.</p>` : ''));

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

  async function renderHost(m, q) {
    const o = await opts;
    const mode = q.get('mode') === 'claim' ? 'claim' : 'new';
    document.title = 'List your property · Michu';
    let claimed = null;
    if (mode === 'claim' && q.get('id')) { try { claimed = await api('/api/listings/' + q.get('id')); } catch { claimed = null; } }
    app.innerHTML = `<div class="host">
      <h1>List your property on Michu</h1>
      <p class="sub">Free for owners. Guests see your photos, price and phone number, and contact you directly.</p>
      <div class="tabs" role="tablist">
        <a role="tab" href="#/host" aria-selected="${mode === 'new'}">Add a new property</a>
        <a role="tab" href="#/host?mode=claim" aria-selected="${mode === 'claim'}">Claim an existing listing</a>
      </div>
      ${mode === 'claim' && !claimed ? `<div class="panel">
          <label>Find your property by name<input id="find" placeholder="e.g. Ghion Hotel" autocomplete="off"></label>
          <ul class="found" id="found"></ul>
          <p class="sub small">Can't find it? <a href="#/host">Add it as a new property</a>.</p></div>` : ''}
      ${mode === 'new' || claimed ? `<form id="hostForm" class="hostform" novalidate>
        ${claimed ? `<div class="panel claiming"><b>Claiming:</b> ${esc(claimed.title)} · ${esc(claimed.type)} in ${esc(claimed.city)}
          ${claimed.claimed ? '<p class="msg err">This listing has already been claimed.</p>' : ''}</div>` : ''}
        <fieldset><legend>You</legend><label>Your name <em>required</em><input name="contactName" maxlength="80" required></label></fieldset>
        ${fieldsHtml(claimed || {}, o, !claimed)}
        ${pickerHtml('Photos', o.maxPhotos)}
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
            : list.map((s) => `<li><a href="#/host?mode=claim&id=${s.id}"><b>${esc(s.label)}</b> <span class="sub">${esc(s.hint)}</span></a></li>`).join('');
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
        const body = { mode: claimed ? 'claim' : 'new', claimId: claimed?.id, contactName: new FormData(formEl).get('contactName'), fields: readFields(formEl), photos: getPhotos() };
        const j = await send('POST', '/api/host/listings', body);
        showKey(j.manageKey, !!claimed);
      } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; btn.disabled = false; }
    });
  }

  function showKey(key, isClaim) {
    const link = `${location.origin}/#/host/manage?key=${key}`;
    app.innerHTML = `<div class="host"><div class="panel done">
      <h1>Thank you! ${isClaim ? 'Your claim was sent.' : 'Your listing was submitted.'}</h1>
      <p>Michu will check it, usually within a day. After that it appears in search.</p>
      <h3>Save your private manage link</h3>
      <p class="sub">This is the only way to edit your listing, photos and price later, and to answer booking requests. Bookmark it or send it to yourself. Anyone with it can edit the listing.</p>
      <div class="keybox"><input readonly value="${esc(link)}" id="keyLink"><button type="button" class="btn" id="copy">Copy</button></div>
      <p><a class="btn ghost" href="#/host/manage?key=${esc(key)}">Open my listing</a></p>
    </div></div>`;
    app.querySelector('#copy').addEventListener('click', async () => {
      const i = app.querySelector('#keyLink'); i.select();
      try { await navigator.clipboard.writeText(i.value); app.querySelector('#copy').textContent = 'Copied'; } catch { document.execCommand('copy'); }
    });
  }

  const REQ = { pending: ['New', 'pending'], accepted: ['Accepted', 'live'], declined: ['Declined', 'rejected'], cancelled: ['Cancelled by guest', 'rejected'] };

  function inboxHtml(list) {
    if (!list.length) return '<p class="sub">No booking requests yet.</p>';
    return `<ul class="inbox">${list.map((r) => `<li class="panel">
        <div class="review-head"><span class="status ${REQ[r.status][1]}">${REQ[r.status][0]}</span> <b>${esc(r.name)}</b> · ☎ <a href="tel:${esc(r.phone)}">${esc(r.phone)}</a></div>
        <p><b>${fmtDate(r.in)} – ${fmtDate(r.out)}</b> · ${r.guests} guest${r.guests > 1 ? 's' : ''} · sent ${new Date(r.createdAt).toLocaleDateString()}</p>
        ${r.message ? `<p class="sub">“${esc(r.message)}”</p>` : ''}
        ${r.status === 'pending' ? `<div class="actions"><button class="btn" data-req="${r.id}" data-s="accepted">Accept</button><button class="btn ghost" data-req="${r.id}" data-s="declined">Decline</button></div>` : ''}
      </li>`).join('')}</ul>`;
  }

  async function renderManage(m, q) {
    document.title = 'Manage your listing · Michu';
    const key = q.get('key');
    if (!key) {
      app.innerHTML = `<div class="host"><h1>Manage your listing</h1><form id="k" class="panel"><label>Paste your manage link or key<input name="k" required></label><button class="btn">Open</button></form></div>`;
      app.querySelector('#k').addEventListener('submit', (e) => {
        e.preventDefault();
        const v = new FormData(e.target).get('k').trim();
        location.hash = '#/host/manage?key=' + encodeURIComponent((v.match(/key=([0-9a-f]+)/) || [, v])[1]);
      });
      return;
    }
    const o = await opts;
    let r, inbox;
    try { [r, inbox] = await Promise.all([api('/api/host/manage?key=' + encodeURIComponent(key)), api('/api/host/requests?key=' + encodeURIComponent(key))]); }
    catch (e) { app.innerHTML = `<div class="host"><p class="empty">${esc(e.message)} <a href="#/host/manage">Try again</a></p></div>`; return; }
    const [label, cls] = STATUS[r.status];
    const f = { ...r.fields, city: r.fields.city || r.base?.city };
    const waiting = inbox.filter((x) => x.status === 'pending').length;
    const st = r.status === 'approved' ? await api('/api/host/stats?key=' + encodeURIComponent(key)).catch(() => null) : null;
    const statsHtml = st ? `<h2>This month</h2><div class="panel"><dl class="nums"><div><dt>${st.views30}</dt><dd>page views</dd></div><div><dt>${st.requests}</dt><dd>requests</dd></div><div><dt>${st.accepted}</dt><dd>accepted</dd></div><div><dt>${st.pending}</dt><dd>waiting</dd></div></dl>
      ${st.verified ? '<p><span class="vbadge inline">✔ Verified by Michu</span></p>' : '<p class="sub small">Not verified yet. Michu may call your listed phone number to confirm it is yours.</p>'}</div>
      <h2>Dates you are not available</h2><div class="panel" id="blockBox"><p class="sub small">Guests cannot request these dates, and your listing is hidden from searches for them.</p>
        <ul id="blockList" class="trips">${st.blocked.map((b, i) => `<li><span>${Michu.fmtDate(b.from)} – ${Michu.fmtDate(b.to)}</span> <button class="linkbtn" data-rm="${i}">Remove</button></li>`).join('') || '<li class="sub">None</li>'}</ul>
        <form id="blockForm" class="fields"><label>From<input type="date" name="from" required></label><label>Until (check-out day)<input type="date" name="to" required></label><button class="btn ghost">Block these dates</button></form></div>` : '';
    app.innerHTML = `<div class="host">
      <h1>${esc(r.fields.title || r.base?.title)}</h1>
      <p><span class="status ${cls}">${label}</span> ${r.status === 'approved' ? `<a href="#/rooms/${r.id}">View the public page ›</a>` : ''}</p>
      ${r.hasEdit ? '<div class="panel done"><b>Your changes are waiting for review.</b> Price, phone and facilities are already live. Name, town and photo changes go live once Michu approves them.</div>' : ''}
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
        await send('POST', `/api/host/requests/${b.dataset.req}?key=${encodeURIComponent(key)}`, { status: b.dataset.s });
        app.querySelector('#inbox').innerHTML = inboxHtml(await api('/api/host/requests?key=' + encodeURIComponent(key)));
      } catch (err) { alert(err.message); b.disabled = false; }
    });

    const saveBlocks = async (ranges) => { try { await send('PUT', '/api/host/blocked?key=' + encodeURIComponent(key), { ranges }); renderManage(m, q); } catch (e) { alert(e.message); } };
    app.querySelector('#blockForm')?.addEventListener('submit', (e) => { e.preventDefault(); const v = Object.fromEntries(new FormData(e.target)); if (v.to <= v.from) { alert('Check-out must be after the first date.'); return; } saveBlocks([...st.blocked, { from: v.from, to: v.to }]); });
    app.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', () => saveBlocks(st.blocked.filter((_, i) => i !== Number(b.dataset.rm)))));
    const formEl = app.querySelector('#hostForm');
    const getPhotos = photoPicker(formEl, o.maxPhotos, r.uploads.length);
    formEl.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = app.querySelector('#hostMsg'), btn = formEl.querySelector('.reserve');
      msg.className = 'msg'; msg.textContent = 'Saving…'; btn.disabled = true;
      try {
        await send('PUT', '/api/host/manage?key=' + encodeURIComponent(key), { fields: readFields(formEl), photos: getPhotos(), removePhotos: new FormData(formEl).getAll('remove') });
        await renderManage(m, q);
        const ok = app.querySelector('#hostMsg'); ok.className = 'msg ok'; ok.textContent = r.status === 'approved' ? 'Saved. Changes are live.' : 'Saved.';
      } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; btn.disabled = false; }
    });
  }

  Michu.routes.push({ re: /^\/host$/, render: renderHost });
  Michu.routes.push({ re: /^\/host\/manage$/, render: renderManage });
})();
