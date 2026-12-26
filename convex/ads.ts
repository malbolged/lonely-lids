import { ConvexError, v } from 'convex/values';
import type { Doc } from './_generated/dataModel';
import { mutation, query, type QueryCtx } from './_generated/server';

const pub = (a: Doc<'ads'>) => ({ _id: a._id, kind: a.kind, name: a.name, hex: a.hex, round: a.round, shape: a.shape, w: a.w, h: a.h, headline: a.headline, body: a.body, hearts: a.hearts });
const posted = (ctx: QueryCtx) => ctx.db.query('ads').withIndex('by_posted', (q) => q.eq('posted', true)).order('desc');

export const wall = query({ args: {}, handler: async (ctx) => (await posted(ctx).take(60)).map(pub) });

// Ads from other kitchens whose rim is within 3% of this one. Needs real centimetres on both sides.
export const matches = query({
  args: { ad: v.id('ads') },
  handler: async (ctx, { ad }) => {
    const me = await ctx.db.get(ad);
    if (!me?.w || !me.h) return [];
    const near = (a?: number, b?: number) => !!a && !!b && Math.abs(Math.log(a / b)) < 0.03;
    return (await posted(ctx).take(400))
      .filter((o) => o.drawer !== me.drawer && o.kind !== me.kind && o.round === me.round && near(o.w, me.w) && near(o.h, me.h))
      .slice(0, 3)
      .map(pub);
  },
});

export const post = mutation({
  args: { slug: v.string(), ad: v.id('ads'), posted: v.boolean() },
  handler: async (ctx, a) => {
    const ad = await ctx.db.get(a.ad);
    const d = ad && (await ctx.db.get(ad.drawer));
    if (!d || d.slug !== a.slug) throw new ConvexError('That ad is not from this drawer.');
    await ctx.db.patch(a.ad, { posted: a.posted });
  },
});

export const heart = mutation({
  args: { ad: v.id('ads') },
  handler: async (ctx, { ad }) => {
    const a = await ctx.db.get(ad);
    if (a?.posted) await ctx.db.patch(ad, { hearts: a.hearts + 1 });
  },
});
