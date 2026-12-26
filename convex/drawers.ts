import { ConvexError, v } from 'convex/values';
import { internal } from './_generated/api';
import type { Doc, Id } from './_generated/dataModel';
import { internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from './_generated/server';
import { SURE_COST, lidToTub, solve } from './match';
import { itemFields, kind, point } from './schema';

const PER_VISITOR = 12; // photos per browser per day
const PER_DAY = 200; // photos for everyone per day: the AI and sandbox allowances are finite
const DAY = 24 * 60 * 60 * 1000;

const bySlug = (ctx: QueryCtx, slug: string) =>
  ctx.db.query('drawers').withIndex('by_slug', (q) => q.eq('slug', slug)).unique();
const today = () => new Date().toISOString().slice(0, 10);

export const uploadUrl = mutation({ args: {}, handler: (ctx) => ctx.storage.generateUploadUrl() });

export const open = mutation({
  args: { visitor: v.string(), aspect: v.number(), photo: v.optional(v.id('_storage')), sample: v.optional(v.string()) },
  handler: async (ctx, a) => {
    if (!!a.photo === !!a.sample) throw new ConvexError('Send a photo or pick a sample.');
    if (a.sample && !/^[a-z]{2,20}$/.test(a.sample)) throw new ConvexError('No such sample.');
    if (a.visitor.length > 64 || !(a.aspect > 0.2 && a.aspect < 5)) throw new ConvexError('That photo is an odd shape.');
    if (a.photo) {
      const file = await ctx.db.system.get(a.photo);
      if (!file || file.size > 6_000_000 || !file.contentType?.startsWith('image/')) throw new ConvexError('That is not a photo we can read.');
    }
    const mine = await ctx.db.query('drawers').withIndex('by_visitor', (q) => q.eq('visitor', a.visitor).gt('_creationTime', Date.now() - DAY)).take(PER_VISITOR);
    if (mine.length >= PER_VISITOR) throw new ConvexError('That is plenty of drawers for one day. Come back tomorrow.');
    const day = today();
    const used = await ctx.db.query('usage').withIndex('by_day', (q) => q.eq('day', day)).unique();
    if (used && used.runs >= PER_DAY) throw new ConvexError('The party is full today. Come back tomorrow.');
    if (used) await ctx.db.patch(used._id, { runs: used.runs + 1 });
    else await ctx.db.insert('usage', { day, runs: 1 });

    const slug = Array.from({ length: 10 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[Math.floor(Math.random() * 31)]).join('');
    const drawer = await ctx.db.insert('drawers', { slug, visitor: a.visitor, photo: a.photo, sample: a.sample, aspect: a.aspect, status: 'spotting' });
    await ctx.scheduler.runAfter(0, internal.look.run, { drawer });
    await ctx.scheduler.runAfter(5 * 60_000, internal.drawers.giveUp, { drawer });
    return slug;
  },
});

export const get = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => {
    const d = await bySlug(ctx, slug);
    if (!d) return null;
    const all = <T extends 'items' | 'pairs' | 'ads'>(t: T) =>
      ctx.db.query(t).withIndex('by_drawer', (q) => (q as unknown as { eq: (f: string, v: Id<'drawers'>) => never }).eq('drawer', d._id)).collect() as Promise<Doc<T>[]>;
    const [items, pairs, ads] = await Promise.all([all('items'), all('pairs'), all('ads')]);
    // Two singles of the same kind and the same size: one of them was probably mislabelled, so ask.
    const taken = new Set(pairs.filter((p) => p.verdict !== 'nope').flatMap((p) => [p.lid, p.tub]));
    const noped = new Set(pairs.filter((p) => p.verdict === 'nope').flatMap((p) => [`${p.lid}|${p.tub}`, `${p.tub}|${p.lid}`]));
    const kindOf = new Map(items.map((i) => [i.key, i.kind]));
    const asked = new Set<string>();
    const twins = d.status !== 'done' ? [] : (d.costs ?? [])
      .filter((c) => c.cost < SURE_COST && !taken.has(c.a) && !taken.has(c.b) && kindOf.get(c.a) === kindOf.get(c.b) && !noped.has(`${c.a}|${c.b}`))
      .sort((x, y) => x.cost - y.cost)
      .filter((c) => !asked.has(c.a) && !asked.has(c.b) && asked.add(c.a).add(c.b))
      .map(({ a, b }) => ({ a, b }));
    const { visitor: _v, costs: _c, photo, ...rest } = d;
    return { ...rest, photoUrl: photo ? await ctx.storage.getUrl(photo) : null, items, pairs: pairs.filter((p) => p.verdict !== 'nope'), twins, ads };
  },
});

