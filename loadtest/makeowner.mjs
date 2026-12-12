// Plumbing only: boot.mjs posts /api/setup without the shopName the endpoint now requires,
// so the owner is never created and seed.py finds an empty users table. This creates the
// owner through the same D1 handle; it does not touch any measuring code.
import { Miniflare } from 'miniflare';
const mf = new Miniflare({
  modules: true, modulesRules: [{ type: 'ESModule', include: ['**/*.mjs', '**/*.js'] }],
  scriptPath: 'worker.js', compatibilityDate: '2026-08-06', compatibilityFlags: ['nodejs_compat'],
  d1Databases: { DB: 'loadtest' }, d1Persist: process.env.PERSIST,
  bindings: { PRAYER_FORCED: '0', LIC_GATE: 'off' },
});
const db = await mf.getD1Database('DB');
const n = await db.prepare('SELECT COUNT(*) c FROM users').first('c').catch(() => 0);
if (Number(n || 0) > 0) { console.log('owner already exists:', n); }
else {
  const r = await mf.dispatchFetch('http://x/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'load', phone: '01000000001', password: 'secret1', shopName: 'متجر الاختبار' }) });
  console.log('makeowner setup', r.status, (await r.text()).slice(0, 160));
}
await mf.dispose();
