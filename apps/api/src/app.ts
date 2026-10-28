import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env } from './env.ts';

export function createApp(env: Env) {
  const app = new Hono();

  // Studio memakai rewrites same-origin (D-013); CORS hanya untuk akses langsung dari studio.
  app.use('*', cors({ origin: env.STUDIO_ORIGIN, credentials: true }));

  app.get('/health', (c) =>
    c.json({ status: 'ok', service: 'knowledge-arch-api', time: new Date().toISOString() }),
  );

  app.notFound((c) => c.json({ error: 'not_found' }, 404));

  return app;
}
