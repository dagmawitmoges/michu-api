// Makes a list of places that have a phone number, with a ready message and a claim link,
// so you can invite owners to add their own photos and prices (they own their photos, so it is free and legal).
// Run: node tools/owner-invites.js [--town "Bahir Dar"] [--site https://michu-api.onrender.com]
const fs = require('fs'), path = require('path');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > -1 ? process.argv[i + 1] : d; };
const site = arg('site', 'https://michu-api.onrender.com'), town = arg('town', '');
const { places } = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'ethiopia.json'), 'utf8'));
const photos = require('../data/photos.json').photos;
const rows = places.filter((p) => p.phone && !photos[p.id] && (!town || p.city === town)).map((p) => {
  const phone = String(p.phone).split(/[;,/]/)[0].replace(/[^\d+]/g, '');
  const link = `${site}/#/host/new?mode=claim&id=${p.id}`;
  const msg = `Hello ${p.title}, your property is listed on Michu, a free stay-finder for Ethiopia. Add your own photos and prices and receive booking requests directly: ${link}`;
  return { title: p.title, city: p.city, phone, link, wa: phone ? `https://wa.me/${phone.replace(/^\+/, '').replace(/^0/, '251')}?text=${encodeURIComponent(msg)}` : '' };
});
const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
const out = path.join(__dirname, '..', 'owner-invites.csv');
fs.writeFileSync(out, 'name,town,phone,claim link,whatsapp link\n' + rows.map((r) => [r.title, r.city, r.phone, r.link, r.wa].map(q).join(',')).join('\n'));
console.log(`${rows.length} places with a phone and no photo -> ${out}`);
