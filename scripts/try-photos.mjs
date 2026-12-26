// Sends real photos through the dev app in parallel and draws what it saw. usage: node scripts/try-photos.mjs <outDir> <photo.jpg>...
import fs from 'node:fs'; import path from 'node:path'; import { ConvexHttpClient } from 'convex/browser'; import { anyApi as api } from 'convex/server';
const url = process.env.CONVEX_URL ?? fs.readFileSync(new URL('../.env.local', import.meta.url), 'utf8').match(/VITE_CONVEX_URL=(\S+)/)[1]; const c = new ConvexHttpClient(url); const [out, ...files] = process.argv.slice(2);
const dims = b => { for (let i = 2; i < b.length;) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; if (m >= 0xc0 && m <= 0xc3) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + b.readUInt16BE(i + 2); } };
const again = async (fn, n = 4) => { try { return await fn(); } catch (e) { if (n < 2) throw e; await new Promise(r => setTimeout(r, 800)); return again(fn, n - 1); } };
await Promise.all(files.map(async f => {
  const n = path.basename(f, '.jpg'), b = fs.readFileSync(f), [w, h] = dims(b); const up = await again(async () => (await fetch(await c.mutation(api.drawers.uploadUrl), { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: b })).json());
  const slug = await c.mutation(api.drawers.open, { visitor: 'real-' + Date.now() + n, aspect: w / h, photo: up.storageId }); let d; const t = Date.now(); do { await new Promise(r => setTimeout(r, 1200)); d = await c.query(api.drawers.get, { slug }).catch(() => d ?? { status: 'waiting' }); } while (!['done', 'failed'].includes(d.status) && Date.now() - t < 100000);
  fs.writeFileSync(`${out}/${n}.json`, JSON.stringify({ w, h, ...d })); const nm = k => d.items.find(i => i.key === k)?.name;
  console.log(`== ${n} ${w}x${h} ${d.status} ${d.error ?? ''} ${((Date.now() - t) / 1000).toFixed(0)}s tilt ${d.tiltDeg}\n` + d.items.map(i => `   ${i.key} ${i.kind} "${i.name}" round=${i.round} ${i.w}x${i.h}${i.guessed ? ' (guessed outline)' : ''}`).join('\n') + '\n   pairs: ' + (d.pairs.map(p => `${nm(p.lid)} + ${nm(p.tub)} ${p.cost}${p.close ? ' maybe' : ''}`).join('; ') || 'none'));
}));
