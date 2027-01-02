// End-to-end: a real browser (Chromium) uses Michu like a guest, on a laptop and on a phone.
// Needs Playwright: `npm install` then `npx playwright install chromium`. Skipped if it is not installed.
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startServer, today, addDays } = require('../helpers');

let playwright;
try { playwright = require('playwright'); } catch { /* not installed */ }

const SIZES = { laptop: { width: 1440, height: 900 }, phone: { width: 390, height: 844, isMobile: true, hasTouch: true } };

describe('guest in a real browser', { skip: !playwright && 'Playwright is not installed (npm install && npx playwright install chromium)' }, () => {
  let s, browser;
  before(async () => { s = await startServer(); browser = await playwright.chromium.launch(); });
  after(async () => { await browser?.close(); await s?.stop(); });

  // Open a page and collect any script errors. Blocked outside files (map tiles, CDN) are not Michu's errors.
  async function open(size, hash = '') {
    const { width, height, ...rest } = SIZES[size];
    const ctx = await browser.newContext({ viewport: { width, height }, ...rest, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|net::ERR|Content Security Policy|jsdelivr|tile\.openstreetmap/i.test(m.text())) errors.push(m.text()); });
    await page.goto(s.base + '/' + hash);
    return { page, errors, close: () => ctx.close() };
  }
  const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

  for (const size of Object.keys(SIZES)) {
    test(`${size}: home page loads with no errors and fits the screen`, async () => {
      const { page, errors, close } = await open(size);
      await page.locator('#app h2, #app .hero, #app .card').first().waitFor();
      assert.deepEqual(errors, []);
      assert.ok(await noSideScroll(page), 'page is wider than the screen');
      await close();
    });

    test(`${size}: search a town (misspelt) and open a stay`, async () => {
      const { page, errors, close } = await open(size);
      await page.locator('#app h2, #app .card').first().waitFor();
      await page.fill('input[name=where]', 'Addis Abeba');
      await page.locator('#search button.go').click();
      await page.locator('a.card').first().waitFor();
      assert.match(page.url(), /#\/s\?/);
      await page.locator('a.card').first().click();
      await page.waitForURL(/#\/rooms\//);
      await page.locator('#app h1').first().waitFor();
      assert.deepEqual(errors, []);
      assert.ok(await noSideScroll(page));
      await close();
    });

    test(`${size}: send a booking request to a demo stay and see the reference`, async () => {
      const { page, errors, close } = await open(size, '#/rooms/hdemo3');
      const form = page.locator('#requestForm');
      await form.waitFor();
      const inD = addDays(today(), size === 'phone' ? 60 : 40);
      const keys = (d) => { const [y, m, dd] = d.split('-'); return m + dd + y; };
      await form.locator('input[name=in]').click(); await page.keyboard.type(keys(inD));
      await form.locator('input[name=out]').click(); await page.keyboard.type(keys(addDays(inD, 2)));
      await form.locator('input[name=guests]').fill('2');
      await form.locator('input[name=name]').fill('Liya Bekele');
      await form.locator('input[name=phone]').fill(size === 'phone' ? '0911000111' : '0911000222');
      await form.locator('button.reserve').click();
      await page.waitForURL(/#\/request\/RQ[0-9A-F]+/);
      const done = page.locator('.panel.done');
      await done.waitFor();
      assert.match(await done.innerText(), /RQ[0-9A-F]+/);
      assert.deepEqual(errors, []);
      await close();
    });

    test(`${size}: dates can be typed with the keyboard in the empty "Add date" boxes`, async () => {
      const { page, close } = await open(size, '#/rooms/hdemo1');
      const form = page.locator('#requestForm');
      await form.waitFor();
      const inD = addDays(today(), size === 'phone' ? 80 : 70), outD = addDays(inD, 2);
      const keys = (d) => { const [y, m, dd] = d.split('-'); return m + dd + y; };
      await form.locator('input[name=in]').click();
      await page.keyboard.type(keys(inD));
      // Reach check-out by keyboard focus (no click), as someone using Tab would.
      await form.locator('input[name=out]').focus();
      await page.waitForTimeout(50);
      await page.keyboard.type(keys(outD));
      assert.equal(await form.locator('input[name=in]').inputValue(), inD);
      assert.equal(await form.locator('input[name=out]').inputValue(), outD);
      await close();
    });

    test(`${size}: a request with a check-out before check-in shows an error, not a crash`, async () => {
      const { page, close } = await open(size, '#/rooms/hdemo2');
      const form = page.locator('#requestForm');
      await form.waitFor();
      // Fill through the page so the browser's own date limits do not block the submit.
      await page.evaluate(([a, b]) => { const f = document.querySelector('#requestForm'); f.elements.in.value = a; f.elements.out.min = ''; f.elements.out.value = b; }, [addDays(today(), 20), addDays(today(), 18)]);
      await form.locator('input[name=name]').fill('Liya Bekele');
      await form.locator('input[name=phone]').fill('0911000333');
      await form.locator('button.reserve').click();
      await page.waitForFunction(() => { const t = document.querySelector('#requestMsg')?.textContent.trim() || ''; return t && !/^Sending/.test(t); });
      assert.match(await page.locator('#requestMsg').innerText(), /check-in|check-out/i);
      assert.doesNotMatch(page.url(), /#\/request\//);
      await close();
    });
  }

  test('typing in the search box while the page is still loading is not wiped', async () => {
    const { width, height } = SIZES.phone;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    // A slow connection: the server takes 1.5 s to answer the first page data.
    await page.route('**/api/meta', async (r) => { await new Promise((ok) => setTimeout(ok, 1500)); await r.continue(); });
    await page.goto(s.base + '/');
    await page.fill('input[name=where]', 'Bahir Dar');
    await page.locator('#app h2, #app .card').first().waitFor();
    assert.equal(await page.inputValue('input[name=where]'), 'Bahir Dar');
    await ctx.close();
  });

  test('phone: the header is one row and the ⋯ menu can be seen and used', async () => {
    const { page, close } = await open('phone');
    await page.locator('#app h2').first().waitFor();
    const brand = await page.locator('.top .brand').boundingBox(), more = await page.locator('#menuBtn').boundingBox();
    assert.ok(Math.abs(brand.y + brand.height / 2 - (more.y + more.height / 2)) < 12, 'logo and ⋯ are on the same row');
    await page.click('#menuBtn');
    const item = page.locator('#menu .menu-main a');
    const box = await item.boundingBox();
    const onTop = await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('#menu'), [box.x + box.width / 2, box.y + box.height / 2]);
    assert.ok(onTop, 'the menu is visible, not cut off');
    await item.click();
    await page.waitForURL(/#\/host/);
    await close();
  });

  test('an unknown address shows "Page not found"', async () => {
    const { page, close } = await open('laptop', '#/no-such-page');
    await page.locator('#app .empty').waitFor();
    assert.match(await page.locator('#app').innerText(), /Page not found/);
    await close();
  });

  test('text typed by a guest is shown, never run as code', async () => {
    const { page, close } = await open('laptop');
    let ran = false;
    page.on('dialog', async (d) => { ran = true; await d.dismiss(); });
    await page.fill('input[name=where]', '<img src=x onerror=alert(1)>');
    await page.locator('#search button.go').click();
    await page.waitForTimeout(800);
    assert.equal(ran, false);
    await close();
  });
});