export const input = internalQuery({
  args: { drawer: v.id('drawers') },
  handler: async (ctx, { drawer }) => {
    const d = await ctx.db.get(drawer);
    if (!d) return null;
    const saw = d.sample ? await ctx.db.query('sightings').withIndex('by_sample', (q) => q.eq('sample', d.sample!)).unique() : null;
    return { photo: d.photo, sample: d.sample, status: d.status, saw };
  },
});

export const spotted = internalMutation({
  args: { drawer: v.id('drawers'), model: v.string(), ms: v.number(), items: v.array(v.object(itemFields)) },
  handler: async (ctx, a) => {
    const d = await ctx.db.get(a.drawer);
    if (!d || d.status !== 'spotting') return;
    for (const i of a.items) await ctx.db.insert('items', { drawer: a.drawer, ...i });
    await ctx.db.patch(a.drawer, { status: 'measuring', model: a.model, spotMs: a.ms });
  },
});

export const measured = internalMutation({
  args: {
    drawer: v.id('drawers'),
    ms: v.number(),
    tiltDeg: v.number(),
    hasCard: v.boolean(),
    items: v.array(v.object({ id: v.string(), name: v.string(), kind, round: v.boolean(), guessed: v.boolean(), w: v.number(), h: v.number(), outline: v.array(point) })),
    costs: v.array(v.object({ a: v.string(), b: v.string(), cost: v.number() })),
    saw: v.array(v.object(itemFields)),
  },
  handler: async (ctx, a) => {
    const d = await ctx.db.get(a.drawer);
    if (!d || d.status !== 'measuring') return;
    const rows = await ctx.db.query('items').withIndex('by_drawer', (q) => q.eq('drawer', a.drawer)).collect();
    for (const r of rows) {
      const m = a.items.find((i) => i.id === r.key);
      if (m) await ctx.db.patch(r._id, { kind: m.kind, name: m.name, depth: m.kind === 'tub' ? (r.depth ?? 'medium') : undefined, round: m.round, guessed: m.guessed, w: m.w, h: m.h, outline: m.outline });
    }
    await ctx.db.patch(a.drawer, { status: 'done', measureMs: a.ms, tiltDeg: a.tiltDeg, hasCard: a.hasCard, costs: a.costs });
    if (d.sample && !(await ctx.db.query('sightings').withIndex('by_sample', (q) => q.eq('sample', d.sample!)).unique()))
      await ctx.db.insert('sightings', { sample: d.sample, model: d.model ?? '', items: a.saw });
    await rematch(ctx, a.drawer);
  },
});

// Work out the pairs again around what the person has already tried, then refresh the singles' ads.
async function rematch(ctx: MutationCtx, drawer: Id<'drawers'>) {
  const d = (await ctx.db.get(drawer))!;
  const pairs = await ctx.db.query('pairs').withIndex('by_drawer', (q) => q.eq('drawer', drawer)).collect();
  const banned = new Set(pairs.filter((p) => p.verdict === 'nope').map((p) => `${p.lid}|${p.tub}`));
  const fixed = pairs.filter((p) => p.verdict === 'fits');
  const items = await ctx.db.query('items').withIndex('by_drawer', (q) => q.eq('drawer', drawer)).collect();
  const kindOf = new Map(items.map((i) => [i.key, i.kind]));
  const costs = lidToTub(d.costs ?? [], kindOf);
  const want = solve(costs, banned, fixed);
  for (const p of pairs) {
    if (p.verdict) continue;
    const same = want.findIndex((w) => w.lid === p.lid && w.tub === p.tub);
    if (same < 0) await ctx.db.delete(p._id);
    else {
      await ctx.db.patch(p._id, { close: want[same].close });
      want.splice(same, 1);
    }
  }
  for (const w of want) await ctx.db.insert('pairs', { drawer, ...w });

  const now = await ctx.db.query('pairs').withIndex('by_drawer', (q) => q.eq('drawer', drawer)).collect();
  const taken = new Set(now.filter((p) => p.verdict !== 'nope').flatMap((p) => [p.lid, p.tub]));
  const ads = await ctx.db.query('ads').withIndex('by_drawer', (q) => q.eq('drawer', drawer)).collect();
  for (const ad of ads) if (taken.has(ad.item)) await ctx.db.delete(ad._id);
  const single = items.filter((i) => i.kind !== 'card' && !taken.has(i.key) && !ads.some((ad) => ad.item === i.key));
  if (single.length) await ctx.scheduler.runAfter(0, internal.look.writeAds, { drawer, keys: single.map((s) => s.key) });
}

