import '@fontsource/bagel-fat-one/latin-400.css';
import '@fontsource-variable/instrument-sans';
import '@fontsource/courier-prime/latin-400.css';
import '@fontsource/courier-prime/latin-700.css';
import './style.css';
import * as Sentry from '@sentry/react';
import { ConvexProvider, ConvexReactClient } from 'convex/react';
import { createRoot } from 'react-dom/client';
import { api } from '../convex/_generated/api';
import App from './App';

const url = import.meta.env.VITE_CONVEX_URL as string;
const client = new ConvexReactClient(url);
void client.query(api.config.get, {}).then(({ sentryDsn }) => {
  if (!sentryDsn) return;
  Sentry.init({
    dsn: sentryDsn,
    environment: import.meta.env.MODE,
    // Events go through our own backend so ad blockers don't drop them.
    tunnel: `${url.replace('.convex.cloud', '.convex.site')}/api/sentry-tunnel`,
    integrations: [Sentry.browserTracingIntegration()],
    tracesSampleRate: 1,
  });
});

createRoot(document.getElementById('root')!, { onUncaughtError: Sentry.reactErrorHandler(), onCaughtError: Sentry.reactErrorHandler() }).render(
  <ConvexProvider client={client}>
    <App />
  </ConvexProvider>,
);
