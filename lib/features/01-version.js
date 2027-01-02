// GET /api/version: which commit is running. Render sets RENDER_GIT_COMMIT on every deploy.
// The "Check live site" workflow waits for this to match the commit it just tested.
const STARTED = new Date().toISOString();

module.exports = (ctx) => {
  ctx.route('GET', '/api/version', () => ({ commit: process.env.RENDER_GIT_COMMIT || null, startedAt: STARTED }));
};
