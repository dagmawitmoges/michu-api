// Michu front end core: router, home, search and listing pages.
// Feature modules in /modules/*.js add pages and pieces through Michu.routes and Michu.hooks.
// Listing data © OpenStreetMap contributors (ODbL).
const app = document.getElementById('app');
// No inline handlers anywhere (the page's Content-Security-Policy forbids them).
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG' && e.target.closest('.h2-photo')) e.target.closest('.h2-photo').remove(); }, true);
document.addEventListener('click', (e) => { if (e.target.closest('[data-reload]')) location.reload(); });
// Header menu: one button holds the account, trips, saved, help and language links.
document.addEventListener('click', (e) => {
  const m = document.getElementById('menu'), b = document.getElementById('menuBtn');
  if (!m) return;
  const open = !!e.target.closest('#menuBtn') && m.hidden;
  m.hidden = !open; b.setAttribute('aria-expanded', String(open));
});
addEventListener('hashchange', () => { const m = document.getElementById('menu'); if (m) m.hidden = true; });
addEventListener('keydown', (e) => { if (e.key === 'Escape') { const m = document.getElementById('menu'); if (m) m.hidden = true; } });
const form = document.getElementById('search');

const Michu = window.Michu = {
  app, meta: {},
  routes: [], // { re: /^\/path$/, render: async (match, q) => {} }
  hooks: {
    nav: [],         // () => html           links inside the header menu
    navMain: [],     // () => html           the one button next to the menu
    cardPhoto: [],   // (l) => html          overlay inside a card photo
    cardBody: [],    // (l) => html          extra line under a card
    roomSections: [],// (l, q) => html       sections on the listing page
    roomAside: [],   // (l, q) => html       boxes in the listing side panel
    homeSide: [],    // (stats) => html      panels at the top of the home sidebar
    afterRender: [], // (route) => void      bind events after any page renders
  },
  api: (p) => fetch(p).then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error || r.statusText); return j; }),
  send: async (method, url, body) => {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', 'X-Michu': '1' }, body: JSON.stringify(body ?? {}) });
    const j = await r.json().catch(() => ({ error: 'Unexpected server reply' }));
    if (!r.ok) throw new Error(j.error || r.statusText);
    return j;
  },
  esc: (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  fmtDate: (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }),
  birr: (n) => 'ETB ' + Number(n).toLocaleString('en-US'),
  stars: (n) => (n ? '★'.repeat(Math.min(5, n)) : ''),
  run: (name, ...args) => Michu.hooks[name].map((h) => h(...args) || '').join(''),
};
const { api, esc, birr, stars, run } = Michu;

