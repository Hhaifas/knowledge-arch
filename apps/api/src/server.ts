import path from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { createAuth } from './auth/auth.ts';
import { createDocusaurusRunner } from './build/docusaurus-runner.ts';
import { BuildQueue } from './build/queue.ts';
import { openDatabase } from './db/client.ts';
import { loadEnv } from './env.ts';
import { WorkspaceStorage } from './git/storage.ts';

const env = loadEnv();
if (env.NODE_ENV !== 'production' && !process.env.BETTER_AUTH_SECRET) {
  console.warn('BETTER_AUTH_SECRET tidak diset: memakai secret dev (jangan dipakai di produksi).');
}

const { db, close } = await openDatabase(env.DATABASE_URL);
const storage = new WorkspaceStorage(env.DATA_DIR);
const builds = new BuildQueue({
  debounceMs: env.BUILD_DEBOUNCE_MS,
  runner: createDocusaurusRunner({
    storage,
    readerDir: env.READER_DIR,
    sitesDir: path.join(env.DATA_DIR, 'sites'),
    timeoutMs: env.BUILD_TIMEOUT_MS,
    maxMemoryMb: env.BUILD_MAX_MEMORY_MB,
    faster: env.DOCUSAURUS_FASTER,
    ssgWorkers: env.BUILD_SSG_WORKERS,
  }),
  onError: (workspaceId, error) => console.error(`Build ${workspaceId} gagal:`, error),
});
const app = createApp({ env, db, auth: createAuth(db, env), storage, builds });

const server = serve({ fetch: app.fetch, port: env.API_PORT }, (info) => {
  console.log(`API berjalan di http://localhost:${info.port} (health: /health, docs: /docs)`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    builds.dispose();
    server.close();
    void close().finally(() => process.exit(0));
  });
}
