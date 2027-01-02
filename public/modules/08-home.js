// Home page, redesigned. Each section has its own job and its own look, and no stay shows up twice:
//   1. hero: headline, the search, town shortcuts and a collage of town photos
//   2. spotlight: one big featured stay at a time, with arrows
//   3. explore by city: large photo tiles
//   4. kinds of stay: hotels, guest houses, lodges… with counts
//   5. popular right now: one scrolling row of other stays
//   6. a band for owners
// Empty date boxes show "Add date" instead of the browser's mm/dd/yyyy.
(() => {
  const { api, esc, birr, stars, app, cardHtml, photo } = Michu;
  const ORDER = ['Addis Ababa', 'Hawassa', 'Bahir Dar', 'Gondar', 'Adama', 'Lalibela', 'Dire Dawa', 'Mekelle', 'Arba Minch'];
  const TYPE_ICON = { Hotel: '🏨', 'Guest house': '🏡', Lodge: '🌿', Apartment: '🏢', Resort: '🌴', Motel: '🛏', Hostel: '🎒', Camp: '⛺' };

  // Same hotel listed twice (two branches sharing one photo, or the name with and without "Hotel"): keep the first.
  const nameKey = (l) => `${String(l.title).toLowerCase().replace(/\(.*?\)/g, '').replace(/\b(hotel|international|the|and|&)\b/g, '').replace(/[^a-z0-9\u1200-\u137f]+/g, '')}|${l.city}`;
  function unique(list, seen) {
    const out = [];
    for (const l of list) {
      const src = l.photos && l.photos[0] && l.photos[0].src;
      if (seen.has(l.id) || seen.has(nameKey(l)) || (src && seen.has(src))) continue;
      seen.add(l.id); seen.add(nameKey(l)); if (src) seen.add(src);
      out.push(l);
    }
    return out;
  }
  const priceLine = (l) => l.priceEtb ? `<b>${birr(l.priceEtb)}</b> <small>night</small>`
    : l.estPriceEtb ? `<b>~${birr(l.estPriceEtb)}</b> <small>night, estimate</small>` : '<small>Ask the property for a price</small>';

  function spotlightHtml(list) {
    return `<section class="spot" aria-roledescription="carousel" aria-label="Featured stays">
      ${list.map((l, i) => `<article class="spot-slide" data-i="${i}" ${i ? 'hidden' : ''}>
        <a class="spot-photo" href="#/rooms/${l.id}">${photo(l)}</a>
        <div class="spot-body">
          <span class="eyebrow">Featured stay · ${i + 1} of ${list.length}</span>
          <h2><a href="#/rooms/${l.id}">${esc(l.title)}</a></h2>
          <p class="spot-where">${l.stars ? `<span class="spot-stars">${stars(l.stars)}</span> ` : ''}${esc(l.type)} in ${esc(l.city)}${l.nameAm ? ` · <span lang="am">${esc(l.nameAm)}</span>` : ''}</p>
          ${l.amenities && l.amenities.length ? `<ul class="spot-amen">${l.amenities.slice(0, 4).map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
          <p class="spot-price">${priceLine(l)}</p>
          <div class="spot-actions"><a class="btn pop" href="#/rooms/${l.id}">See this stay</a>
            <span class="spot-nav"><button type="button" class="round" data-step="-1" aria-label="Previous featured stay">‹</button><button type="button" class="round" data-step="1" aria-label="Next featured stay">›</button></span></div>
        </div></article>`).join('')}
      <div class="spot-dots">${list.map((_, i) => `<button type="button" data-go="${i}" aria-label="Show featured stay ${i + 1}" ${i ? '' : 'aria-current="true"'}></button>`).join('')}</div>
    </section>`;
  }

  function citiesHtml(cities) {
    return `<section class="cities"><div class="sec-head"><h2>Explore by city</h2><a class="more" href="#/s">All stays ›</a></div>
      <div class="city-grid">${cities.map((c, i) => {
        const own = c.top.find((l) => l.photos && l.photos.length), fb = own ? own.photos[0].src : '';
        const img = c.photo ? `<img src="${esc(c.photo.src)}" data-fb="${esc(fb)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : (own ? photo(own) : (c.top[0] ? photo(c.top[0]) : ''));
        return `<a class="city${i === 0 ? ' big' : ''}" href="#/s?where=${encodeURIComponent(c.city)}">${img}
          <span class="city-label"><b>${esc(c.city)}</b>${c.am ? ` <span lang="am">${esc(c.am)}</span>` : ''}<small>${(c.count || 0).toLocaleString()} stays</small></span></a>`;
      }).join('')}</div>
      <p class="credit">Town photos from Wikimedia Commons: ${cities.filter((c) => c.photo).map((c) => `${esc(c.city)} by <a href="${esc(c.photo.page)}" target="_blank" rel="noopener">${esc(c.photo.author)}</a> (${esc(c.photo.license)})`).join(' · ')}.</p>
    </section>`;
  }

  function typesHtml(types) {
    return `<section class="kinds"><div class="sec-head"><h2>What kind of stay?</h2></div>
      <div class="kind-row">${types.slice(0, 6).map((t) => `<a class="kind" href="#/s?types=${encodeURIComponent(t.type)}"><span class="kind-icon" aria-hidden="true">${TYPE_ICON[t.type] || '🏠'}</span><b>${esc(t.type)}${t.count === 1 ? '' : 's'}</b><small>${t.count.toLocaleString()} places</small></a>`).join('')}</div></section>`;
  }

  async function renderHome() {
    document.title = 'Michu · Hotels, apartments and guest houses in Ethiopia';
    const home = await api('/api/home');
    const { stats } = home;
    // Only towns with a real photo (a town photo or a stay's photo), so no tile falls back to the drawing.
    const hasPhoto = (c) => c.photo || c.top.some((l) => l.photos && l.photos.length);
    const cities = ORDER.map((n) => home.cities.find((c) => c.city === n)).filter((c) => c && hasPhoto(c)).slice(0, 9);
    for (const c of home.cities) if (!cities.includes(c) && cities.length < 9 && hasPhoto(c)) cities.push(c);
    if (cities.length < 9) cities.length = Math.min(cities.length, 5); // 1 big tile + 4 or + 8 keeps the grid full
    const seen = new Set();
    const withPhoto = (l) => l.photos && l.photos.length;
    const spot = unique(home.withPhotos.filter(withPhoto), seen).slice(0, 5);
    const pool = unique([...home.withPhotos, ...home.cities.flatMap((c) => c.top)].filter(withPhoto), seen);
    // Take turns between towns (one from each, then the next round), so one town never fills the row.
    const byTown = new Map();
    for (const l of pool) { if (!byTown.has(l.city)) byTown.set(l.city, []); byTown.get(l.city).push(l); }
    const popular = [];
    for (let round = 0; popular.length < 10 && [...byTown.values()].some((q) => q.length > round); round++) {
      for (const q of byTown.values()) if (q[round] && popular.length < 10) popular.push(q[round]);
    }
    const collage = cities.filter((c) => c.photo).slice(0, 3).map((c) => ({ ...c, fb: (c.top.find((l) => l.photos && l.photos.length) || { photos: [{ src: '' }] }).photos[0].src }));

    app.innerHTML = `<div class="hero3">
        <div class="h3-copy">
          <span class="eyebrow">Hotels · Apartments · Guest houses</span>
          <h1>Find your place to stay in <span class="pop-word">Ethiopia</span></h1>
          <p class="sub">${stats.stays.toLocaleString()} stays in ${stats.towns} towns. Search by town, see photos and prices, and send your request straight to the owner.</p>
          <div id="heroSlot"></div>
          <div class="hero-chips3">${cities.slice(0, 6).map((c) => `<a href="#/s?where=${encodeURIComponent(c.city)}">${esc(c.city)}</a>`).join('')}</div>
        </div>
        <div class="h3-collage" aria-hidden="true">
          ${collage.map((c, i) => `<figure class="cl cl${i}"><img src="${esc(c.photo.src)}" data-fb="${esc(c.fb)}" alt="" referrerpolicy="no-referrer"><figcaption>${esc(c.city)}</figcaption></figure>`).join('')}
          <div class="float-card fc1"><b>${stats.stays.toLocaleString()}</b><span>places to stay</span></div>
          <div class="float-card fc2"><span class="tick">✓</span><span>Owners verified with a business licence</span></div>
        </div>
      </div>
      ${spot.length ? spotlightHtml(spot) : ''}
      ${cities.length ? citiesHtml(cities) : ''}
      ${stats.types && stats.types.length ? typesHtml(stats.types) : ''}
      ${popular.length ? `<section class="popular"><div class="sec-head"><h2>Popular right now</h2><a class="more" href="#/s?photos=1">See all ›</a></div>
        <div class="pop-row">${popular.map((l) => cardHtml(l)).join('')}</div></section>` : ''}
      <section class="owner-band"><div><h2>Own a hotel, guest house or apartment?</h2><p>List it on Michu for free, add your photos and prices, and get booking requests from guests.</p></div>
        <a class="btn pop" href="#/host">List your property</a></section>`;

    // spotlight: arrows, dots, and a gentle auto-advance that stops once someone touches it
    const slides = [...app.querySelectorAll('.spot-slide')], dots = [...app.querySelectorAll('.spot-dots button')];
    let at = 0, timer = null;
    const show = (i) => {
      at = (i + slides.length) % slides.length;
      slides.forEach((s, k) => { s.hidden = k !== at; });
      dots.forEach((d, k) => (k === at ? d.setAttribute('aria-current', 'true') : d.removeAttribute('aria-current')));
    };
    const stop = () => { clearInterval(timer); timer = null; };
    app.querySelector('.spot')?.addEventListener('click', (e) => {
      const s = e.target.closest('[data-step]'), d = e.target.closest('[data-go]');
      if (s) { stop(); show(at + Number(s.dataset.step)); }
      if (d) { stop(); show(Number(d.dataset.go)); }
    });
    if (slides.length > 1 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      timer = setInterval(() => { if (!document.hidden && location.hash.replace(/^#\/?/, '') === '') show(at + 1); else if (location.hash.replace(/^#\/?/, '') !== '') stop(); }, 6000);
    }
    // a town photo that fails to load is hidden instead of showing a broken image
    // a town photo that fails to load falls back to a stay's photo from that town, else it is hidden
    app.querySelectorAll('.h3-collage img, .city > img').forEach((img) => img.addEventListener('error', function onErr() {
      if (img.dataset.fb) { const f = img.dataset.fb; img.dataset.fb = ''; img.src = f; return; }
      img.removeEventListener('error', onErr); (img.closest('.cl') || img).style.visibility = 'hidden';
    }));
  }

  Michu.routes.unshift({ re: /^\/?$/, render: renderHome });

  // "Add date" instead of mm/dd/yyyy: an empty date box is a text box until it gets focus.
  function prettyDates(root = document) {
    root.querySelectorAll('input[name=in], input[name=out]').forEach((inp) => {
      if (inp.value && inp.type !== 'date') inp.type = 'date';
      if (inp.dataset.pretty) return;
      inp.dataset.pretty = '1';
      let swapping = false;
      const asText = () => { if (!inp.value && !swapping) { inp.type = 'text'; inp.placeholder = 'Add date'; } };
      // Switch to a date box before it takes focus (on press). Switching while it already has focus leaves
      // Chrome's date box deaf to typing, so a typed date was lost and the booking form said it was missing.
      const toDate = () => { if (inp.type !== 'date') inp.type = 'date'; };
      inp.addEventListener('pointerdown', toDate);
      inp.addEventListener('click', () => { if (!inp.value) try { inp.showPicker(); } catch (e) { /* not allowed here */ } });
      inp.addEventListener('focus', () => {
        if (inp.type === 'date') return;
        // Reached with the keyboard (Tab): switch, then focus it again so typing works.
        swapping = true; toDate();
        setTimeout(() => { inp.blur(); inp.focus(); swapping = false; }, 0);
      });
      inp.addEventListener('blur', asText);
      asText();
    });
  }
  prettyDates();
  Michu.hooks.afterRender.push(() => prettyDates());
})();