// Real photo when there is one, otherwise a drawn placeholder in the Michu teal, yellow and cream family.
const THEME_PLACEHOLDERS = {
  stay: [['#d7ece8', '#0f766e'], ['#e8f4f1', '#2c8f85'], ['#fde3d3', '#f2682b'], ['#cfe6e1', '#0b5b54'], ['#f5ece0', '#0f766e']],
  coffee: [['#f3d9b1', '#c2410c'], ['#fde8c8', '#a3480f'], ['#efd9c3', '#7c2d12'], ['#f7e3c5', '#e8912d'], ['#ead7c2', '#8a5a3c']],
  orange: [['#ffe6d0', '#ff7a00'], ['#fff1c9', '#e8a200'], ['#ffe0cc', '#d95300'], ['#fff3dd', '#f28c28'], ['#fde8d8', '#b84a00']],
  teal: [['#d6efee', '#07918f'], ['#fff1cf', '#d98e00'], ['#dff3ef', '#05706e'], ['#ffeccc', '#067a78'], ['#e3f1f5', '#0b6f87']],
  green: [['#dcefe3', '#1f7a4d'], ['#fff0c2', '#c99400'], ['#e6f1d8', '#4f7d1f'], ['#ffeccc', '#17663f'], ['#e2efe9', '#0f5c47']],
  clay: [['#fbe3d6', '#c8643b'], ['#fff0cc', '#c98f1d'], ['#f6e1d3', '#9c4a26'], ['#ffeccc', '#b4532a'], ['#f3e6dc', '#8a5a3c']],
  indigo: [['#dde5f6', '#2f4f9c'], ['#ffe9c7', '#e08600'], ['#e1e6f2', '#24407a'], ['#fff0d6', '#3b5bb5'], ['#e3ecf5', '#1f5f8b']],
};
// Pick a theme with ?theme=teal|green|clay|indigo or the links in the footer; the choice is remembered in this browser. Default: stay.
const THEME = (() => {
  let t = new URLSearchParams(location.search).get('theme');
  try { if (t && THEME_PLACEHOLDERS[t]) localStorage.setItem('michuTheme', t); else t = localStorage.getItem('michuTheme'); } catch (e) { /* storage blocked */ }
  if (!THEME_PLACEHOLDERS[t]) t = 'stay';
  document.documentElement.dataset.theme = t;
  return t;
})();
const PLACEHOLDER_COLOURS = THEME_PLACEHOLDERS[THEME];
document.addEventListener('DOMContentLoaded', () => {
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || meta.content;
  const foot = document.querySelector('footer.foot');
  if (foot && new URLSearchParams(location.search).has('themes')) foot.insertAdjacentHTML('beforeend', ' · Colours: ' + Object.keys(THEME_PLACEHOLDERS).map((k) => k === THEME ? `<b>${k}</b>` : `<a href="?theme=${k}">${k}</a>`).join(' · '));
});
function placeholder(l, variant) {
  const seed = [...l.id].reduce((a, c) => a + c.charCodeAt(0), 0) + variant * 7;
  const [bg, fg] = PLACEHOLDER_COLOURS[seed % PLACEHOLDER_COLOURS.length];
  const hill = 120 + (seed % 5) * 12;
  const x = 60 + (seed % 9) * 22;
  const tall = l.type === 'Hotel' || l.type === 'Apartment';
  return `<svg viewBox="0 0 400 380" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Placeholder image">
    <rect width="400" height="380" fill="${bg}"/>
    <circle cx="${320 - (seed % 4) * 30}" cy="${70 + variant * 10}" r="28" fill="#fff" opacity=".7"/>
    <path d="M0 ${hill + 140} Q 120 ${hill + 70} 220 ${hill + 120} T 400 ${hill + 100} V380 H0Z" fill="${fg}" opacity=".35"/>
    <path d="M0 ${hill + 190} Q 160 ${hill + 140} 400 ${hill + 180} V380 H0Z" fill="${fg}" opacity=".55"/>
    ${tall
      ? `<rect x="${x}" y="${hill + 20}" width="110" height="190" fill="#fff" opacity=".92"/>${[0, 1, 2, 3, 4].map((r) => [0, 1, 2].map((c) => `<rect x="${x + 14 + c * 32}" y="${hill + 36 + r * 32}" width="18" height="18" fill="${fg}" opacity=".55"/>`).join('')).join('')}`
      : `<rect x="${x}" y="${hill + 100}" width="130" height="110" fill="#fff" opacity=".9"/><path d="M${x - 10} ${hill + 102} h150 l-20 -35 h-110z" fill="${fg}"/><rect x="${x + 20}" y="${hill + 130}" width="22" height="22" fill="${fg}" opacity=".6"/><rect x="${x + 60}" y="${hill + 150}" width="22" height="60" fill="${fg}"/>`}
  </svg>`;
}
Michu.photo = function photo(l, variant = 0) {
  const real = l.photos && l.photos[variant];
  // data-ph holds the drawn placeholder, swapped in if the real photo fails to load (slow or blocked network).
  if (real) return `<img src="${esc(real.src)}" alt="Photo of ${esc(l.title)}" loading="lazy" referrerpolicy="no-referrer" data-ph="${esc(placeholder(l, variant))}">`;
  return placeholder(l, variant);
};
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName !== 'IMG' || !img.dataset.ph) return;
  const t = document.createElement('template');
  t.innerHTML = img.dataset.ph;
  img.replaceWith(t.content);
}, true);
const photo = Michu.photo;
const credit = (p) => (p.page ? `<a href="${esc(p.page)}" target="_blank" rel="noopener">${esc(p.author)}</a>, ${esc(p.license)}` : esc(p.license));

