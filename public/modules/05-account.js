// Accounts: sign in, create an account, account page. Owners need an account to list a property; the admin signs in here too.
(() => {
  const { esc, api, send, app } = Michu;
  Michu.user = null;
  Michu.userReady = api('/api/auth/me').then((r) => { Michu.user = r.user; paintNav(); return r.user; }).catch(() => null);
  const paintNav = () => {
    const el = document.getElementById('acct');
    if (!el) return;
    const u = Michu.user;
    el.innerHTML = u ? `<div class="who">${esc(u.name)}<small>${esc(u.email)}</small></div>${u.role === 'admin' ? '<a href="#/admin" class="navlink">Admin</a>' : '<a href="#/host" class="navlink">My listings</a>'}<a href="#/account" class="navlink">Account and password</a>`
      : '<a href="#/signin" class="navlink">Sign in</a><a href="#/register" class="navlink">Create an account</a>';
  };
  Michu.hooks.nav.push(() => '<div id="acct" class="acct"></div>');
  Michu.hooks.afterRender.push(paintNav);

  // Used by pages that need an account: sends the visitor to sign in, then back.
  Michu.needUser = async (role) => {
    const u = await Michu.userReady;
    const here = location.hash.replace(/^#/, '') || '/';
    if (!Michu.user) { location.hash = '#/signin?next=' + encodeURIComponent(here); return null; }
    if (role === 'admin' && Michu.user.role !== 'admin') {
      app.innerHTML = '<div class="host"><h1>Admin only</h1><p class="empty">You are signed in as an owner account. The admin pages need the Michu admin account. <a href="#/account">Sign out</a> and sign in as admin.</p></div>';
      return null;
    }
    return Michu.user || u;
  };

  const goNext = (q) => { const n = q.get('next'); location.hash = '#' + (n && n.startsWith('/') && !n.startsWith('//') ? n : '/host'); };
  const field = (label, name, type = 'text', extra = '') => `<label>${label}<input name="${name}" type="${type}" ${extra} required></label>`;

  async function renderSignin(m, q) {
    document.title = 'Sign in · Michu';
    app.innerHTML = `<div class="host narrow"><h1>Sign in</h1>
      <form id="f" class="panel" autocomplete="on">${field('Email', 'email', 'email', 'autocomplete="username" maxlength="120"')}${field('Password', 'password', 'password', 'autocomplete="current-password" maxlength="200"')}
        <button class="btn">Sign in</button><p class="msg" id="msg" role="alert"></p></form>
      <p class="sub">New here? <a href="#/register${q.get('next') ? '?next=' + encodeURIComponent(q.get('next')) : ''}">Create an owner account</a>. You do not need an account to search or to ask for a booking.</p></div>`;
    app.querySelector('#f').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = app.querySelector('#msg'), btn = e.target.querySelector('button'); btn.disabled = true; msg.className = 'msg'; msg.textContent = '';
      try {
        Michu.user = await send('POST', '/api/auth/login', Object.fromEntries(new FormData(e.target)));
        paintNav();
        if (Michu.user.role === 'admin' && !q.get('next')) location.hash = '#/admin'; else goNext(q);
      } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; btn.disabled = false; }
    });
  }

  async function renderRegister(m, q) {
    document.title = 'Create an account · Michu';
    app.innerHTML = `<div class="host narrow"><h1>Create an owner account</h1>
      <p class="sub">An account lets you list a property, prove it is yours, answer booking requests and edit your listing later.</p>
      <form id="f" class="panel" autocomplete="on">${field('Your full name', 'name', 'text', 'autocomplete="name" maxlength="80"')}${field('Email', 'email', 'email', 'autocomplete="email" maxlength="120"')}
        ${field('Phone number', 'phone', 'tel', 'autocomplete="tel" placeholder="0911 234 567" maxlength="30"')}${field('Password <small class="sub">at least 10 characters</small>', 'password', 'password', 'autocomplete="new-password" minlength="10" maxlength="200"')}
        <label class="check"><input type="checkbox" name="agree" required> I accept the <a href="#/terms" target="_blank">Terms</a> and the <a href="#/privacy" target="_blank">Privacy page</a>.</label>
        <button class="btn">Create account</button><p class="msg" id="msg" role="alert"></p></form>
      <p class="sub">Already have one? <a href="#/signin${q.get('next') ? '?next=' + encodeURIComponent(q.get('next')) : ''}">Sign in</a>.</p></div>`;
    app.querySelector('#f').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = app.querySelector('#msg'), btn = e.target.querySelector('button'); btn.disabled = true; msg.className = 'msg'; msg.textContent = '';
      const v = Object.fromEntries(new FormData(e.target)); v.agree = e.target.agree.checked;
      try { Michu.user = await send('POST', '/api/auth/register', v); paintNav(); goNext(q); }
      catch (err) { msg.className = 'msg err'; msg.textContent = err.message; btn.disabled = false; }
    });
  }

  async function renderAccount() {
    document.title = 'Your account · Michu';
    if (!(await Michu.needUser())) return;
    const u = Michu.user;
    app.innerHTML = `<div class="host narrow"><h1>Your account</h1>
      <div class="panel"><p><b>${esc(u.name)}</b><br>${esc(u.email)}${u.phone ? '<br>' + esc(u.phone) : ''}<br><small class="sub">${u.role === 'admin' ? 'Michu admin' : 'Owner account'}</small></p>
        <button class="btn ghost" id="out">Sign out</button></div>
      <h2>Change password</h2><form id="pw" class="panel">${field('Current password', 'current', 'password', 'autocomplete="current-password"')}${field('New password', 'next', 'password', 'autocomplete="new-password" minlength="10"')}
        <button class="btn">Change password</button><p class="msg" id="pwmsg" role="alert"></p></form>
      ${u.role === 'admin' ? '' : `<h2>Delete my account</h2><form id="del" class="panel"><p class="sub small">This removes your account and your listings from Michu, including any documents you sent. It cannot be undone.</p>
        ${field('Your password', 'password', 'password', 'autocomplete="current-password"')}<button class="btn ghost">Delete my account</button><p class="msg" id="delmsg" role="alert"></p></form>`}</div>`;
    app.querySelector('#out').addEventListener('click', async () => { await send('POST', '/api/auth/logout'); Michu.user = null; paintNav(); location.hash = '#/'; });
    app.querySelector('#pw').addEventListener('submit', async (e) => {
      e.preventDefault(); const msg = app.querySelector('#pwmsg');
      try { await send('POST', '/api/auth/password', Object.fromEntries(new FormData(e.target))); msg.className = 'msg'; msg.textContent = 'Password changed. Other devices were signed out.'; e.target.reset(); }
      catch (err) { msg.className = 'msg err'; msg.textContent = err.message; }
    });
    app.querySelector('#del')?.addEventListener('submit', async (e) => {
      e.preventDefault(); const msg = app.querySelector('#delmsg');
      if (!confirm('Delete your account and listings for good?')) return;
      try { await send('POST', '/api/auth/delete', Object.fromEntries(new FormData(e.target))); Michu.user = null; paintNav(); location.hash = '#/'; }
      catch (err) { msg.className = 'msg err'; msg.textContent = err.message; }
    });
  }

  Michu.routes.push({ re: /^\/signin$/, render: renderSignin }, { re: /^\/register$/, render: renderRegister }, { re: /^\/account$/, render: renderAccount });
})();
