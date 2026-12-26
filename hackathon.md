# Hackathon log

- **Project:** Lonely Lids
- **Event:** Build Break
- **What it does:** Photograph your messy tub drawer and it finds which lid fits which tub.
- **Live app:** https://cautious-moose-912.convex.site
- **Repo:** https://github.com/malbolged/lonely-lids
- **Frontend:** Convex static hosting
- **Convex deployment:** https://cautious-moose-912.convex.cloud
- **Components:** @convex-dev/static-hosting
- **Partner stack:** convex, daytona, sentry
- **Convex features:** schema, indexes, queries, mutations, actions, HTTP actions, scheduled functions, crons, file storage, realtime queries
- **Auth:** none
- **AI models:** gemini-3.1-flash-lite and gemini-3.5-flash-lite, with gemini-3.6-flash, gemini-3.5-flash and gemini-4-hydrogen as fallbacks
- **Started:** 2026-12-26T14:53:00Z
- **Last updated:** 2026-12-26T17:39:11Z

## Partner evidence

- **Convex:** realtime drawer page, pairing re-solved inside mutations, photo storage with an hourly clean-up cron, daily limits, the public wall and the site itself (`convex/schema.ts`, `convex/drawers.ts`, `convex/match.ts`, `convex/ads.ts`, `convex/crons.ts`, `convex/convex.config.ts`)
- **Daytona:** every photo is measured in a throwaway sandbox with no network, running OpenCV and SciPy, which Convex functions cannot run (`convex/look.ts`, `vision/measure.py`)
- **Sentry:** browser and server error capture, plus a warning when the outline tracer struggles with a photo. Checked with a test event that arrived through the site's own tunnel (`src/main.tsx`, `convex/look.ts`, `convex/http.ts`)

## Log

### 2026-12-26 - working tree
Built the measuring first, because the idea depends on it. `vision/measure.py` traces rims, recovers the camera tilt from the containers' own right angles and circles, and pairs them with the Hungarian method. Drawn test drawers with known sizes gave the ground truth (`scripts/render.mjs`, `vision/bench.py`). On 6 drawers not used for tuning it got 29 of 30 pairs right and none wrong.

### 2026-12-26 - working tree
Added the Convex backend, Gemini spotting and the Daytona runner. The first end-to-end runs took 80 to 140 seconds and mixed up lids and tubs. Racing a second model when the first stalls brought most runs down to 13 to 25 seconds. A second look at enlarged cut-outs, with the measurements settling any disagreement, took the whole app from 24 to 29 of 30 pairs on the same 6 drawers (`convex/look.ts`, `convex/match.ts`).

### 2026-12-26 - working tree
Designed the interface as a 1960s plastic-tub party with a lonely-hearts column, and deployed to production on Convex static hosting. Clicked through the live site: a sample drawer, "it fits", "nope", correcting a lid to a tub, posting to the wall, sending a heart and uploading a photo file (`src/`).

### 2026-12-26 - working tree
Tried real photos from the web, which broke things the drawings never did. Handles and pull tabs no longer count as part of the rim, tubs standing the right way up are corrected for being nearer the camera, matching colours break ties between equal sizes, and two things in a photo are always read as one lid and one tub (`vision/measure.py`, `convex/look.ts`). Added a real photo as a fourth sample and switched Sentry on.

### 2026-12-26 - working tree
Swapped the three drawn samples for real photos, free to reuse and credited (`src/samples.ts`). A shared strong colour now settles it when several lids fit (`vision/measure.py`; drawn-drawer scores unchanged). A sandbox that will not start is retried once (`convex/look.ts`). Removed a stray sideways scrollbar.
