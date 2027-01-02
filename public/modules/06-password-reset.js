// Forgot password: a link on the sign-in page, a page to ask for a reset email, and the page the email link opens.
(() => {
  const { send, app, esc } = Michu;

  // Add "Forgot password?" under the password box on the sign-in page.
  Michu.hooks.afterRender.push((r) => {
    if (r !== '/signin') return;
    const pw = app.querySelector('#f input[name=password]');
    if (!pw || app.querySelector('.forgot')) return;
    const email = app.querySelector('#f input[name=email]');
    const a = document.createElement('a');
    a.className = 'forgot'; a.href = '#/forgot'; a.textContent = 'Forgot password?';
    a.addEventListener('click', (e) => { e.preventDefault(); location.hash = '#/forgot' + (email && email.value ? '?email=' + encodeURIComponent(email.value) : ''); });
    pw.closest('label').insertAdjacentElement('afterend', a);
  });

  function renderForgot(m, q) {
    document.title = 'Reset your password · Michu';
    app.innerHTML = `<div class="host narrow"><h1>Forgot your password?</h1>
      <p class="sub">Enter the email you signed up with. We will send you a link to choose a new password.</p>
      <form id="f" class="panel"><label>Email<input name="email" type="email" autocomplete="username" maxlength="120" required value="${esc(q.get('email') || '')}"></label>
        <button class="btn">Send reset link</button><p class="msg" id="msg" role="alert"></p></form>
      <p class="sub">Remembered it? <a href="#/signin">Back to sign in</a>.</p></div>`;
    app.querySelector('#f').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = app.querySelector('#msg'), btn = e.target.querySelector('button'); btn.disabled = true; msg.className = 'msg'; msg.textContent = '';
      try {
        const r = await send('POST', '/api/auth/forgot', Object.fromEntries(new FormData(e.target)));
        e.target.innerHTML = `<p class="done"><b>Check your email.</b><br>${esc(r.message)} Also look in the spam folder.</p>`;
      } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; btn.disabled = false; }
    });
  }

  function renderReset(m, q) {
    document.title = 'Choose a new password · Michu';
    const token = q.get('token') || '';
    app.innerHTML = `<div class="host narrow"><h1>Choose a new password</h1>
      <form id="f" class="panel"><label>New password <small class="sub">at least 10 characters</small><input name="password" type="password" autocomplete="new-password" minlength="10" maxlength="200" required></label>
        <label>Type it again<input name="again" type="password" autocomplete="new-password" minlength="10" maxlength="200" required></label>
        <button class="btn">Save new password</button><p class="msg" id="msg" role="alert"></p></form></div>`;
    app.querySelector('#f').addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = app.querySelector('#msg'), btn = e.target.querySelector('button'), v = Object.fromEntries(new FormData(e.target));
      msg.className = 'msg err';
      if (v.password !== v.again) { msg.textContent = 'The two passwords are not the same.'; return; }
      btn.disabled = true; msg.textContent = '';
      try {
        await send('POST', '/api/auth/reset', { token, password: v.password });
        e.target.innerHTML = '<p class="done"><b>Password changed.</b><br>You can sign in with your new password now. Other devices were signed out.</p><a class="btn" href="#/signin">Sign in</a>';
      } catch (err) { msg.textContent = err.message; btn.disabled = false; }
    });
  }

  Michu.routes.push({ re: /^\/forgot$/, render: renderForgot }, { re: /^\/reset$/, render: renderReset });
})();
