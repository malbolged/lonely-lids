import { defineApp } from 'convex/server';
import staticHosting from '@convex-dev/static-hosting/convex.config';

// The site itself is served by Convex from "/", so our own HTTP routes live under /api.
const app = defineApp({ httpPrefix: '/api' });
app.use(staticHosting, { httpPrefix: '/' });

export default app;
