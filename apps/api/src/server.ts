import path from 'node:path';
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { createAuth } from './auth/auth.ts';
import { createDocusaurusRunner } from './build/docusaurus-runner.ts';
import { BuildQueue } from './build/queue.ts';
import { collabAuthorizer } from './collab/authorize.ts';
import { CollabHub } from './collab/hub.ts';
import { openDatabase } from './db/client.ts';
import { loadEnv } from './env.ts';
import { createMailer } from './mail.ts';
import { WorkspaceStorage } from './git/storage.ts';
import { MAX_FILE_BYTES } from './routes/schemas.ts';
import { SearchService } from './search/service.ts';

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
    approved: env.BUILD_REQUIRE_APPROVAL ? env.BUILD_APPROVED_WORKSPACES : null,
  }),
  onError: (workspaceId, error) => console.error(`Build ${workspaceId} gagal:`, error),
});
const mailer = createMailer(env);
const auth = createAuth(db, env, mailer);
const app = createApp({
  env,
  db,
  auth,
  storage,
  builds,
  search: new SearchService(storage),
  mailer,
});
// WebSocket Yjs di /collab/:workspaceId/*path (SPEC 7, D-039).
const collab = new CollabHub({
  storage,
  authorize: collabAuthorizer({ auth, db }),
  allowedOrigins: [env.STUDIO_ORIGIN],
  maxFileBytes: MAX_FILE_BYTES,
});

const server = serve({ fetch: app.fetch, port: env.API_PORT }, (info) => {
  console.log(`API berjalan di http://localhost:${info.port} (health: /health, docs: /docs)`);
});
server.on('upgrade', (req, socket, head: Buffer) => {
  if (!collab.handleUpgrade(req, socket, head)) socket.destroy();
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    builds.dispose();
    void collab.close();
    server.close();
    void close().finally(() => process.exit(0));
  });
}
