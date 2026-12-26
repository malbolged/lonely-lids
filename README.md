# Lonely Lids

**Photograph your messy tub drawer and it finds which lid fits which tub.**

Live: https://cautious-moose-912.convex.site (no sign-in; four sample photos if yours is far away)

Lids and tubs with no partner get a lonely-hearts ad, which you can pin to a public wall.

## Why not ask a chatbot?

A chatbot can name what is in the photo, but whether a lid fits is a question about millimetres. Lonely Lids traces every rim, undoes the camera tilt and compares sizes, then remembers what you tried. Say "nope" and the whole drawer is paired up again around your answer.

## How it works

1. **Look.** Gemini lists every lid and tub in the photo, including clear ones.
2. **Measure.** A throwaway Daytona sandbox runs `vision/measure.py` (OpenCV and SciPy). It traces each outline, then uses the containers themselves as the ruler: boxes have right angles and round lids are round, so the tilt that makes both true is the tilt of the camera. A bank card in the photo gives real centimetres.
3. **Look again.** The sandbox cuts out numbered close-ups and Gemini judges lid or tub a second time. Where the two looks disagree, the measurements decide.
4. **Pair.** The Hungarian method finds the best set of pairs. Size decides; a shared strong colour only settles it when several would fit. Poor fits stay single instead of being forced together.
5. **Advertise.** Gemini writes an ad for whoever is left.

Convex holds it together: live progress, shared drawer links, instant re-pairing, the wall, a photo clean-up job, daily limits and the site hosting.

## How well does it work?

Tested on computer-drawn drawers with known sizes, so the right answer is known. The first 6 were not used to tune the measuring code, but the app was changed while watching their scores.

| Test | Right pairs | Wrong pairs |
| --- | --- | --- |
| Measuring only, 6 drawers | 28 of 30 | 0 |
| Whole app, the same 6 drawers | 27 of 30 | 0 |
| Whole app, 4 harder drawers (one is pale tubs on pale tiles) | 15 of 20 | 3 |

The drawings are cleaner than a real kitchen, so it was also tried on a handful of real photos from the web. Those photos were used to fix problems, so they show what works, not a score:

- **Works:** a clear takeaway box, a lunchbox, a cream jar, four paint pots with four lids, a teal bowl and lid, four blue bowls with four lids, and a yellow and an orange bowl with their lids all pair up correctly.
- **Doesn't:** a heap of forty pieces on a kitchen floor, overlapping stacks, and photos taken from the side.

Known weak spots: shallow tubs taken for lids, pale plastic on a pale floor, and things that touch.

## Privacy

Photos are shrunk in the browser, which also drops location data, and deleted after a day. The wall only shows a drawn outline, and only if you put it there.

## Run it

```bash
npm install
npx convex dev
npx convex env set GEMINI_API_KEY
npx convex env set DAYTONA_API_KEY
npx convex env set SENTRY_DSN      # optional: turns on error reports, browser and server
npm run dev
```

Sample drawers are read from the deployed site, so run `npx @convex-dev/static-hosting upload --build` once before trying them in dev.

After editing `vision/measure.py`, run `node scripts/bundle-vision.mjs`.

Benchmark: `node scripts/render.mjs bench-heldout heldout`, then `python vision/bench.py bench-heldout` for measuring only, or `node scripts/e2e.mjs bench-heldout` for the whole app.

`public/samples/takeaway.jpg` is ["Rectangular plastic food containers"](https://commons.wikimedia.org/wiki/File:Rectangular_plastic_food_containers.JPG) by BrokenSphere, made smaller, under [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/). The other samples are cropped from Pexels photos under the [Pexels licence](https://www.pexels.com/license/): [`paints.jpg`](https://www.pexels.com/photo/a-close-up-shot-of-children-getting-jars-of-paint-6965354/) by Anastasia Shuraeva, [`lunchbox.jpg`](https://www.pexels.com/photo/pasta-dish-and-broccoli-in-a-food-container-11452183/) by Towfiqu barbhuiya and [`jar.jpg`](https://www.pexels.com/photo/top-view-of-a-container-with-cream-on-white-background-6963141/) by Cup of Couple. The MIT licence does not cover these four. `kitchen`, `cabin` and `patio` are our own drawings, no longer offered but kept so old shared links work.
