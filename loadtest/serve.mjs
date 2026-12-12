import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Miniflare } from 'miniflare';
const here = path.dirname(fileURLToPath(import.meta.url));
const mf = new Miniflare({
  modules: true, modulesRules: [{ type: 'ESModule', include: ['**/*.mjs', '**/*.js'] }],
  scriptPath: path.join(here, 'worker.js'), compatibilityDate: '2026-08-06', compatibilityFlags: ['nodejs_compat'],
  d1Databases: { DB: 'loadtest' }, d1Persist: process.env.PERSIST,
  bindings: { PRAYER_FORCED: '0', LIC_GATE: 'off' },
});
await mf.ready;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.mp3': 'audio/mpeg', '.wasm': 'application/wasm', '.css': 'text/css', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8' };
export const PORT = 8788;
http.createServer(async (req, res) => {
  const u = (req.url || '/').split('?')[0];
  if (!u.startsWith('/api/')) {
    let fp = path.join(here, u === '/' ? 'index.html' : u.replace(/^\//, ''));
    if (!fs.existsSync(fp) && u.startsWith('/app/')) fp = path.join(here, u.replace(/^\/app\//, ''));
    if (fs.existsSync(fp) && fs.statSync(fp).isFile()) { res.writeHead(200, { 'content-type': MIME[path.extname(fp)] || 'application/octet-stream' }); res.end(fs.readFileSync(fp)); return; }
    res.writeHead(404); res.end('nf'); return;
  }
  const chunks = []; for await (const c of req) chunks.push(c);
  const headers = {}; for (const [k, v] of Object.entries(req.headers)) if (k !== 'host') headers[k] = v;
  try {
    const r = await mf.dispatchFetch('http://127.0.0.1' + (req.url || '/'), { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined, redirect: 'manual' });
    const h = {}; r.headers.forEach((v, k) => { if (k !== 'set-cookie') h[k] = v; });
    const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : [];
    if (sc.length) h['set-cookie'] = sc;
    res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { res.writeHead(500); res.end('ERR ' + String(e).slice(0, 200)); }
}).listen(PORT, '127.0.0.1', () => console.log('READY ' + PORT));
