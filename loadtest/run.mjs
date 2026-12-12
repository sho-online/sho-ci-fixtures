// Sho load test on windows-latest. Server numbers + real browser numbers, written to results.json.
import { spawn } from 'node:child_process';
import { writeFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer';

const here = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'http://127.0.0.1:8788';
const out = { when: new Date().toISOString(), platform: process.platform, node: process.version, db_bytes: 0 };
const dbFile = (function find(d) {
  for (const f of readdirSync(d)) {
    const p = path.join(d, f);
    if (statSync(p).isDirectory()) { const r = find(p); if (r) return r; }
    else if (f.endsWith('.sqlite') && !f.startsWith('metadata')) return p;
  }
  return null;
})(path.join(here, 'data'));
if (dbFile) out.db_bytes = statSync(dbFile).size;

const srv = spawn(process.execPath, [path.join(here, 'serve.mjs')], { env: { ...process.env }, stdio: ['ignore', 'pipe', 'pipe'] });
await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('server did not start')), 90000);
  srv.stdout.on('data', d => { if (String(d).includes('READY')) { clearTimeout(t); res(); } });
  srv.stderr.on('data', d => process.stderr.write('[srv] ' + d));
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const login = async () => {
  const r = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '01000000001', password: 'secret1' }) });
  const sc = r.headers.getSetCookie ? r.headers.getSetCookie()[0] : r.headers.get('set-cookie');
  return sc.split(';')[0];
};
const ck = await login();
async function api(p, body, method = 'POST') {
  const t = Date.now();
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', cookie: ck }, body: body ? JSON.stringify(body) : undefined });
  const txt = await r.text();
  return { ms: Date.now() - t, status: r.status, bytes: txt.length, body: txt };
}
out.server = {};
out.server.bootstrap_cold = await api('/api/bootstrap', null, 'GET');
out.server.bootstrap_warm = await api('/api/bootstrap', null, 'GET');
out.server.screen_nums_cold = await api('/api/screen-nums', null, 'GET');
out.server.screen_nums_warm = await api('/api/screen-nums', null, 'GET');
out.server.report_sql = await api('/api/report-sql?from=' + (Date.now() - 30 * 864e5) + '&to=' + Date.now(), null, 'GET');
const pj = JSON.parse((await api('/api/bootstrap', null, 'GET')).body);
const prod = (pj.state.products || [])[0];
out.server.sale = await api('/api/sales', { lines: [{ productId: prod.id, qty: 1, expectPrice: prod.price }], customer: 'زبون نقدي', method: 'cash', ref: 'ci-' + Date.now() });
out.server.screen_nums_after_sale = await api('/api/screen-nums', null, 'GET');
for (const k of Object.keys(out.server)) { const v = out.server[k]; out.server[k] = { ms: v.ms, status: v.status, bytes: v.bytes }; }

// browser
const browser = await puppeteer.launch({ headless: 'new', args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 900 });
await page.setCookie({ name: ck.split('=')[0], value: ck.split('=').slice(1).join('='), url: BASE });
const calls = [];
let on = false;
page.on('response', async r => { const u = r.url(); if (!on || !u.includes('/api/')) return; let b = 0; try { b = (await r.buffer()).length; } catch { } calls.push({ p: u.replace(BASE, '').split('?')[0], s: r.status(), b }); });
const measureOpen = async () => {
  on = true;
  const t0 = Date.now();
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  let first = null, settled = null, cash = null;
  for (let i = 0; i < 600; i++) {
    const st = await page.evaluate(() => { const t = document.body.innerText; const d = t.match(/دخل النهارده[\s\S]{0,90}/); const c = t.match(/رصيد الخزنة[\s\S]{0,45}/); return { d: d && d[0], c: c && c[0] }; });
    const dayNum = st.d && /\d{1,3}[,\d]*\.\d\d/.test(st.d);
    const cashNum = st.c && /-?\d{1,3}[,\d]*\.\d\d/.test(st.c);
    if (dayNum && first === null) first = Date.now() - t0;
    if (dayNum && cashNum) { settled = Date.now() - t0; cash = st.c.replace(/\s+/g, ' '); break; }
    await sleep(100);
  }
  return { first_number_ms: first, settled_ms: settled, cash_tile: cash };
};
out.browser_cold_open = await measureOpen();
out.browser_calls_cold = calls.splice(0);
out.browser_warm_open = await measureOpen();
out.browser_calls_warm = calls.splice(0);
// sale from another session while the app is open, then how long until the tile moves
const before = await page.evaluate(() => { const t = document.body.innerText; const d = t.match(/دخل النهارده[\s\S]{0,90}/); return d && d[0]; });
const tSale = Date.now();
await api('/api/sales', { lines: [{ productId: prod.id, qty: 1, expectPrice: prod.price }], customer: 'زبون نقدي', method: 'cash', ref: 'ci2-' + Date.now() });
let refresh = null;
for (let i = 0; i < 600; i++) {
  const now = await page.evaluate(() => { const t = document.body.innerText; const d = t.match(/دخل النهارده[\s\S]{0,90}/); return d && d[0]; });
  if (now && now !== before) { refresh = Date.now() - tSale; break; }
  await sleep(100);
}
out.sale_to_screen_refresh_ms = refresh;
out.browser_calls_after_sale = calls.splice(0);
// report screen
const click = async (label) => page.evaluate((l) => { const els = [...document.querySelectorAll('button,a,div')].filter(e => e.innerText && e.innerText.trim() === l); if (!els.length) return false; els[els.length - 1].click(); return true; }, label);
const tRep = Date.now();
await click('المزيد'); await sleep(1200);
const opened = await click('التقارير');
let repReady = null;
for (let i = 0; i < 400; i++) {
  const ok = await page.evaluate(() => !document.body.innerText.includes('بنجهّز'));
  if (ok) { repReady = Date.now() - tRep; break; }
  await sleep(100);
}
out.report_screen = { clicked: opened, ready_ms: repReady, text_head: (await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 400))) };
await page.screenshot({ path: path.join(here, 'report.png'), fullPage: false });
await browser.close();
srv.kill();
writeFileSync(path.join(here, 'results.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
