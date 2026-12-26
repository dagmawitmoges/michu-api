// Admin: review host submissions. The key comes from MICHU_ADMIN_KEY or data/admin-key.txt (made on first run).
const fs = require('fs');
const path = require('path');

module.exports = (ctx) => {
  const file = path.join(ctx.RUNTIME, 'admin-key.txt');
  const KEY = process.env.MICHU_ADMIN_KEY || (fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').trim()
    : (() => { const k = ctx.token(12); fs.writeFileSync(file, k); return k; })());
  const guard = (req, q) => {
    ctx.rateLimit(req, 'admin', 30, 60e3, 'admin attempts');
    if (!ctx.hosts || q.get('key') !== KEY) throw new ctx.HttpError(403, 'Wrong admin key.');
  };

  ctx.adminGuard = guard;

  ctx.route('GET', '/api/admin/records', ({ req, q }) => {
    guard(req, q);
    return ctx.hosts.records.slice().reverse().map(ctx.hosts.publicRecord);
  });

  ctx.route('POST', '/api/admin/review', async ({ req, q }) => {
    guard(req, q);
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
      return ctx.hosts.publicRecord(r);
    }
    if (!['approved', 'rejected', 'pending'].includes(b.status)) throw new ctx.HttpError(400, 'Bad status');
    if (b.status === 'approved' && r.kind === 'claim') {
      // One verified owner per listing: other claimants are declined.
      for (const o of ctx.hosts.records) if (o !== r && o.kind === 'claim' && o.id === r.id && o.status !== 'rejected') Object.assign(o, { status: 'rejected', updatedAt: new Date().toISOString() });
    }
    Object.assign(r, { status: b.status, updatedAt: new Date().toISOString() });
    ctx.hosts.save();
    ctx.rebuild();
    return ctx.hosts.publicRecord(r);
  });
};
