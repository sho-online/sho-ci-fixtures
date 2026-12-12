import { Miniflare } from 'miniflare';
import { readFileSync } from 'fs';
const mf = new Miniflare({
  modules: true, modulesRules: [{ type: 'ESModule', include: ['**/*.mjs', '**/*.js'] }],
  scriptPath: 'worker.js', compatibilityDate: '2026-08-06', compatibilityFlags: ['nodejs_compat'],
  d1Databases: { DB: 'loadtest' }, d1Persist: process.env.PERSIST,
  bindings: { PRAYER_FORCED: '0', LIC_GATE: 'off' },
});
const db = await mf.getD1Database('DB');
const sql = readFileSync('schema.sql', 'utf8').replace(/--[^\n]*/g, '');
for (const s of sql.split(';').map(x => x.trim()).filter(Boolean)) {
  try { await db.exec(s.replace(/\s+/g, ' ') + ';'); } catch (e) { }
}
let ck = '';
const call = async (p, b) => {
  const r = await mf.dispatchFetch('http://x' + p, { method: 'POST', headers: { 'content-type': 'application/json', cookie: ck }, body: JSON.stringify(b) });
  const sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0];
  return r.status;
};
console.log('setup', await call('/api/setup', { name: 'load', phone: '01000000001', password: 'secret1' }));
console.log('login', await call('/api/login', { phone: '01000000001', password: 'secret1' }));
await mf.dispose();
