// Admin: review host submissions. The key comes from MICHU_ADMIN_KEY or data/admin-key.txt (made on first run).
const fs = require('fs');
const path = require('path');

module.exports = (ctx) => {
  const file = path.join(ctx.DATA, 'admin-key.txt');
  const KEY = process.env.MICHU_ADMIN_KEY || (fs.existsSync(file)
    ? fs.readFileSync(file, 'utf8').trim()
    : (() => { const k = ctx.token(12); fs.writeFileSync(file, k); return k; })());
  const guard = (q) => { if (!ctx.hosts || q.get('key') !== KEY) throw new ctx.HttpError(403, 'Wrong admin key.'); };

  ctx.route('GET', '/api/admin/records', ({ q }) => {
    guard(q);
    return ctx.hosts.records.slice().reverse().map(ctx.hosts.publicRecord);
  });

  ctx.route('POST', '/api/admin/review', async ({ req, q }) => {
    guard(q);
    const b = await ctx.readJson(req, 1e4);
    const r = ctx.hosts.records.find((x) => x.id === b.id && x.createdAt === b.createdAt);
    if (!r) throw new ctx.HttpError(404, 'Record not found');
    if (!['approved', 'rejected', 'pending'].includes(b.status)) throw new ctx.HttpError(400, 'Bad status');
    Object.assign(r, { status: b.status, updatedAt: new Date().toISOString() });
    ctx.hosts.save();
    ctx.rebuild();
    return ctx.hosts.publicRecord(r);
  });
};
