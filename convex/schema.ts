import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';

export const kind = v.union(v.literal('lid'), v.literal('tub'), v.literal('card'));
export const point = v.array(v.number());

export const itemFields = {
  key: v.string(),
  kind,
  name: v.string(),
  hex: v.string(),
  round: v.boolean(),
  depth: v.optional(v.string()),
  open: v.optional(v.boolean()), // a tub standing the right way up, opening towards the camera
  box: v.array(v.number()), // x0, y0, x1, y1 as fractions of the photo
  corners: v.optional(v.array(point)),
};

export default defineSchema({
  drawers: defineTable({
    slug: v.string(),
    visitor: v.string(),
    sample: v.optional(v.string()),
    photo: v.optional(v.id('_storage')), // deleted after a day; the outlines stay
    aspect: v.number(),
    status: v.union(v.literal('spotting'), v.literal('measuring'), v.literal('done'), v.literal('failed')),
    error: v.optional(v.string()),
    model: v.optional(v.string()),
    tiltDeg: v.optional(v.number()),
    hasCard: v.optional(v.boolean()),
    spotMs: v.optional(v.number()),
    measureMs: v.optional(v.number()),
    // How badly any two rims misfit, straight from the sandbox. Re-solved when someone corrects us.
    costs: v.optional(v.array(v.object({ a: v.string(), b: v.string(), cost: v.number() }))),
  })
    .index('by_slug', ['slug'])
    .index('by_visitor', ['visitor']),

  items: defineTable({
    drawer: v.id('drawers'),
    ...itemFields,
    outline: v.optional(v.array(point)),
    w: v.optional(v.number()),
    h: v.optional(v.number()),
    guessed: v.optional(v.boolean()),
  }).index('by_drawer', ['drawer']),

  pairs: defineTable({
    drawer: v.id('drawers'),
    lid: v.string(),
    tub: v.string(),
    cost: v.number(),
    close: v.boolean(),
    verdict: v.optional(v.union(v.literal('fits'), v.literal('nope'))),
  }).index('by_drawer', ['drawer']),

  // Lonely-hearts ads. Only a drawn outline is ever public, never the photo.
  ads: defineTable({
    drawer: v.id('drawers'),
    item: v.string(),
    kind,
    name: v.string(),
    hex: v.string(),
    round: v.boolean(),
    shape: v.array(point),
    w: v.optional(v.number()), // cm, only when a bank card was in the photo
    h: v.optional(v.number()),
    headline: v.string(),
    body: v.string(),
    posted: v.boolean(),
    hearts: v.number(),
  })
    .index('by_drawer', ['drawer'])
    .index('by_posted', ['posted']),

  // What the model saw in the built-in sample photos, so trying one doesn't spend the daily AI allowance.
  sightings: defineTable({ sample: v.string(), model: v.string(), items: v.array(v.object(itemFields)) }).index('by_sample', ['sample']),

  usage: defineTable({ day: v.string(), runs: v.number() }).index('by_day', ['day']),
});
