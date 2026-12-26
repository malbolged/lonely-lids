import { query } from './_generated/server';

// The browser asks for this at startup, so switching Sentry on needs one env var and no rebuild.
// A DSN is a public address for sending reports, not a secret.
export const get = query({ args: {}, handler: async () => ({ sentryDsn: process.env.SENTRY_DSN ?? null }) });