function readState() {
  const [route, qs] = location.hash.slice(1).split('?');
  return { route: route || '/', q: new URLSearchParams(qs || '') };
}
Michu.go = function go(route, params) {
  const qs = new URLSearchParams([...params].filter(([, v]) => v !== '' && v != null)).toString();
  location.hash = route + (qs ? '?' + qs : '');
};
// The search box is on screen before the app has loaded. On the first page shown, keep what the guest already typed.
let firstSync = true;
function syncForm(q) {
  for (const k of ['where', 'in', 'out', 'guests']) {
    const el = form.elements[k], v = q.get(k);
    if (firstSync && !v && el.value !== el.defaultValue) continue;
    el.value = v || (k === 'guests' ? 1 : '');
  }
  firstSync = false;
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = new FormData(form);
  const cur = readState().q;
  const p = new URLSearchParams();
  for (const k of ['where', 'in', 'out', 'guests']) p.set(k, f.get(k));
  if (p.get('guests') === '1') p.delete('guests');
  for (const k of ['types', 'amenities', 'sort', 'contact', 'photos', 'priced', 'minPrice', 'maxPrice', 'lat', 'lng']) if (cur.get(k)) p.set(k, cur.get(k));
  Michu.go('/s', p);
});
// Suggestions: a dropdown we draw ourselves, so the town name and the number of stays always show together.
const sugBox = document.getElementById('suggest'), whereInput = form.elements.where;
let sugList = [], sugAt = -1, sugSeq = 0;
const sugClose = () => { sugBox.hidden = true; whereInput.setAttribute('aria-expanded', 'false'); sugAt = -1; };
function sugDraw() {
  if (!sugList.length) return sugClose();
  sugBox.innerHTML = sugList.map((s, i) => `<li role="option" data-i="${i}" class="${i === sugAt ? 'on' : ''}"><b>${esc(s.label)}</b><small>${s.kind === 'town' ? 'Town · ' : ''}${esc(s.hint)}</small></li>`).join('');
  sugBox.hidden = false; whereInput.setAttribute('aria-expanded', 'true');
}
function sugPick(i) {
  const s = sugList[i]; if (!s) return;
  sugClose();
  if (s.kind === 'stay') { whereInput.value = s.label; Michu.go('/rooms/' + s.id, new URLSearchParams()); return; }
  whereInput.value = s.label; form.requestSubmit();
}
async function sugLoad() {
  const seq = ++sugSeq;
  try { const list = await api('/api/suggest?q=' + encodeURIComponent(whereInput.value)); if (seq === sugSeq && document.activeElement === whereInput) { sugList = list; sugAt = -1; sugDraw(); } } catch (e) { /* no suggestions */ }
}
whereInput.addEventListener('input', sugLoad);
whereInput.addEventListener('focus', sugLoad);
whereInput.addEventListener('blur', () => setTimeout(sugClose, 150));
whereInput.addEventListener('keydown', (e) => {
  if (sugBox.hidden || !sugList.length) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); sugAt = (sugAt + 1) % sugList.length; sugDraw(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); sugAt = (sugAt - 1 + sugList.length) % sugList.length; sugDraw(); }
  else if (e.key === 'Enter' && sugAt >= 0) { e.preventDefault(); sugPick(sugAt); }
  else if (e.key === 'Escape') sugClose();
});
sugBox.addEventListener('mousedown', (e) => { const li = e.target.closest('li'); if (li) { e.preventDefault(); sugPick(Number(li.dataset.i)); } });
form.elements.in.min = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
form.elements.in.addEventListener('change', () => {
  const i = form.elements.in.value, o = form.elements.out;
  o.min = i; if (o.value && o.value <= i) o.value = '';
});

