// Renders sample drawers with known sizes (the ground truth for the benchmark).
// usage: node scripts/render.mjs <outDir>
import { spawn } from 'node:child_process';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
const root = path.resolve(import.meta.dirname, '..'), out = path.resolve(process.argv[2] ?? 'bench'); fs.mkdirSync(out, { recursive: true });
const srv = http.createServer((q, r) => { const f = path.join(root, decodeURI(q.url.split('?')[0])); if (!f.startsWith(root) || !fs.existsSync(f)) return r.writeHead(404).end(); r.writeHead(200, { 'content-type': f.endsWith('.html') ? 'text/html' : 'text/javascript' }); r.end(fs.readFileSync(f)); }).listen(4555);
const chrome = spawn(process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--remote-debugging-port=9444', '--user-data-dir=' + fs.mkdtempSync(os.tmpdir() + '/ll-'), '--enable-unsafe-swiftshader', 'http://localhost:4555/scripts/render.html'], { stdio: 'ignore' });
let ws; for (let i = 0; i < 60 && !ws; i++) { await new Promise(r => setTimeout(r, 500)); try { ws = (await (await fetch('http://127.0.0.1:9444/json')).json()).find(t => t.type === 'page')?.webSocketDebuggerUrl; } catch { /* starting */ } }
const sock = new WebSocket(ws); await new Promise(r => (sock.onopen = r)); let n = 0; const wait = new Map();
sock.onmessage = e => { const m = JSON.parse(e.data); wait.get(m.id)?.(m); };
const ev = x => new Promise(r => { const id = ++n; wait.set(id, m => r(m.result?.result?.value ?? m)); sock.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression: x, returnByValue: true, awaitPromise: true } })); });
for (let i = 0; (await ev('window.ready')) !== 1; i++) { if (i > 60) { chrome.kill(); throw new Error('render page never became ready'); } await new Promise(r => setTimeout(r, 300)); }

const COL = { milk: '#dfe8e0', red: '#c8402f', blue: '#3a78b5', green: '#7aa34a', yellow: '#e5b530', pink: '#e08a94', grey: '#8d9396', navy: '#2d3f63', clear: '#dfe9ec', teal: '#2f8f88', orange: '#dd7a2b' };
let sd = 7; const rnd = () => ((sd = (sd * 48271) % 2147483647) / 2147483647);
const SHAPES = [[24, 17, 3], [20, 14, 2.5], [16.5, 11.5, 2], [18, 18, 3], [14.5, 14.5, 2.5], [16, 16, 8], [12.5, 12.5, 6.25], [10, 10, 5], [21, 21, 10.5], [13, 9, 1.6], [28, 12, 2]];
function scene(seed, nPair, nLid, nTub, extra) {
  sd = seed * 7919 + 13; const pool = [...SHAPES].sort(() => rnd() - .5), cs = Object.values(COL), items = []; const pick = () => cs[Math.floor(rnd() * cs.length)];
  pool.slice(0, nPair).forEach((s, i) => { const k = 'P' + i; items.push({ id: k + 'L', pair: k, kind: 'lid', w: s[0], h: s[1], r: s[2], c: pick() }, { id: k + 'T', pair: k, kind: 'tub', w: s[0] - .3, h: s[1] - .3, r: s[2], d: 4 + rnd() * 4, c: pick(), o: rnd() < .3 ? .6 : 1 }); });
  pool.slice(nPair, nPair + nLid).forEach((s, i) => items.push({ id: 'XL' + i, kind: 'lid', w: s[0], h: s[1], r: s[2], c: pick() }));
  pool.slice(nPair + nLid, nPair + nLid + nTub).forEach((s, i) => items.push({ id: 'XT' + i, kind: 'tub', w: s[0], h: s[1], r: s[2], d: 5, c: pick() }));
  const placed = []; const card = { w: 8.56, h: 5.4 };
  for (const o of [...items, card].sort((a, b) => Math.hypot(b.w, b.h) - Math.hypot(a.w, a.h))) { const rad = Math.hypot(o.w, o.h) / 2 * (o.r >= o.w / 2 - .2 ? .74 : .93); for (let t = 0; t < 20000; t++) { const x = (rnd() - .5) * (128 - 2 * rad), y = (rnd() - .5) * (92 - 2 * rad); if (placed.every(p => Math.hypot(p.x - x, p.y - y) > p.rad + rad + 1.2)) { Object.assign(o, { x, y, a: rnd() * Math.PI * 2, rad }); placed.push(o); break; } } if (o.x === undefined) return scene(seed + 1000, nPair, nLid, nTub, extra); }
  return { seed, items, card, ...extra };
}
const specs = { wood: scene(3, 5, 1, 1, { floor: 'wood', tilt: 5, roll: -3 }), lino: scene(11, 4, 2, 1, { floor: 'lino', tilt: 9, roll: 4 }), tile: scene(21, 5, 1, 0, { floor: 'tile', tilt: 14, roll: 0 }), straight: scene(31, 4, 1, 2, { floor: 'lino', tilt: 0 }), slanted: scene(41, 4, 1, 1, { floor: 'wood', tilt: 20, roll: 6 }), ...Object.fromEntries([61,62,63,64,65,66,67,68].map((n,i)=>['x'+n,scene(n,3+i%4,1+i%2,1,{floor:['wood','lino','tile','plain'][i%4],tilt:(i*5)%17,roll:(i*3)%9-4})])), plain: scene(51, 5, 0, 1, { floor: 'plain', tilt: 4, roll: 7 }) };
// Never used while tuning measure.py.
const heldout = Object.fromEntries([171, 172, 173, 174, 175, 176].map((n, i) => ['h' + n, scene(n, 4 + (i % 3), 1 + (i % 2), 1, { floor: ['lino', 'wood', 'plain', 'tile'][i % 4], tilt: [3, 8, 12, 5, 16, 10][i], roll: [4, -3, 0, 6, -5, 2][i] })]));
// The three sample drawers on the site.
const shop = { kitchen: scene(204, 5, 2, 1, { floor: 'lino', tilt: 6, roll: 3 }), cabin: scene(212, 4, 1, 2, { floor: 'wood', tilt: 11, roll: -4 }), hallway: scene(223, 6, 1, 1, { floor: 'tile', tilt: 8, roll: 2 }) };
const patio = { patio: scene(236, 5, 1, 1, { floor: 'terra', tilt: 7, roll: 3 }) };
const which = { heldout, shop, patio }[process.argv[3]] ?? specs;
for (const [name, s] of Object.entries(which)) { const r = await ev(`make(${JSON.stringify(s)})`); if (!r.jpg) { console.log(JSON.stringify(r).slice(0, 500)); break; } fs.writeFileSync(`${out}/${name}.jpg`, Buffer.from(r.jpg.split(',')[1], 'base64')); fs.writeFileSync(`${out}/${name}.json`, JSON.stringify(r.truth, null, 1)); console.log(name, r.truth.length); }
chrome.kill(); srv.close(); process.exit(0);
