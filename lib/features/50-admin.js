// Admin: review owner submissions and their proof of ownership. Only a signed-in account with the admin role may use these routes.
const fs = require('fs');
const path = require('path');

module.exports = (ctx) => {
  const guard = (req) => ctx.auth.needAdmin(req);
  const adminView = (r) => {
    const u = ctx.auth.users.find((x) => x.id === r.ownerId);
    return { ...ctx.hosts.publicRecord(r), owner: u ? { name: u.name, email: u.email, phone: u.phone } : null,
      verification: r.verification ? { ...r.verification, docs: r.verification.docs || [] } : null };
  };

  ctx.route('GET', '/api/admin/records', ({ req }) => {
    guard(req);
    return ctx.hosts.records.slice().reverse().map(adminView);
  });

  // A proof document, as a data URL, only for the admin.
  ctx.route('GET', '/api/admin/doc', ({ req, q }) => {
    guard(req);
    const name = String(q.get('name') || '');
    if (!/^[A-Za-z0-9-]+\.(jpg|png|webp|pdf)$/.test(name)) throw new ctx.HttpError(400, 'Bad name');
    const f = path.join(ctx.hosts.PRIVATE, name);
    if (!fs.existsSync(f)) throw new ctx.HttpError(404, 'Document not found');
    const ext = path.extname(name).slice(1), mime = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf' }[ext];
    return { name, mime, dataUrl: `data:${mime};base64,${fs.readFileSync(f).toString('base64')}` };
  });

  ctx.route('POST', '/api/admin/review', async ({ req }) => {
    guard(req);
    const b = await ctx.readJson(req, 1e4);
    const r = ctx.hosts.records.find((x) => x.id === b.id && x.createdAt === b.createdAt);
    if (!r) throw new ctx.HttpError(404, 'Record not found');
    if (b.action === 'edit-approve' || b.action === 'edit-discard') {
      if (!r.proposed) throw new ctx.HttpError(409, 'There is no edit waiting.');
      if (b.action === 'edit-approve') {
        ctx.hosts.dropFiles(r.proposed.remove);
        r.uploads = [...r.uploads.filter((f) => !r.proposed.remove.includes(f)), ...r.proposed.add];
        r.fields = r.proposed.fields;
      } else ctx.hosts.dropFiles(r.proposed.add);
      r.proposed = null; r.updatedAt = new Date().toISOString();
      ctx.hosts.save(); ctx.rebuild();
      return adminView(r);
    }
    if (!['approved', 'rejected', 'pending'].includes(b.status)) throw new ctx.HttpError(400, 'Bad status');
    const v = r.verification;
    if (b.status === 'approved') {
      if (!v) throw new ctx.HttpError(409, 'This submission has no proof of ownership, so it cannot be approved.');
      if (r.kind === 'claim') {
        // One verified owner per listing: other claimants are declined.
        for (const o of ctx.hosts.records) if (o !== r && o.kind === 'claim' && o.id === r.id && o.status !== 'rejected') {
          Object.assign(o, { status: 'rejected', updatedAt: new Date().toISOString() });
          if (o.verification) { ctx.hosts.dropDocs(o.verification.docs); Object.assign(o.verification, { docs: [], status: 'rejected', note: 'Another owner was verified for this listing.' }); }
        }
      }
      // The proof has been checked: keep only the licence number and delete the scans.
      ctx.hosts.dropDocs(v.docs);
      Object.assign(v, { docs: [], status: 'verified', decidedAt: new Date().toISOString(), note: '' });
      ctx.setVerified(r.id, true);
    } else if (b.status === 'rejected') {
      const note = ctx.str(b.note, 300);
      if (v) { ctx.hosts.dropDocs(v.docs); Object.assign(v, { docs: [], status: 'rejected', decidedAt: new Date().toISOString(), note }); }
      ctx.setVerified(r.id, false);
    }
    Object.assign(r, { status: b.status, updatedAt: new Date().toISOString() });
    ctx.hosts.save();
    ctx.rebuild();
    return adminView(r);
  });
};
