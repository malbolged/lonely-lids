'use node';

// The two slow steps: Gemini looks at the photo, then a Daytona sandbox measures it.
import { Daytona } from '@daytona/sdk';
import * as Sentry from '@sentry/node';
import { v } from 'convex/values';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { internalAction } from './_generated/server';
import { settle, type Kind } from './match';
import MEASURE from './measurePy';

// Each model has its own free daily allowance, so a longer list keeps the party going.
const SPOTTERS = ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-4-hydrogen'];
const JUDGES = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.6-flash'];
const WRITERS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.5-flash'];

if (process.env.SENTRY_DSN) Sentry.init({ dsn: process.env.SENTRY_DSN, environment: process.env.SENTRY_ENVIRONMENT ?? 'dev', tracesSampleRate: 1 });

type Seen = { key: string; kind: 'lid' | 'tub' | 'card'; name: string; hex: string; round: boolean; depth?: string; open?: boolean; box: number[]; corners?: number[][] };
class Friendly extends Error {}

const SPOT = `This photo shows food containers and their lids spread out on a floor or table, seen from above.
List EVERY separate container and EVERY separate lid, including clear or see-through ones. Do not skip any and do not list anything twice.
Telling the two apart matters most. Judge each thing by its height, not its colour or size:
- "lid": thin and flat on the floor, about 1 cm. Usually a raised lip or groove runs all the way round just inside its edge, at an even width. Only a thin sliver of shadow.
- "tub": a bowl or box standing several cm tall, either upside down with its smooth base facing the camera, or the right way up so you look down into it. You can see its side wall, outside or inside, on at least one side, and it throws a wider shadow.
- "card": a bank card or similar standard plastic card, if there is one.
Ignore everything else. For each thing return:
{"kind":"lid|tub|card","name":"2 to 4 plain words, colour first, like 'yellow long lid'","hex":"#rrggbb main colour, or the rim's colour when the rim is coloured and the middle is white or clear","round":true if its rim is a circle (seen at an angle it may look slightly oval), false if it has corners,
"depth":"shallow|medium|deep" for tubs only (under 5 cm, 5 to 9 cm, over 9 cm),
"open":true for tubs only, when the tub stands the right way up and you look down into it; false when it lies upside down and you see its base,
"box_2d":[ymin,xmin,ymax,xmax] tight around the whole thing without its shadow, 0 to 1000,
"corners":[[y,x],[y,x],[y,x],[y,x]] the four rim corners going round, 0 to 1000, only when not round}
Return only a JSON array. Return [] if there are no containers or lids.`;

const SECOND_LOOK = (n: number) => `This sheet shows ${n} numbered close-ups, all cut from one photo of kitchen containers lying on a floor, seen from above. Each number is either a flat lid or a tub. A tub may lie upside down or stand open, the right way up.
Judge height, not colour or size. Look at each one carefully:
- lid: flat on the floor. A raised lip or groove follows the edge at the SAME width on every side. Almost no shadow.
- tub: stands several cm tall. A side wall is visible and is WIDER on one side than the other, so the flat base sits off centre inside the rim. If it stands open you look down into a hollow with a floor well below the rim. Wider shadow on the side away from the light.
Return only a JSON array with exactly ${n} entries in order, like [{"n":1,"why":"at most 8 words","kind":"tub"}].`;

async function ask(model: string, parts: object[], level: string, signal: AbortSignal): Promise<string> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY! },
    body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: 'application/json', thinkingConfig: { thinkingLevel: level } } }),
    signal,
  });
  const body = (await res.json()) as { candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] } }[]; error?: { message?: string } };
  const text = body.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? '').join('');
  if (!res.ok || !text) throw new Error(`${model}: ${res.status} ${body.error?.message?.slice(0, 160) ?? 'empty answer'}`);
  return text;
}