const keep = (q) => new URLSearchParams([...q].filter(([k]) => ['in', 'out', 'guests'].includes(k)));

Michu.cardHtml = function cardHtml(l, q = new URLSearchParams()) {
  return `<a class="card" href="#/rooms/${l.id}?${keep(q)}" data-id="${l.id}">
    <div class="photo">${photo(l)}${l.stars && !l.owner ? `<span class="badge">${stars(l.stars)}</span>` : ''}${l.photoCount > 1 ? `<span class="count">${l.photoCount} photos</span>` : ''}${run('cardPhoto', l)}</div>
    <div class="row"><b>${esc(l.title)}</b></div>
    <div class="meta">${esc(l.type)} in ${esc(l.city)}</div>
    ${l.nameAm ? `<div class="meta am">${esc(l.nameAm)}</div>` : ''}
    ${run('cardBody', l)}
    ${l.priceEtb ? `<div class="price"><b>${birr(l.priceEtb)}</b> night</div>` : `${l.estPriceEtb ? `<div class="price est">~${birr(l.estPriceEtb)} <small>night, estimate</small></div>` : ''}<div class="meta">${l.hasContact ? (l.phone ? '☎ Phone listed' : l.website ? '🌐 Website listed' : '✉ Email listed') : 'No contact details yet'}</div>`}
  </a>`;
};
const cardHtml = Michu.cardHtml;

const HERO = 'full';

async function renderHome() {
  document.title = 'Michu · Hotels, apartments and guest houses in Ethiopia';
  const home = await api('/api/home');
  const { stats, withPhotos } = home;
  const ORDER = ['Addis Ababa', 'Hawassa', 'Adama', 'Bahir Dar', 'Gondar', 'Lalibela', 'Dire Dawa', 'Mekelle'];
  const cities = ORDER.map((n) => home.cities.find((c) => c.city === n)).filter(Boolean);
  app.innerHTML = `<div class="hero2"><div class="h2-copy"><h1>Find a place to stay in Ethiopia</h1>
      <p class="sub">${stats.stays.toLocaleString()} hotels, apartments and guest houses across ${stats.towns} towns, from Addis Ababa to Lalibela.</p>
      <div id="heroSlot"></div>
      <div class="hero-chips2">${cities.slice(0, 6).map((c) => `<a href="#/s?where=${encodeURIComponent(c.city)}">${esc(c.city)}</a>`).join('')}</div>
      <ul class="hero-points"><li>${stats.stays.toLocaleString()} places</li><li>${stats.towns} towns</li><li>Owners verified with a business licence</li></ul></div></div>
    ${withPhotos.length > 4 ? `<section class="featured"><h2><a href="#/s?photos=1" class="more">Featured stays ›</a></h2><div class="grid six">${withPhotos.slice(0, 6).map((l) => cardHtml(l, new URLSearchParams())).join('')}</div></section>` : ''}
    ${cities.map((c) => `<h2><a href="#/s?where=${encodeURIComponent(c.city)}" class="more">Stays in ${esc(c.city)} ›</a></h2><div class="grid six">${c.top.map((l) => cardHtml(l)).join('')}</div>`).join('')}`;
}