export const verdict = mutation({
  args: { slug: v.string(), pair: v.id('pairs'), verdict: v.union(v.literal('fits'), v.literal('nope')) },
  handler: async (ctx, a) => {
    const d = await bySlug(ctx, a.slug);
    const p = await ctx.db.get(a.pair);
    if (!d || !p || p.drawer !== d._id) throw new ConvexError('That pair has already moved on.');
    await ctx.db.patch(p._id, { verdict: a.verdict });
    await rematch(ctx, d._id);
  },
});

// "That's not a tub, it's a lid." Flip it and pair everything up again.
export const flip = mutation({
  args: { slug: v.string(), item: v.id('items') },
  handler: async (ctx, a) => {
    const d = await bySlug(ctx, a.slug);
    const i = await ctx.db.get(a.item);
    if (!d || !i || i.drawer !== d._id || i.kind === 'card' || d.status !== 'done') throw new ConvexError('That one cannot be changed.');
    const next = i.kind === 'lid' ? 'tub' : 'lid';
    await ctx.db.patch(i._id, { kind: next, depth: next === 'tub' ? 'medium' : undefined, name: i.name.replace(/\b(lid|tub)\b/i, next) });
    for (const t of ['pairs', 'ads'] as const) {
      const rows = await ctx.db.query(t).withIndex('by_drawer', (q) => q.eq('drawer', d._id)).collect();
      for (const r of rows) if ('item' in r ? r.item === i.key : r.lid === i.key || r.tub === i.key) await ctx.db.delete(r._id);
    }
    await rematch(ctx, d._id);
  },
});

export const singles = internalQuery({
  args: { drawer: v.id('drawers'), keys: v.array(v.string()) },
  handler: async (ctx, a) => {
    const d = await ctx.db.get(a.drawer);
    const items = await ctx.db.query('items').withIndex('by_drawer', (q) => q.eq('drawer', a.drawer)).collect();
    return { hasCard: !!d?.hasCard, items: items.filter((i) => a.keys.includes(i.key)) };
  },
});

export const saveAds = internalMutation({
  args: { drawer: v.id('drawers'), ads: v.array(v.object({ item: v.string(), headline: v.string(), body: v.string() })) },
  handler: async (ctx, a) => {
    const d = await ctx.db.get(a.drawer);
    if (!d) return;
    const [items, pairs, have] = await Promise.all([
      ctx.db.query('items').withIndex('by_drawer', (q) => q.eq('drawer', a.drawer)).collect(),
      ctx.db.query('pairs').withIndex('by_drawer', (q) => q.eq('drawer', a.drawer)).collect(),
      ctx.db.query('ads').withIndex('by_drawer', (q) => q.eq('drawer', a.drawer)).collect(),
    ]);
    const taken = new Set(pairs.filter((p) => p.verdict !== 'nope').flatMap((p) => [p.lid, p.tub]));
    for (const ad of a.ads) {
      const i = items.find((x) => x.key === ad.item);
      if (!i || taken.has(i.key) || have.some((h) => h.item === i.key)) continue;
      // Square the outline up into a 0..1 box so it says nothing about the rest of the photo.
      const pts = (i.outline ?? []).map(([x, y]) => [x * d.aspect, y]);
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
      const s = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) || 1;
      await ctx.db.insert('ads', {
        drawer: a.drawer, item: i.key, kind: i.kind, name: i.name, hex: i.hex, round: i.round,
        shape: pts.map(([x, y]) => [Math.round(((x - x0) / s) * 1000) / 1000, Math.round(((y - y0) / s) * 1000) / 1000]),
        ...(d.hasCard && i.w && i.h ? { w: i.w, h: i.h } : {}),
        headline: ad.headline, body: ad.body, posted: false, hearts: 0,
      });
    }
  },
});

export const failed = internalMutation({
  args: { drawer: v.id('drawers'), error: v.string() },
  handler: async (ctx, a) => {
    const d = await ctx.db.get(a.drawer);
    if (d && d.status !== 'done') await ctx.db.patch(a.drawer, { status: 'failed', error: a.error });
  },
});

export const giveUp = internalMutation({
  args: { drawer: v.id('drawers') },
  handler: async (ctx, { drawer }) => {
    const d = await ctx.db.get(drawer);
    if (d && (d.status === 'spotting' || d.status === 'measuring')) await ctx.db.patch(drawer, { status: 'failed', error: 'This one took too long. Try again.' });
  },
});

// Photos live for a day. The outlines are enough to keep the result page working.
export const forgetPhotos = internalMutation({
  args: {},
  handler: async (ctx) => {
    const old = await ctx.db.query('drawers').withIndex('by_creation_time', (q) => q.gt('_creationTime', Date.now() - 4 * DAY).lt('_creationTime', Date.now() - DAY)).collect();
    for (const d of old) {
      if (!d.photo) continue;
      await ctx.storage.delete(d.photo);
      await ctx.db.patch(d._id, { photo: undefined });
    }
  },
});
