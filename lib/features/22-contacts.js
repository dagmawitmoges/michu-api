// Phone numbers and websites supplied by the Michu team (data/contacts-supplied.json).
// They only fill fields that OpenStreetMap does not have, and are marked so the page can say they are not yet confirmed by the owner.
module.exports = (ctx) => {
  const c = ctx.loadJson('contacts-supplied.json', { contacts: {} }).contacts;
  ctx.placeHooks.push((list) => {
    for (const p of list) {
      const e = c[p.id];
      if (!e) continue;
      if (e.phone && !p.phone) { p.phone = e.phone; p.contactSource = 'team'; }
      if (e.website && !p.website) { p.website = e.website; p.contactSource = 'team'; }
    }
    return list;
  });
};
