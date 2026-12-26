// Hosts: owners add a new property or claim an existing one, with photos and a price.
// Nothing goes live until approved (see 50-admin.js). Owners manage it with a private key
// and answer booking requests from their inbox. Saved in data/hosts.json and data/uploads/.
const fs = require('fs');
const path = require('path');

const MAX_PHOTOS = 8;
const MAX_PHOTO_BYTES = 3 * 1024 * 1024;
const PALETTE = { Hotel: ['#fde3e3', '#d62828'], Apartment: ['#d6e3ef', '#3d6a92'], 'Guest house': ['#efe2c6', '#a27a2b'],
  Motel: ['#e6d6ec', '#7a4f8c'], Hostel: ['#d3ece9', '#2f7f77'], Chalet: ['#d8e6d3', '#4e7d57'], Resort: ['#d3ece9', '#2f7f77'] };
const AMENITIES = ['Wifi', 'Parking', 'Restaurant', 'Pool', 'Breakfast included', 'Air conditioning', 'Hot water',
  'Generator backup', 'Airport shuttle', 'Kitchen', 'Wheelchair access', 'Non-smoking'];

module.exports = (ctx) => {
  const UPLOADS = path.join(ctx.RUNTIME, 'uploads');
  fs.mkdirSync(UPLOADS, { recursive: true });
  const hosts = ctx.loadJson('hosts.json', { records: [] });
  const save = () => ctx.saveJson('hosts.json', hosts);
  // Edits to an approved listing's name, text, website or photos wait for review; price, phone and the like go live at once.
  const SAFE = ['priceEtb', 'maxGuests', 'rooms', 'phone', 'email', 'amenities'];
  const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const viewUploads = (r) => (r.proposed ? [...r.uploads.filter((f) => !r.proposed.remove.includes(f)), ...r.proposed.add] : r.uploads);
  const ownerPhotos = (r, files = r.uploads) => files.map((f) => ({ src: `/uploads/${f}`, author: r.fields.title || 'The owner', license: 'Provided by the owner', page: null }));
  const publicRecord = ({ keyHash, ...r }) => ({ ...r, fields: r.proposed ? r.proposed.fields : r.fields, liveFields: r.fields, hasEdit: !!r.proposed,
    photos: ownerPhotos(r, viewUploads(r)), base: r.kind === 'claim' ? ctx.card(ctx.baseById.get(r.id)) : null });
  const byKey = (k) => (k ? hosts.records.find((r) => r.keyHash === ctx.hash(k)) : null);

  const dropFiles = (names) => { for (const f of names) fs.rm(path.join(UPLOADS, f), () => {}); };
  ctx.hosts = { records: hosts.records, save, publicRecord, dropFiles, byKey: (k) => byKey(k), blocked: (id, a, b) => { const r = hosts.records.find((x) => x.id === id && x.status === 'approved'); return !!(r && (r.blocked || []).some((x) => x.from < b && a < x.to)); } };

  // Approved owner data replaces or extends the OpenStreetMap listing.
  ctx.placeHooks.push((list) => {
    const approved = hosts.records.filter((r) => r.status === 'approved');
    const claims = new Map(approved.filter((r) => r.kind === 'claim').map((r) => [r.id, r]));
    list = list.map((p) => {
      const r = claims.get(p.id);
      if (!r) return p;
      const f = r.fields;
      const pick = (k) => (f[k] !== undefined && f[k] !== '' && f[k] !== null ? f[k] : p[k]);
      return { ...p, title: pick('title'), nameAm: pick('nameAm'), type: pick('type'), area: pick('area'), phone: pick('phone'),
        email: pick('email'), website: pick('website'), description: pick('description'), rooms: pick('rooms'),
        priceEtb: f.priceEtb || null, maxGuests: f.maxGuests || null, amenities: f.amenities?.length ? f.amenities : p.amenities,
        photos: [...ownerPhotos(r), ...p.photos], owner: true, palette: PALETTE[pick('type')] || p.palette };
    });
    for (const r of approved.filter((x) => x.kind === 'new')) {
      const f = r.fields, t = ctx.townByName.get(f.city);
      list.push({ id: r.id, title: f.title, nameAm: f.nameAm || null, type: f.type, city: f.city, area: f.area || f.city, country: 'Ethiopia',
        lat: t?.lat ?? 9.03, lng: t?.lng ?? 38.74, stars: null, rooms: f.rooms || null, phone: f.phone || null, email: f.email || null,
        website: f.website || null, address: f.area || null, operator: null, description: f.description || null, amenities: f.amenities || [],
        palette: PALETTE[f.type] || PALETTE.Hotel, photos: ownerPhotos(r), priceEtb: f.priceEtb || null, maxGuests: f.maxGuests || null,
        owner: true, osm: null });
    }
    return list;
  });
  ctx.scoreHooks.push((p) => (p.owner ? 6 : 0) + (p.priceEtb ? 3 : 0));
  ctx.detailHooks.push((p) => ({ claimed: hosts.records.some((r) => r.kind === 'claim' && r.id === p.id && r.status !== 'rejected') }));

  function cleanFields(f, isNew) {
    const out = {
      title: ctx.str(f.title, 120), nameAm: ctx.str(f.nameAm, 120), type: ctx.types.includes(f.type) ? f.type : '',
      city: ctx.townByName.has(f.city) ? f.city : '', area: ctx.str(f.area, 120), phone: ctx.str(f.phone, 60),
      email: ctx.str(f.email, 120), website: ctx.str(f.website, 200), description: ctx.str(f.description, 2000),
      amenities: Array.isArray(f.amenities) ? f.amenities.filter((a) => AMENITIES.includes(a)) : [],
      priceEtb: Math.round(Number(f.priceEtb)) || null, maxGuests: Math.round(Number(f.maxGuests)) || null, rooms: Math.round(Number(f.rooms)) || null,
    };
    if (out.website && !/^https?:\/\//i.test(out.website)) out.website = 'https://' + out.website;
    const errors = [];
    if (isNew && !out.title) errors.push('Enter the property name.');
    if (isNew && !out.type) errors.push('Choose the property type.');
    if (isNew && !out.city) errors.push('Choose the town.');
    if (!out.phone && !out.email) errors.push('Give a phone number or an email so guests can reach you.');
    if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) errors.push('The email address looks wrong.');
    if (out.priceEtb !== null && (out.priceEtb < 100 || out.priceEtb > 500000)) errors.push('Price per night should be between 100 and 500,000 birr.');
    if (out.maxGuests !== null && (out.maxGuests < 1 || out.maxGuests > 200)) errors.push('Guests should be between 1 and 200.');
    if (errors.length) throw new ctx.HttpError(400, errors.join(' '));
    return out;
  }

  function saveUploads(id, list, start) {
    if ((list || []).length > MAX_PHOTOS) throw new ctx.HttpError(400, `Up to ${MAX_PHOTOS} photos.`);
    const saved = [];
    for (const [i, d] of (list || []).entries()) {
      const m = /^data:image\/(jpeg|png|webp);base64,(.+)$/.exec(d || '');
      if (!m) throw new ctx.HttpError(400, 'Photos must be JPEG, PNG or WebP.');
      const buf = Buffer.from(m[2], 'base64');
      const sig = buf.subarray(0, 12).toString('hex');
      const real = (m[1] === 'jpeg' && sig.startsWith('ffd8ff')) || (m[1] === 'png' && sig.startsWith('89504e47')) ||
        (m[1] === 'webp' && sig.startsWith('52494646') && sig.endsWith('57454250'));
      if (!real) throw new ctx.HttpError(400, 'One of the files is not a real image.');
      if (buf.length > MAX_PHOTO_BYTES) throw new ctx.HttpError(413, 'Each photo must be under 3 MB.');
      const name = `${id}-${start + i}-${ctx.token(3)}.${m[1] === 'jpeg' ? 'jpg' : m[1]}`;
      fs.writeFileSync(path.join(UPLOADS, name), buf);
      saved.push(name);
    }
    return saved;
  }

  ctx.route('GET', '/api/host/options', () => ({ amenities: AMENITIES, maxPhotos: MAX_PHOTOS }));

  ctx.route('POST', '/api/host/listings', async ({ req }) => {
    ctx.rateLimit(req, 'host', 6, 24 * 3600e3, 'listing submissions');
    const b = await ctx.readJson(req, 36 * 1024 * 1024);
    const isClaim = b.mode === 'claim';
    if (isClaim) {
      if (!ctx.baseById.has(String(b.claimId))) throw new ctx.HttpError(404, 'That listing was not found.');
      // Only an approved claim blocks others. Several people may ask; Michu checks who really owns the place.
      if (hosts.records.some((r) => r.kind === 'claim' && r.id === b.claimId && r.status === 'approved'))
        throw new ctx.HttpError(409, 'This listing already belongs to a verified owner. If it is yours, contact Michu.');
    }
    const contactName = ctx.str(b.contactName, 80);
    if (!contactName) throw new ctx.HttpError(400, 'Enter your name.');
    const fields = cleanFields(b.fields || {}, !isClaim);
    const id = isClaim ? String(b.claimId) : 'h' + ctx.token(5);
    const uploads = saveUploads(id, b.photos, 0);
    const manageKey = ctx.token(16);
    const now = new Date().toISOString();
    hosts.records.push({ id, kind: isClaim ? 'claim' : 'new', status: 'pending', contactName, fields, uploads,
      keyHash: ctx.hash(manageKey), createdAt: now, updatedAt: now });
    save();
    return ctx.status(201, { id, status: 'pending', manageKey });
  });

  ctx.route('GET', '/api/host/manage', ({ q }) => {
    const r = byKey(q.get('key'));
    if (!r) throw new ctx.HttpError(404, 'That manage key is not valid.');
    return publicRecord(r);
  });

  ctx.route('PUT', '/api/host/manage', async ({ req, q }) => {
    const r = byKey(q.get('key'));
    if (!r) throw new ctx.HttpError(404, 'That manage key is not valid.');
    const b = await ctx.readJson(req, 36 * 1024 * 1024);
    const fields = cleanFields(b.fields || {}, r.kind === 'new');
    const remove = new Set(b.removePhotos || []);
    const current = viewUploads(r);
    const kept = current.filter((f) => !remove.has(f));
    if (kept.length + (b.photos || []).length > MAX_PHOTOS) throw new ctx.HttpError(400, `Up to ${MAX_PHOTOS} photos in total.`);
    const added = saveUploads(r.id, b.photos, r.uploads.length + 10);
    if (r.status !== 'approved') {
      dropFiles(r.uploads.filter((x) => remove.has(x)));
      Object.assign(r, { uploads: [...kept.filter((f) => r.uploads.includes(f)), ...added], fields, updatedAt: new Date().toISOString() });
    } else {
      const changedKeys = Object.keys(fields).filter((k) => !same(fields[k], r.fields[k]));
      const sensitive = changedKeys.some((k) => !SAFE.includes(k)) || added.length > 0 || r.uploads.some((f) => remove.has(f));
      if (r.proposed) dropFiles(r.proposed.add);
      if (!sensitive) {
        r.proposed = null;
        Object.assign(r, { fields, updatedAt: new Date().toISOString() });
      } else {
        // Keep the live listing as it is; park the safe changes live and the rest for review.
        for (const k of SAFE) r.fields[k] = fields[k];
        r.proposed = { fields, add: added, remove: r.uploads.filter((x) => remove.has(x)), at: new Date().toISOString() };
        r.updatedAt = r.proposed.at;
      }
    }
    save();
    ctx.rebuild();
    return publicRecord(r);
  });

  // Inbox: booking requests for the owner's listing (needs 30-requests.js).
  ctx.route('GET', '/api/host/requests', ({ q }) => {
    const r = byKey(q.get('key'));
    if (!r) throw new ctx.HttpError(404, 'That manage key is not valid.');
    return ctx.requests && r.status === 'approved' ? ctx.requests.forListing(r.id) : [];
  });

  ctx.route('POST', '/api/host/requests/(RQ[0-9A-F]+)', async ({ req, q, params }) => {
    const owner = byKey(q.get('key'));
    if (!owner || owner.status !== 'approved' || !ctx.requests) throw new ctx.HttpError(403, 'Not allowed.');
    const r = ctx.requests.find(params[0]);
    if (!r || r.listingId !== owner.id) throw new ctx.HttpError(404, 'Request not found.');
    const { status } = await ctx.readJson(req, 1e3);
    if (!['accepted', 'declined'].includes(status)) throw new ctx.HttpError(400, 'Choose accept or decline.');
    if (r.status !== 'pending') throw new ctx.HttpError(409, `This request is already ${r.status}.`);
    if (status === 'accepted' && ctx.requests.overlapping(owner.id, r.in, r.out, r.id).length) throw new ctx.HttpError(409, 'You already accepted another stay on some of these dates. Decline this one or change the other first.');
    ctx.requests.setStatus(r, status);
    return ctx.requests.pub(r);
  });
};
