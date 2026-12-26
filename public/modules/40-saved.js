// Saved stays: a heart on every card, kept in this browser, and a "Saved" page.
(() => {
  const { api, app } = Michu;
  const KEY = 'michu.saved';
  const saved = () => { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return new Set(Array.isArray(v) ? v : []); } catch (e) { return new Set(); } };
  const store = (set) => localStorage.setItem(KEY, JSON.stringify([...set]));
  const count = () => saved().size;
  const navCount = () => { const el = document.getElementById('savedCount'); if (el) el.textContent = count() ? ` (${count()})` : ''; };

  Michu.hooks.nav.push(() => `<a href="#/saved" class="navlink" data-pin title="Saved stays">♥ Saved<span id="savedCount">${count() ? ` (${count()})` : ''}</span></a>`);
  Michu.hooks.cardPhoto.push((l) => {
    const on = saved().has(l.id);
    return `<button class="heart" type="button" data-save="${l.id}" aria-pressed="${on}" aria-label="${on ? 'Remove from saved' : 'Save'}">♥</button>`;
  });
  Michu.hooks.roomAside.push((l) => {
    const on = saved().has(l.id);
    return `<button class="btn ghost save-room" type="button" data-save="${l.id}" aria-pressed="${on}">${on ? '♥ Saved' : '♡ Save this place'}</button>`;
  });

  // One click handler for every heart, wherever it is drawn.
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-save]');
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const set = saved(), id = b.dataset.save;
    set.has(id) ? set.delete(id) : set.add(id);
    store(set);
    const on = set.has(id);
    document.querySelectorAll(`[data-save="${id}"]`).forEach((x) => {
      x.setAttribute('aria-pressed', on);
      if (x.classList.contains('save-room')) x.textContent = on ? '♥ Saved' : '♡ Save this place';
      else x.setAttribute('aria-label', on ? 'Remove from saved' : 'Save');
    });
    navCount();
  }, true);

  async function renderSaved(m, q) {
    document.title = 'Saved stays · Michu';
    const ids = [...saved()];
    if (!ids.length) { app.innerHTML = '<div class="host"><h1>Saved stays</h1><p class="empty">Nothing saved yet. Tap ♥ on any stay to keep it here.</p></div>'; return; }
    const p = new URLSearchParams(q); p.set('ids', ids.join(','));
    const data = await api('/api/search?' + p);
    app.innerHTML = `<h1>Saved stays</h1><p class="sub">${data.count} saved in this browser.</p>${Michu.resultsHtml(data, q, '#/saved')}`;
  }

  Michu.routes.push({ re: /^\/saved$/, render: renderSaved });
})();