// Ask the first model. If it errors, or is still thinking after `patience`, start the next one too
// and take whichever gives a usable answer first.
function gemini<T>(models: string[], parts: object[], level: string, read: (text: string) => T, patience = 11_000, limit = 90_000): Promise<{ value: T; model: string }> {
  return new Promise((resolve, reject) => {
    const stop = new AbortController();
    const errors: string[] = [];
    let next = 0;
    let timer: ReturnType<typeof setTimeout>;
    setTimeout(() => {
      clearTimeout(timer);
      stop.abort();
      reject(new Error(`Gemini: nothing within ${limit / 1000}s. ${errors.join(' | ')}`));
    }, limit);
    const start = () => {
      clearTimeout(timer);
      const model = models[next++];
      if (!model) return;
      timer = setTimeout(start, patience);
      ask(model, parts, level, AbortSignal.any([stop.signal, AbortSignal.timeout(60_000)]))
        .then((text) => {
          const value = read(text);
          clearTimeout(timer);
          resolve({ value, model });
          stop.abort();
        })
        .catch((e: Error) => {
          if (stop.signal.aborted) return;
          console.warn(e.message);
          errors.push(e.message);
          if (errors.length === models.length) reject(new Error(`Gemini: ${errors.join(' | ')}`));
          else start();
        });
    };
    start();
  });
}

const clamp = (n: unknown) => Math.min(1, Math.max(0, Number(n) / 1000));

function readItems(text: string): Seen[] {
  const raw = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)) as Record<string, unknown>[];
  const out: Seen[] = [];
  const kinds = ['lid', 'tub', 'card'];
  for (const r of raw) {
    const kind = r.kind as Seen['kind'];
    const b = r.box_2d as number[];
    if (!kinds.includes(kind) || !Array.isArray(b) || b.length !== 4 || b.some((n) => !Number.isFinite(Number(n)))) continue;
    const box = [clamp(b[1]), clamp(b[0]), clamp(b[3]), clamp(b[2])];
    if (box[2] - box[0] < 0.01 || box[3] - box[1] < 0.01) continue;
    const c = r.corners as number[][] | undefined;
    const corners = Array.isArray(c) && c.length === 4 && c.every((p) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(Number(n)))) ? c.map((p) => [clamp(p[1]), clamp(p[0])]) : undefined;
    out.push({
      key: `t${out.length + 1}`,
      kind,
      name: String(r.name ?? kind).slice(0, 40),
      hex: /^#[0-9a-f]{6}$/i.test(String(r.hex)) ? String(r.hex) : '#9aa39a',
      round: r.round === true,
      ...(kind === 'tub' ? { depth: ['shallow', 'medium', 'deep'].includes(String(r.depth)) ? String(r.depth) : 'medium', open: r.open === true } : {}),
      box,
      ...(corners ? { corners } : {}),
    });
    if (out.length >= 40) break;
  }
  return out;
}

type Measured = {
  tiltDeg: number;
  hasCard: boolean;
  items: { id: string; kind: Seen['kind']; round: boolean; guessed: boolean; w: number; h: number; outline: number[][] }[];
  costs: { a: string; b: string; cost: number }[];
};

const boot = (timeout: number) => new Daytona({ apiKey: process.env.DAYTONA_API_KEY }).v0.create({ language: 'python', ephemeral: true, autoStopInterval: 3, networkBlockAll: true }, { timeout });
// A box is normally up in seconds. If one hangs, or too many are open at once, wait a moment and ask again.
const openBox = () => boot(20).catch(() => new Promise((r) => setTimeout(r, 4000)).then(() => boot(40)));
type Box = Awaited<ReturnType<typeof openBox>>;

async function measure(box: Box, items: Seen[]): Promise<Measured> {
  await box.fs.uploadFile(Buffer.from(JSON.stringify(items.map((i) => ({ ...i, id: i.key })))), 'items.json');
  const r = await box.process.executeCommand('python measure.py photo.jpg items.json', undefined, undefined, 90);
  if (r.exitCode !== 0) throw new Error(`measure.py exited ${r.exitCode}: ${r.result.slice(-600)}`);
  return JSON.parse(r.result.trim().split('\n').pop()!) as Measured;
}

