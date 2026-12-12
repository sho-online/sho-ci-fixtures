import { Miniflare } from 'miniflare';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'fs';
import path from 'node:path';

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
async function post(p, b) {
  const r = await mf.dispatchFetch('http://x' + p, { method: 'POST', headers: { 'content-type': 'application/json', cookie: ck }, body: JSON.stringify(b) });
  const sc = r.headers.get('set-cookie'); if (sc) ck = sc.split(';')[0];
  const t = await r.text();
  console.log(p, r.status, t.slice(0, 160));
  return r.status;
}
await post('/api/setup', { name: 'load', phone: '01000000001', password: 'secret1', shopName: 'محل الاختبار', shopPhone: '01000000001', shopAddress: 'القاهرة' });
await post('/api/login', { phone: '01000000001', password: 'secret1' });
const bg = await mf.dispatchFetch('http://x/api/bootstrap', { headers: { cookie: ck } });
console.log('bootstrap', bg.status, (await bg.text()).length);

function findDb(d) {
  for (const f of readdirSync(d)) {
    const q = path.join(d, f);
    if (statSync(q).isDirectory()) { const r = findDb(q); if (r) return r; }
    else if (f.endsWith('.sqlite') && !f.startsWith('metadata')) return q;
  }
  return null;
}
const dbPath = findDb(process.env.PERSIST);
if (!dbPath) { console.error('NO DB FILE FOUND under', process.env.PERSIST); process.exit(1); }
writeFileSync('dbpath.txt', dbPath);
console.log('dbpath', dbPath);
await mf.dispose();
