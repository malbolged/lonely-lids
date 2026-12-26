// Sends rendered drawers through the live app and scores the answers. usage: node scripts/e2e.mjs <dir> [names...]
import fs from 'node:fs'; import { ConvexHttpClient } from 'convex/browser'; import { anyApi as api } from 'convex/server';
const env = Object.fromEntries(fs.readFileSync('.env.local', 'utf8').split('\n').filter(l => /^\w+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).split(' #')[0].trim()]));
const c = new ConvexHttpClient(process.env.CONVEX_URL ?? env.VITE_CONVEX_URL); const dir = process.argv[2]; const names = process.argv.slice(3).length ? process.argv.slice(3) : fs.readdirSync(dir).filter(f => f.endsWith('.jpg')).map(f => f.slice(0, -4));
const iou = (a, b) => { const x = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])), y = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1])); return x * y / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - x * y); };
const tot = { right: 0, wrong: 0, wrongSure: 0, possible: 0, seen: 0, things: 0 };
for (const n of names) {
  const truth = JSON.parse(fs.readFileSync(`${dir}/${n}.json`)).map(t => ({ ...t, n: [t.box[0] / 1600, t.box[1] / 1200, t.box[2] / 1600, t.box[3] / 1200] }));
  const up = await fetch(await c.mutation(api.drawers.uploadUrl), { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: fs.readFileSync(`${dir}/${n}.jpg`) }); const { storageId } = await up.json();
  const slug = await c.mutation(api.drawers.open, { visitor: 'e2e-' + Date.now(), aspect: 4 / 3, photo: storageId }); let d; const t0 = Date.now();
  do { await new Promise(r => setTimeout(r, 1500)); d = await c.query(api.drawers.get, { slug }); } while (!['done', 'failed'].includes(d.status) && Date.now() - t0 < 300000);
  if (d.status !== 'done') { console.log(n, d.status, d.error); continue; }
  const who = k => { const i = d.items.find(x => x.key === k); const b = truth.reduce((m, t) => iou(i.box, t.n) > iou(i.box, m.n) ? t : m); return iou(i.box, b.n) > .4 ? b : null; };
  let r = 0, w = 0; for (const p of d.pairs) { const a = who(p.lid), b = who(p.tub); if (a?.pair && a.pair === b?.pair) r++; else { w++; if (!p.close) tot.wrongSure++; console.log('  wrong', p.lid, a?.id, p.tub, b?.id, p.cost, p.close); } }
  const swapped = d.items.filter(i => who(i.key) && who(i.key).kind !== i.kind).length; const want = new Set(truth.map(t => t.pair).filter(Boolean)).size; const seen = new Set(d.items.map(i => who(i.key)?.id ?? null).filter(x => x !== null)).size;
  tot.right += r; tot.wrong += w; tot.possible += want; tot.seen += seen; tot.things += truth.length;
  console.log(`${n} ${slug}: ${r}/${want} right, ${w} wrong | spotted ${seen}/${truth.length} (${swapped} lid/tub mixed up) by ${d.model} in ${(d.spotMs / 1000).toFixed(1)}s, measured in ${(d.measureMs / 1000).toFixed(1)}s, tilt ${d.tiltDeg}, card ${d.hasCard}`);
}
console.log(tot);