// Show the model enlarged cut-outs and ask again what is a lid and what is a tub.
// Where the two looks disagree, the measurements settle it.
async function secondLook(box: Box, items: Seen[], costs: Measured['costs']): Promise<Seen[]> {
  const things = items.filter((i) => i.kind !== 'card');
  try {
    const jpg = await box.fs.downloadFile('sheet.jpg');
    const { value } = await gemini(JUDGES, [{ inline_data: { mime_type: 'image/jpeg', data: Buffer.from(jpg).toString('base64') } }, { text: SECOND_LOOK(things.length) }], 'MEDIUM', (text) => {
      const out = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)) as { n: number; kind: string }[];
      if (out.length !== things.length) throw new Error(`second look: ${out.length} answers for ${things.length} things`);
      return new Map(out.map((o) => [things[o.n - 1]?.key, o.kind]));
    }, 7_000, 18_000);
    const disputed = things.filter((i) => ['lid', 'tub'].includes(value.get(i.key) ?? '') && value.get(i.key) !== i.kind).map((i) => i.key);
    const settled = settle(new Map(items.map((i) => [i.key, i.kind as Kind])), disputed, costs);
    console.log(`second look disputed ${disputed.length}, changed ${items.filter((i) => settled.get(i.key) !== i.kind).length}`);
    return items.map((i) => {
      const kind = settled.get(i.key)!;
      if (kind === i.kind) return i;
      const { depth: _d, open: _o, ...rest } = i;
      return { ...rest, kind, name: i.name.replace(/\b(lid|tub|container|bowl|box|cover)\b/i, kind), ...(kind === 'tub' ? { depth: 'medium' } : {}) };
    });
  } catch (e) {
    console.warn(String(e)); // the first look still stands
    return items;
  }
}

// Two things in the photo can only be a lid and its tub, whatever the model calls them.
function oneOfEach(items: Seen[]): Seen[] {
  const [a, b, ...more] = items.filter((i) => i.kind !== 'card');
  if (!b || more.length || a.kind !== b.kind) return items;
  const kind = a.kind === 'lid' ? 'tub' : 'lid';
  return items.map((i) => {
    if (i !== a) return i;
    const { depth: _d, open: _o, ...rest } = i;
    return { ...rest, kind, name: i.name.replace(/\b(lid|tub|container|bowl|box|cover|base)\b/i, kind), ...(kind === 'tub' ? { depth: 'medium' } : {}) };
  });
}

async function report(e: unknown, extra: Record<string, unknown>) {
  console.error(e);
  Sentry.captureException(e, { extra });
  await Sentry.flush(2000);
}

export const run = internalAction({
  args: { drawer: v.id('drawers') },
  handler: async (ctx, { drawer }) => {
    const d = await ctx.runQuery(internal.drawers.input, { drawer });
    if (!d || d.status !== 'spotting') return;
    let stage = 'photo';
    try {
      let photo: Buffer;
      if (d.photo) {
        const blob = await ctx.storage.get(d.photo);
        if (!blob) throw new Friendly('The photo went missing. Try again.');
        photo = Buffer.from(await blob.arrayBuffer());
      } else {
        const res = await fetch(`${process.env.CONVEX_SITE_URL}/samples/${d.sample}.jpg`);
        if (!res.ok) throw new Friendly('That sample is not on the shelf.');
        photo = Buffer.from(await res.arrayBuffer());
      }

      stage = 'spotting';
      const opening = openBox(); // boots while the model is looking
      opening.catch(() => undefined);
      try {
        let t = Date.now();
        let items: Seen[];
        let model: string;
        if (d.saw) {
          ({ items, model } = d.saw);
        } else {
          const look = (models: string[], patience?: number, limit?: number) => gemini(models, [{ inline_data: { mime_type: 'image/jpeg', data: photo.toString('base64') } }, { text: SPOT }], 'LOW', readItems, patience, limit);
          let a = await look(SPOTTERS);
          // Seeing next to nothing is usually the small model blinking, so ask a bigger one before giving up.
          if (a.value.filter((i) => i.kind !== 'card').length < 2) a = await look(SPOTTERS.slice(1), 6_000, 20_000).catch(() => a);
          items = oneOfEach(a.value);
          model = a.model;
        }
        const things = items.filter((i) => i.kind !== 'card');
        if (things.length < 2) throw new Friendly('I need at least one lid and one tub in the photo. Spread them out so none overlap.');
        await ctx.runMutation(internal.drawers.spotted, { drawer, model, ms: Date.now() - t, items });

        stage = 'measuring';
        t = Date.now();
        const box = await opening;
        await Promise.all([box.fs.uploadFile(photo, 'photo.jpg'), box.fs.uploadFile(Buffer.from(MEASURE), 'measure.py')]);
        let m = await measure(box, items);
        console.log(`first measurement after ${Date.now() - t} ms`);
        if (!d.saw) {
          const again = oneOfEach(await secondLook(box, items, m.costs));
          if (again.some((i, n) => i.kind !== items[n].kind)) m = await measure(box, again); // tubs are measured differently
          items = again;
        }
        const guessed = m.items.filter((i) => i.guessed).length;
        if (guessed > m.items.length / 2) {
          Sentry.captureMessage('Outline tracer struggled', { level: 'warning', extra: { drawer, guessed, of: m.items.length, tilt: m.tiltDeg } });
        }
        await ctx.runMutation(internal.drawers.measured, {
          drawer, ms: Date.now() - t, tiltDeg: m.tiltDeg, hasCard: m.hasCard, costs: m.costs,
          items: m.items.map((i) => ({ ...i, name: items.find((x) => x.key === i.id)!.name })),
          saw: items,
        });
      } finally {
        await opening.then((b) => b.delete()).catch(() => undefined);
      }
      await Sentry.flush(1000);
    } catch (e) {
      if (!(e instanceof Friendly)) await report(e, { drawer, stage });
      const why = e instanceof Friendly ? e.message : stage === 'spotting' ? 'The spotter is worn out right now. Try again in a minute, or open a sample drawer.' : 'The measuring tape snapped. Try again.';
      await ctx.runMutation(internal.drawers.failed, { drawer, error: why });
    }
  },
});

