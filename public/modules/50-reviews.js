// Guest reviews: ratings on cards, a reviews section on listings, and a review form for accepted stays.
(() => {
  const { esc, api, send, app } = Michu;
  const starRow = (n) => '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n);

  Michu.hooks.cardBody.push((l) => (l.reviewCount ? `<div class="meta rating">★ ${l.rating.toFixed(1)} <span>(${l.reviewCount})</span></div>` : ''));

  Michu.hooks.roomSections.push((l) => `<section id="reviews"><h2 style="margin-top:0">${l.reviewCount ? `★ ${l.rating.toFixed(1)} · ${l.reviewCount} review${l.reviewCount > 1 ? 's' : ''}` : 'Reviews'}</h2>
    ${l.reviews?.length ? `<ul class="reviews">${l.reviews.map((r) => `<li><div><b>${esc(r.name)}</b> <span class="stars">${starRow(r.rating)}</span> <span class="sub small">${new Date(r.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</span></div><p>${esc(r.text)}</p></li>`).join('')}</ul>`
      : '<p class="sub">No reviews yet. Only guests whose stay was accepted through Michu can review.</p>'}
  </section>`);

  // On a request page: a review form once the stay is accepted and has started.
  (Michu.hooks.requestPage = Michu.hooks.requestPage || []).push((r, code) => {
    if (r.status !== 'accepted' || r.in > new Date().toISOString().slice(0, 10)) return '';
    return `<form class="panel reviewform" id="reviewForm" data-id="${r.id}" data-code="${esc(code)}">
      <h2 style="margin-top:0">How was your stay?</h2>
      <div class="pickstars" role="radiogroup" aria-label="Rating">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="rating" value="${n}" required><span>★</span></label>`).join('')}</div>
      <label>Your review<textarea name="text" rows="4" maxlength="1500" required placeholder="Cleanliness, staff, location, value…"></textarea></label>
      <button class="reserve">Post review</button>
      <p class="msg" id="reviewMsg"></p>
    </form>`;
  });

  Michu.hooks.afterRender.push(async () => {
    const f = document.getElementById('reviewForm');
    if (!f) return;
    const { reviewed } = await api(`/api/reviews/${f.dataset.id}`);
    if (reviewed) { f.innerHTML = '<p class="msg ok" style="margin:0">Thanks, you have reviewed this stay.</p>'; return; }
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = f.querySelector('#reviewMsg'), v = new FormData(f);
      try {
        await send('POST', '/api/reviews', { requestId: f.dataset.id, code: f.dataset.code, rating: Number(v.get('rating')), text: v.get('text') });
        f.innerHTML = '<p class="msg ok" style="margin:0">Thanks! Your review is now on the listing.</p>';
      } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; }
    });
  });
})();
