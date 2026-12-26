import { httpRouter } from 'convex/server';
import { httpAction } from './_generated/server';

const http = httpRouter();
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type' };

// Browser error reports pass through here so ad blockers don't drop them.
// Only envelopes for our own Sentry project are forwarded.
http.route({
  path: '/sentry-tunnel',
  method: 'POST',
  handler: httpAction(async (_ctx, request) => {
    const reply = (status: number) => new Response(null, { status, headers: cors });
    if (!process.env.SENTRY_DSN) return reply(503);
    const ours = new URL(process.env.SENTRY_DSN);
    const body = await request.text();
    if (body.length > 1_000_000) return reply(413);
    try {
      const dsn = new URL((JSON.parse(body.split('\n', 1)[0]) as { dsn: string }).dsn);
      if (dsn.hostname !== ours.hostname || dsn.pathname !== ours.pathname) return reply(403);
    } catch {
      return reply(400);
    }
    const res = await fetch(`https://${ours.hostname}/api${ours.pathname}/envelope/`, { method: 'POST', headers: { 'Content-Type': 'application/x-sentry-envelope' }, body });
    return reply(res.status);
  }),
});
http.route({ path: '/sentry-tunnel', method: 'OPTIONS', handler: httpAction(async () => new Response(null, { status: 204, headers: cors })) });

export default http;