export const writeAds = internalAction({
  args: { drawer: v.id('drawers'), keys: v.array(v.string()) },
  handler: async (ctx, a) => {
    const { hasCard, items } = await ctx.runQuery(internal.drawers.singles, a);
    if (!items.length) return;
    const size = (i: (typeof items)[number]) => (!hasCard || !i.w || !i.h ? '' : i.round ? `${i.w.toFixed(1)} cm across` : `${i.w.toFixed(1)} by ${i.h.toFixed(1)} cm`);
    let ads: { item: string; headline: string; body: string }[] = [];
    try {
      const facts = items.map((i) => ({ id: i.key, what: i.name, is: i.kind, shape: i.round ? 'round' : 'has corners', size: size(i) || 'unknown' }));
      const r = await gemini(WRITERS, [{ text: `These food containers and lids have no partner. Write each one a lonely-hearts newspaper ad in its own voice, seeking its missing half (a lid seeks a tub, a tub seeks a lid).
Dry, specific and deadpan, like a 1970s small-town paper where everyone knows everyone. Each ad needs one odd, believable detail from a life in a kitchen drawer (what it once held, who borrowed its partner, what the dishwasher did). Family friendly. Never state measurements or colours in numbers or lists, they are printed underneath. No clichés about "the one", no emoji, no exclamation marks, no brand names. Do not start two ads the same way.
headline: at most 5 words. body: at most 26 words.
Return only a JSON array of {"id","headline","body"}.
${JSON.stringify(facts)}` }], 'LOW', (text) => JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1)) as { id: string; headline: string; body: string }[]);
      const out = r.value;
      ads = out.filter((o) => a.keys.includes(o.id) && o.headline && o.body).map((o) => ({ item: o.id, headline: String(o.headline).slice(0, 60), body: String(o.body).slice(0, 260) }));
    } catch (e) {
      await report(e, { drawer: a.drawer, stage: 'ads' });
    }
    // Anything the writer missed still gets a plain ad.
    for (const i of items) {
      if (ads.some((x) => x.item === i.key)) continue;
      const other = i.kind === 'lid' ? 'tub' : 'lid';
      ads.push({ item: i.key, headline: `${i.name}, single`, body: `Seeks ${other}. ${size(i) || (i.round ? 'Round' : 'Cornered')}. Been in the drawer a while.` });
    }
    await ctx.runMutation(internal.drawers.saveAds, { drawer: a.drawer as Id<'drawers'>, ads });
  },
});

// Is the stock sandbox still carrying the tools measure.py needs? npx convex run look:checkSandbox
export const checkSandbox = internalAction({
  args: {},
  handler: async () => {
    const t = Date.now();
    const box = await new Daytona({ apiKey: process.env.DAYTONA_API_KEY }).v0.create({ language: 'python', ephemeral: true, autoStopInterval: 3 }, { timeout: 60 });
    const up = Date.now() - t;
    try {
      const r = await box.process.executeCommand('python -c "import cv2, scipy, numpy, sys; print(cv2.__version__, scipy.__version__, numpy.__version__, sys.version.split()[0])"', undefined, undefined, 60);
      return { up, total: Date.now() - t, exit: r.exitCode, out: r.result.slice(-500) };
    } finally {
      await box.delete();
    }
  },
});

