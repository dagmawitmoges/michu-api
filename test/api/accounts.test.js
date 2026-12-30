// Owner and admin accounts: sign-up rules, sign-in, lockout, sessions, password change and account deletion.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startServer, ADMIN, uniqueEmail, newOwner } = require('../helpers');

let s;
before(async () => { s = await startServer(); });
after(() => s.stop());

const good = () => ({ name: 'Abebe Kebede', email: uniqueEmail(), phone: '0911 234 567', password: 'Sunny-terrace-88', agree: true });

describe('register', () => {
  test('a valid owner gets an account and a secure session cookie', async () => {
    const c = s.client();
    const r = await c.post('/api/auth/register', good());
    assert.equal(r.status, 201);
    assert.equal(r.body.role, 'owner');
    assert.ok(!('pw' in r.body), 'the password hash is never sent back');
    assert.match(r.setCookie, /HttpOnly/);
    assert.match(r.setCookie, /SameSite=Strict/);
    assert.equal((await c.get('/api/auth/me')).body.user.email, r.body.email);
  });

  const cases = [
    ['no name', { name: '' }, /name/],
    ['bad email', { email: 'not-an-email' }, /email/],
    ['foreign phone', { phone: '+1 202 555 0100' }, /Ethiopian phone/],
    ['short password', { password: 'short' }, /10 characters/],
    ['common password', { password: 'qwertyuiop' }, /too easy/],
    ['repeated character', { password: 'aaaaaaaaaaaa' }, /too easy/],
    ['terms not accepted', { agree: false }, /Terms/],
  ];
  for (const [name, over, msg] of cases) {
    test(`refuses: ${name}`, async () => {
      const r = await s.client().post('/api/auth/register', { ...good(), ...over });
      assert.equal(r.status, 400);
      assert.match(r.body.error, msg);
    });
  }
  test('refuses a password containing the email name', async () => {
    const r = await s.client().post('/api/auth/register', { ...good(), email: 'meseret@example.com', password: 'Meseret-2027-x' });
    assert.equal(r.status, 400);
  });
  test('accepts +251 phone numbers', async () => {
    assert.equal((await s.client().post('/api/auth/register', { ...good(), phone: '+251911234567' })).status, 201);
  });
  test('the same email twice is a 409, whatever the capitals', async () => {
    const g = good();
    assert.equal((await s.client().post('/api/auth/register', g)).status, 201);
    assert.equal((await s.client().post('/api/auth/register', { ...g, email: g.email.toUpperCase() })).status, 409);
  });
  test('nobody can register as admin', async () => {
    const r = await s.client().post('/api/auth/register', { ...good(), role: 'admin' });
    assert.equal(r.body.role, 'owner');
  });
  test('sign-ups are limited to 5 an hour per visitor', async () => {
    const c = s.client();
    for (let i = 0; i < 5; i++) await c.post('/api/auth/register', { ...good(), name: '' });
    assert.equal((await c.post('/api/auth/register', good())).status, 429);
  });
  test('passwords are stored hashed, never as typed', async () => {
    const g = good();
    await s.client().post('/api/auth/register', g);
    const stored = fs.readFileSync(path.join(s.dataDir, 'users.json'), 'utf8');
    assert.ok(!stored.includes(g.password));
  });
});

describe('login and sessions', () => {
  test('right password signs in, wrong one is a 401 with the same message as an unknown email', async () => {
    const { email } = await newOwner(s);
    const wrong = await s.client().login({ email, password: 'Wrong-password-1' });
    const unknown = await s.client().login({ email: 'nobody@example.com', password: 'Wrong-password-1' });
    assert.equal(wrong.status, 401); assert.equal(unknown.status, 401);
    assert.equal(wrong.body.error, unknown.body.error, 'do not reveal which emails exist');
    assert.equal((await s.client().login({ email: email.toUpperCase(), password: 'Long-enough-pass-1' })).status, 200);
  });
  test('5 wrong passwords lock the account for 15 minutes, even for the right password', async () => {
    const { email } = await newOwner(s);
    const c = s.client();
    for (let i = 0; i < 5; i++) assert.equal((await c.login({ email, password: 'Wrong-password-' + i })).status, 401);
    assert.equal((await c.login({ email, password: 'Long-enough-pass-1' })).status, 429);
  });
  test('logout ends the session on the server', async () => {
    const { c } = await newOwner(s);
    const old = c.cookie;
    await c.post('/api/auth/logout');
    assert.equal((await c.get('/api/auth/me')).body.user, null);
    assert.equal((await s.client().get('/api/auth/me', { Cookie: old })).body.user, null, 'the old cookie no longer works');
  });
  test('the admin can sign in and is marked admin', async () => {
    const r = await s.client().login(ADMIN);
    assert.equal(r.status, 200); assert.equal(r.body.role, 'admin');
  });
});

describe('password change', () => {
  test('needs the current password and signs out other devices', async () => {
    const { c, email } = await newOwner(s);
    const other = s.client(); await other.login({ email, password: 'Long-enough-pass-1' });
    assert.equal((await c.post('/api/auth/password', { current: 'nope-nope-nope', next: 'Brand-new-pass-22' })).status, 403);
    assert.equal((await c.post('/api/auth/password', { current: 'Long-enough-pass-1', next: 'short' })).status, 400);
    assert.equal((await c.post('/api/auth/password', { current: 'Long-enough-pass-1', next: 'Brand-new-pass-22' })).status, 200);
    assert.notEqual((await c.get('/api/auth/me')).body.user, null, 'this device stays signed in');
    assert.equal((await other.get('/api/auth/me')).body.user, null, 'the other device is signed out');
    assert.equal((await s.client().login({ email, password: 'Brand-new-pass-22' })).status, 200);
  });
  test('the shared demo account cannot change its password', async () => {
    const c = s.client(); await c.login({ email: 'demo-owner@michu.test', password: 'Demo-owner-2027' });
    assert.equal((await c.post('/api/auth/password', { current: 'Demo-owner-2027', next: 'Hijacked-demo-99' })).status, 403);
  });
});

describe('delete account', () => {
  test('needs the password, then removes the account', async () => {
    const { c, email } = await newOwner(s);
    assert.equal((await c.post('/api/auth/delete', { password: 'wrong-wrong-wrong' })).status, 403);
    assert.equal((await c.post('/api/auth/delete', { password: 'Long-enough-pass-1' })).status, 200);
    assert.equal((await s.client().login({ email, password: 'Long-enough-pass-1' })).status, 401);
  });
  test('the admin and demo accounts cannot be deleted', async () => {
    const a = s.client(); await a.login(ADMIN);
    assert.equal((await a.post('/api/auth/delete', { password: ADMIN.password })).status, 403);
    const d = s.client(); await d.login({ email: 'demo-owner@michu.test', password: 'Demo-owner-2027' });
    assert.equal((await d.post('/api/auth/delete', { password: 'Demo-owner-2027' })).status, 403);
  });
});