function mapHtml(results) {
  if (!results.length) return '';
  const lats = results.map((l) => l.lat), lngs = results.map((l) => l.lng);
  const [minLa, maxLa, minLo, maxLo] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const W = 420, H = 700, pad = 40;
  const sx = (v) => pad + ((v - minLo) / (maxLo - minLo || 1)) * (W - 2 * pad);
  const sy = (v) => pad + ((maxLa - v) / (maxLa - minLa || 1)) * (H - 2 * pad);
  const grid = Array.from({ length: 8 }, (_, i) => `<path d="M0 ${i * 100} H${W}M${i * 60} 0 V${H}" stroke="#e2e2e2" />`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" aria-label="Map of results on this page">${grid}
    ${results.map((l, i) => `<g class="pin" data-id="${l.id}" transform="translate(${sx(l.lng).toFixed(1)},${sy(l.lat).toFixed(1)})"><rect x="-13" y="-13" width="26" height="26" rx="13"/><text text-anchor="middle" y="4">${i + 1}</text></g>`).join('')}</svg>`;
}

// A grid of results with paging and a pin map. Also used by modules (e.g. saved stays).
Michu.resultsHtml = function resultsHtml(data, q, base = '#/s') {
  Michu.lastResults = data.results;
  const pageLink = (n) => { const p = new URLSearchParams(q); p.set('page', n); return `${base}?${p}`; };
  return `<div class="layout"><div>
      <div class="grid">${data.results.map((l) => cardHtml(l, q)).join('')}</div>
      ${data.pages > 1 ? `<nav class="pager" aria-label="Pages">
        ${data.page > 1 ? `<a href="${pageLink(data.page - 1)}">‹ Previous</a>` : '<span></span>'}
        <span>Page ${data.page} of ${data.pages}</span>
        ${data.page < data.pages ? `<a href="${pageLink(data.page + 1)}">Next ›</a>` : '<span></span>'}</nav>` : ''}
    </div><div class="map">${mapHtml(data.results)}</div></div>`;
};

async function renderSearch(q) {
  const types = (q.get('types') || '').split(',').filter(Boolean);
  const amen = (q.get('amenities') || '').split(',').filter(Boolean);
  let data;
  try { data = await api('/api/search?' + q); }
  catch (e) { app.innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; }
  const where = q.get('where');
  document.title = `${where || 'All stays'} · Michu`;
  const town = where ? await api('/api/town?name=' + encodeURIComponent(where)).catch(() => null) : null;
  const banner = town && town.photo ? `<figure class="townbanner" style="background-image:url('${esc(town.photo.src)}')"><figcaption><b>${esc(town.town)}${town.am ? ' · ' + esc(town.am) : ''}</b><span>${town.stays} stays${town.owners ? ` · ${town.owners} managed by their owners` : ''}</span></figcaption><small>Photo: <a href="${esc(town.photo.page)}" target="_blank" rel="noopener">${esc(town.photo.author)}</a>, ${esc(town.photo.license)}, via Wikimedia Commons</small></figure>` : '';
  const update = (k, v) => { const p = new URLSearchParams(q); p.delete('page'); v ? p.set(k, v) : p.delete(k); Michu.go('/s', p); };
  const flag = (id, label) => `<button class="chip" data-flag="${id}" aria-pressed="${q.get(id) === '1'}">${label}</button>`;
  app.innerHTML = `${banner}
    <div class="chips" role="group" aria-label="Filters">
      ${Michu.meta.types.map((t) => `<button class="chip" data-type="${esc(t)}" aria-pressed="${types.includes(t)}">${esc(t)}</button>`).join('')}
      <span class="sep"></span>
      ${Michu.meta.amenities.map((a) => `<button class="chip" data-amen="${esc(a)}" aria-pressed="${amen.includes(a)}">${esc(a)}</button>`).join('')}
      ${flag('contact', 'Has contact details')}${flag('photos', 'Has photos')}${flag('priced', 'Has price')}
      <select id="price" aria-label="Price per night"><option value="">Any price</option><option value="0-1000">Under ETB 1,000</option><option value="1000-2000">ETB 1,000 – 2,000</option><option value="2000-4000">ETB 2,000 – 4,000</option><option value="4000-0">ETB 4,000+</option></select>
      <button class="chip" id="nearMe" aria-pressed="${q.get('sort') === 'near'}">📍 Near me</button>
      <select id="sort" aria-label="Sort"><option value="">Most complete info</option><option value="near">Nearest</option><option value="rating">Guest rating</option><option value="stars">Star rating</option><option value="price">Lowest price</option><option value="name">Name A–Z</option></select>
    </div>
    <h1>${data.count.toLocaleString()} stay${data.count === 1 ? '' : 's'}${where ? ' matching “' + esc(where) + '”' : ' in Ethiopia'}</h1>
    <p class="sub">${q.get('in') ? `For ${Michu.fmtDate(q.get('in'))} – ${Michu.fmtDate(q.get('out'))}. ` : ''}Prices come from owners who manage their listing; for others, send a request or contact them directly.</p>
    ${data.count ? Michu.resultsHtml(data, q) : '<p class="empty">No stays match. Try another town or remove a filter.</p>'}`;
  app.querySelector('#sort').value = q.get('sort') || '';
  app.querySelector('#price').value = q.get('minPrice') || q.get('maxPrice') ? `${q.get('minPrice') || 0}-${q.get('maxPrice') || 0}` : '';
  app.querySelector('#price').addEventListener('change', (e) => { const [lo, hi] = e.target.value.split('-'); const p = new URLSearchParams(q); p.delete('page'); lo && lo !== '0' ? p.set('minPrice', lo) : p.delete('minPrice'); hi && hi !== '0' ? p.set('maxPrice', hi) : p.delete('maxPrice'); Michu.go('/s', p); });
  const nearGo = () => new Promise((res, rej) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(res, rej, { timeout: 10000 }) : rej(new Error('no geolocation')));
  app.querySelector('#nearMe').addEventListener('click', async (e) => {
    e.target.textContent = 'Finding you…';
    try { const pos = await nearGo(); const p = new URLSearchParams(q); p.delete('page'); p.set('sort', 'near'); p.set('lat', pos.coords.latitude.toFixed(4)); p.set('lng', pos.coords.longitude.toFixed(4)); Michu.go('/s', p); }
    catch { e.target.textContent = '📍 Near me'; alert('Could not get your location. Allow location access in the browser and try again.'); }
  });
  const toggle = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]).join(',');
  app.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => update('types', toggle(types, b.dataset.type))));
  app.querySelectorAll('[data-amen]').forEach((b) => b.addEventListener('click', () => update('amenities', toggle(amen, b.dataset.amen))));
  app.querySelectorAll('[data-flag]').forEach((b) => b.addEventListener('click', () => update(b.dataset.flag, q.get(b.dataset.flag) === '1' ? '' : '1')));
  app.querySelector('#sort').addEventListener('change', (e) => { if (e.target.value === 'near' && !q.get('lat')) app.querySelector('#nearMe').click(); else update('sort', e.target.value); });
}

// Hover link between cards and map pins, on any page that has both.
app.addEventListener('mouseover', (e) => {
  const el = e.target.closest('.card, .pin');
  app.querySelectorAll('.hot, .pin.on').forEach((x) => x.classList.remove('hot', 'on'));
  if (el) app.querySelectorAll(`[data-id="${el.dataset.id}"]`).forEach((x) => x.classList.add(x.matches('.pin') ? 'on' : 'hot'));
});
app.addEventListener('click', (e) => {
  const pin = e.target.closest('.pin');
  if (pin) app.querySelector(`.card[data-id="${pin.dataset.id}"]`)?.click();
});

async function renderRoom(id, q) {
  let l;
  try { l = await api(`/api/listings/${id}`); }
  catch (e) { app.innerHTML = `<p class="empty">${esc(e.message)}</p>`; return; }
  document.title = `${l.title} · Michu`;
  const contact = [
    ...(l.phone ? (() => {
      const first = l.phone.split(/[;,/]/)[0].replace(/\(0\)/g, '').replace(/[^\d+]/g, '');
      const intl = first.startsWith('+') ? first.slice(1) : first.startsWith('251') ? first : first.replace(/^0/, '251');
      const wa = /^251[79]\d{8}$/.test(intl);
      return [`<a class="callbtn" href="tel:+${esc(intl)}">📞 Call ${esc(l.phone.split(/[;,]/)[0].trim())}</a>`, wa && `<a class="wabtn" href="https://wa.me/${intl}" target="_blank" rel="noopener">💬 WhatsApp</a>`];
    })() : []),
    l.website && `<a href="${esc(l.website)}" target="_blank" rel="noopener nofollow">🌐 Website</a>`,
    l.email && `<a href="mailto:${esc(l.email)}">✉ ${esc(l.email)}</a>`,
  ].filter(Boolean);
  const facts = [l.stars && `${l.stars}-star`, l.rooms && `${l.rooms} rooms`, l.maxGuests && `up to ${l.maxGuests} guests`, l.operator && `Run by ${esc(l.operator)}`].filter(Boolean);
  const mapUrl = `https://www.openstreetmap.org/?mlat=${l.lat}&mlon=${l.lng}#map=17/${l.lat}/${l.lng}`;
  const dirUrl = `https://www.openstreetmap.org/directions?to=${l.lat}%2C${l.lng}`;
  const area = !l.photos.length ? await api('/api/town?name=' + encodeURIComponent(l.city)).then((t) => t.photo).catch(() => null) : null;
  app.innerHTML = `<article class="room" data-id="${l.id}">
    <h1>${esc(l.title)}${l.verified ? ' <span class="vbadge inline">✔ Verified</span>' : ''}</h1>
    <p class="sub">${l.nameAm ? `<span class="am">${esc(l.nameAm)}</span> · ` : ''}${esc(l.type)} · ${esc(l.area)}, ${esc(l.city)}, Ethiopia ${l.stars ? ' · ' + stars(l.stars) : ''}</p>
    ${area ? `<figure class="areaphoto" style="background-image:url('${esc(area.src)}')"><figcaption>Area photo of ${esc(l.city)}, not this property</figcaption></figure>` : `<div class="gallery n${Math.max(1, Math.min(5, l.photos.length))}${l.photos.length ? '' : ' none'}">${(l.photos.length ? l.photos.slice(0, 5) : [null]).map((_, v) => `<div>${photo(l, v)}</div>`).join('')}</div>`}
    ${l.photos.length ? `<p class="sub small">Photos: ${l.photos.map(credit).join(' · ')}.</p>` : area ? `<p class="sub small">This property has no photos yet. Area photo: <a href="${esc(area.page)}" target="_blank" rel="noopener">${esc(area.author)}</a>, ${esc(area.license)}, via Wikimedia Commons. Are you the owner? <a href="#/host">Add your photos</a>.</p>` : '<p class="sub small">No photos yet. The picture above is a placeholder.</p>'}
    <div class="room-body">
      <div>
        <section><h2 style="margin:0">${esc(l.type)} in ${esc(l.city)}</h2>
          ${facts.length ? `<p class="sub" style="margin:6px 0 0">${facts.join(' · ')}</p>` : ''}</section>
        ${l.description ? `<section><p>${esc(l.description)}</p></section>` : ''}
        ${l.amenities.length ? `<section><h2 style="margin-top:0">Facilities</h2><ul class="amen">${l.amenities.map((a) => `<li>✓ ${esc(a)}</li>`).join('')}</ul></section>` : ''}
        <section><h2 style="margin-top:0">Location</h2>
          <p>${l.address ? esc(l.address) + '<br>' : ''}<a href="${mapUrl}" target="_blank" rel="noopener">Open on the map ↗</a> · <a href="${dirUrl}" target="_blank" rel="noopener">Directions ↗</a> · <button type="button" class="linkbtn" id="shareBtn">Share</button></p></section>
        ${run('roomSections', l, q)}
        ${l.nearby.length ? `<section><h2 style="margin-top:0">More stays in ${esc(l.city)}</h2><div class="grid">${l.nearby.map((n) => cardHtml(n, q)).join('')}</div></section>` : ''}
        ${l.osm ? `<p class="sub small">Listing data from <a href="${esc(l.osm)}" target="_blank" rel="noopener">OpenStreetMap</a> (ODbL)${l.owner ? ', updated by the owner' : ''}.</p>` : '<p class="sub small">Listed by the owner on Michu.</p>'}
      </div>
      <aside class="aside">
        <div class="book">
          ${l.priceEtb ? `<div style="margin-bottom:10px"><b style="font-size:22px">${birr(l.priceEtb)}</b> night</div>` : l.estPriceEtb ? `<div style="margin-bottom:10px"><b style="font-size:22px">~${birr(l.estPriceEtb)}</b> night<br><small class="sub">An estimate from the type and area. The property has not confirmed a price.</small></div>` : ''}
          <h2 style="margin:0 0 10px;font-size:19px">Contact the property</h2>
          ${contact.length ? `<div class="contact">${contact.join('')}</div>` : '<p class="sub">No phone, website or email is listed yet.</p>'}
        </div>
        ${run('roomAside', l, q)}
      </aside>
    </div></article>`;
  app.querySelector('#shareBtn')?.addEventListener('click', async (e) => {
    const data = { title: l.title + ' · Michu', url: location.href };
    try { if (navigator.share) await navigator.share(data); else { await navigator.clipboard.writeText(location.href); e.target.textContent = 'Link copied'; } } catch {}
  });
}

function placeSearch() {
  const slot = document.getElementById('heroSlot'), top = document.querySelector('.top');
  const home = document.body.classList.contains('hp') && slot;
  const up = !home || scrollY > 330;
  document.body.classList.toggle('scrolled', !!home && up);
  const want = up ? top : slot;
  if (form.parentElement !== want) up ? top.insertBefore(form, document.getElementById('nav')) : slot.appendChild(form);
}
const homeBar = placeSearch;
addEventListener('scroll', homeBar, { passive: true });
async function route() {
  const { route: r, q } = readState();
  syncForm(q);
  document.body.classList.toggle('hp', r === '/' || r === '');
  for (const m of Michu.routes) {
    const match = r.match(m.re);
    if (match) { await m.render(match, q); return done(r); }
  }
  const room = r.match(/^\/rooms\/([nwrh][0-9a-z]+)$/);
  if (room) await renderRoom(room[1], q);
  else if (r === '/s') await renderSearch(q);
  else if (r === '/' || r === '') await renderHome();
  else { document.title = 'Page not found · Michu'; app.innerHTML = '<p class="empty">Page not found. <a href="#/">Go to the home page</a> or <a href="#/s">browse all stays</a>.</p>'; }
  done(r);
}
function done(r) {
  Michu.hooks.afterRender.forEach((h) => h(r));
  window.scrollTo(0, 0);
  placeSearch();
}
Michu.route = route;

// Load feature modules (with their CSS) in order, then start.
(async () => {
  const mods = await api('/api/modules').catch(() => []);
  for (const m of mods) {
    if (m.css) document.head.insertAdjacentHTML('beforeend', `<link rel="stylesheet" href="${m.css}">`);
    await new Promise((resolve) => { const s = document.createElement('script'); s.src = m.js; s.onload = s.onerror = resolve; document.body.appendChild(s); });
  }
  const wake = setTimeout(() => { app.innerHTML = '<p class="empty">Waking the server up… the free hosting sleeps when idle, this takes up to a minute.</p>'; }, 4000);
  try { Michu.meta = await api('/api/meta'); clearTimeout(wake); }
  catch (e) { clearTimeout(wake); app.innerHTML = '<p class="empty">Michu could not reach the server. Check your connection. <button class="linkbtn" data-reload>Try again</button></p>'; return; }
  {
    // Important links stay in the header (marked data-pin); the rest go behind the ⋯ button.
    const t = document.createElement('template'); t.innerHTML = run('nav');
    const pinned = [], more = [];
    for (const el of t.content.children) (el.hasAttribute('data-pin') || el.id === 'acct' ? pinned : more).push(el.outerHTML);
    document.getElementById('nav').innerHTML = `<div class="links">${pinned.join('')}</div>${run('navMain')}<button type="button" class="menubtn" id="menuBtn" aria-haspopup="true" aria-expanded="false" aria-label="More">⋯</button><div class="menu" id="menu" hidden><div class="menu-main">${run('navMain')}</div>${more.join('')}</div>`;
  }
  window.addEventListener('hashchange', route);
  route();
})();
