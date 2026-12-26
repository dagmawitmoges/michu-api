// Real map (Leaflet + OpenStreetMap tiles) on result pages. If it cannot load, the drawn map stays.
(() => {
  const { esc } = Michu;
  let loading;
  const load = () => loading || (loading = new Promise((res, rej) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css'; document.head.appendChild(css);
    const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s);
  }));
  let map;
  Michu.hooks.afterRender.push(async () => {
    const box = document.querySelector('.layout .map');
    const rs = Michu.lastResults || [];
    if (!box || !rs.length) return;
    try { await load(); } catch { return; }
    if (!window.L || !document.body.contains(box)) return;
    box.innerHTML = '<div id="lmap" style="height:100%;min-height:520px;border-radius:14px"></div>';
    if (map) { try { map.remove(); } catch {} }
    map = L.map('lmap', { scrollWheelZoom: false }).setView([rs[0].lat, rs[0].lng], 12);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap contributors' }).addTo(map);
    const pts = rs.map((l) => {
      const m = L.marker([l.lat, l.lng]).addTo(map);
      m.bindPopup(`<b><a href="#/rooms/${l.id}">${esc(l.title)}</a></b><br>${esc(l.type)}${l.estPriceEtb && !l.priceEtb ? ' · ~ETB ' + l.estPriceEtb.toLocaleString() : l.priceEtb ? ' · ETB ' + l.priceEtb.toLocaleString() : ''}`);
      return [l.lat, l.lng];
    });
    if (pts.length > 1) map.fitBounds(pts, { padding: [30, 30], maxZoom: 15 });
  });
})();
