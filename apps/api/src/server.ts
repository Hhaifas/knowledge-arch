import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { createAuth } from './auth/auth.ts';
import { openDatabase } from './db/client.ts';
import { loadEnv } from './env.ts';
import { WorkspaceStorage } from './git/storage.ts';

const env = loadEnv();
if (env.NODE_ENV !== 'production' && !process.env.BETTER_AUTH_SECRET) {
  console.warn('BETTER_AUTH_SECRET tidak diset: memakai secret dev (jangan dipakai di produksi).');
}

const { db, close } = await openDatabase(env.DATABASE_URL);
const app = createApp({
  env,
  db,
  auth: createAuth(db, env),
  storage: new WorkspaceStorage(env.DATA_DIR),
});

const server = serve({ fetch: app.fetch, port: env.API_PORT }, (info) => {
  console.log(`API berjalan di http://localhost:${info.port} (health: /health, docs: /docs)`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    void close().finally(() => process.exit(0));
  });
}
