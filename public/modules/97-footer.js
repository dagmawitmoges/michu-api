// Site footer: brand, towns, owners and help links in columns, with the legal links and map credit underneath.
(() => {
  const foot = document.querySelector('footer.foot');
  if (!foot || foot.dataset.rich) return;
  foot.dataset.rich = '1';
  const old = foot.innerHTML; // Privacy, Terms, Help, Try Michu, Feedback and the OpenStreetMap credit stay, in the bottom row
  const towns = ['Addis Ababa', 'Bahir Dar', 'Hawassa', 'Gondar', 'Lalibela', 'Adama'];
  const link = (href, text) => `<a href="${href}">${text}</a>`;
  foot.classList.add('rich');
  foot.innerHTML = `<div class="ft-cols">
      <div class="ft-brand">
        <a href="#/" class="ft-logo" aria-label="Michu home"><svg viewBox="0 0 64 64" width="32" height="32" aria-hidden="true"><path d="M7 30 32 7l25 23v24a4 4 0 0 1-4 4H11a4 4 0 0 1-4-4Z" style="fill:var(--pop)"/><path d="M21 37q11 11 22 0" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round"/></svg><b>michu</b></a>
        <p>Find a place to stay anywhere in Ethiopia: hotels, apartments, lodges and guest houses, straight from the owners.</p>
        <p class="ft-made">Made in Ethiopia 🇪🇹</p>
      </div>
      <nav aria-label="Towns"><h3>Towns</h3>${towns.map((t) => link(`#/s?where=${encodeURIComponent(t)}`, t)).join('')}${link('#/s', 'All stays')}</nav>
      <nav aria-label="For owners"><h3>For owners</h3>${link('#/host', 'List your property')}${link('#/signin', 'Owner sign in')}${link('#/register', 'Create an owner account')}${link('#/help', 'How listing works')}</nav>
      <nav aria-label="Help"><h3>Help</h3>${link('#/help', 'Help and FAQ')}${link('#/trips', 'My trips')}${link('#/saved', 'Saved stays')}${link('#/feedback', 'Send feedback')}</nav>
    </div>
    <div class="ft-bottom"><span>© ${new Date().getFullYear()} Michu</span><span class="ft-old">${old}</span></div>`;
})();
