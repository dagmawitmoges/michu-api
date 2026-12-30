// Unit tests for lib/features/45-quality.js: private homes are hidden, real businesses are kept.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const quality = require('../../lib/features/45-quality');

const ctx = { placeHooks: [] };
quality(ctx);
const keep = (list) => ctx.placeHooks[0](list);
const place = (title, over = {}) => ({ title, type: 'Apartment', photos: [], phone: null, website: null, email: null, stars: null, owner: false, ...over });

test('hides names that are clearly someone\'s home when there is no way to reach them', () => {
  for (const t of ['My home', 'Aunt home', 'Block 73 condominium', 'Condominium', 'House']) {
    assert.equal(keep([place(t)]).length, 0, `"${t}" should be hidden`);
  }
});

test('keeps a home-like name once it has a phone, photo, website, stars or an owner', () => {
  const extras = [{ phone: '0911' }, { photos: [{}] }, { website: 'https://x.et' }, { email: 'a@b.et' }, { stars: 3 }, { owner: true }];
  for (const e of extras) assert.equal(keep([place('My home', e)]).length, 1, JSON.stringify(e));
});

test('never hides hotels or business names', () => {
  assert.equal(keep([place('My home', { type: 'Hotel' })]).length, 1);
  for (const t of ['Sunrise Guest House', 'Lakeside Lodge', 'Blue Nile Apartments', 'Haile Resort']) assert.equal(keep([place(t)]).length, 1, t);
});

test('records how many were hidden', () => {
  keep([place('My home'), place('Sunrise Guest House')]);
  assert.equal(ctx.hiddenHomes, 1);
});
