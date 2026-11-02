import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createAiProvider } from './ai/assist.ts';
import { createApp } from './app.ts';
import { createAuth } from './auth/auth.ts';
import { createDocusaurusRunner, guardApproved } from './build/docusaurus-runner.ts';
import { createRemoteRunner } from './build/remote.ts';
import { BuildQueue } from './build/queue.ts';
import { collabAuthorizer } from './collab/authorize.ts';
import { CollabHub } from './collab/hub.ts';
import { openDatabase } from './db/client.ts';
import { loadEnv } from './env.ts';
import { createMailer } from './mail.ts';
import { WorkspaceStorage } from './git/storage.ts';
import { MAX_FILE_BYTES } from './routes/schemas.ts';
import { SearchService } from './search/service.ts';

/** Log tahap start-up (stdout) agar macetnya start terlihat di log mana pun API dijalankan. */
const startedAt = Date.now();
function step(message: string): void {
  console.log(`[api] ${message} (+${Date.now() - startedAt} ms)`);
}

/** Gagal start: pesan jelas di stderr lalu keluar dengan kode 1 (bukan proses menggantung). */
function failStartup(error: unknown): never {
  const detail = error instanceof Error ? (error.stack ?? error.message) : String(error);
  console.error(`[api] API gagal start:
${detail}`);
  process.exit(1);
}

async function main(): Promise<void> {
  step(`start-up (node ${process.version}, pid ${process.pid})`);
  const env = loadEnv();
  if (env.NODE_ENV !== 'production' && !process.env.BETTER_AUTH_SECRET) {
    console.warn(
      'BETTER_AUTH_SECRET tidak diset: memakai secret dev (jangan dipakai di produksi).',
    );
  }
  step(`env dimuat (NODE_ENV=${env.NODE_ENV}, DATA_DIR=${env.DATA_DIR})`);

  const dbKind = env.DATABASE_URL.startsWith('pglite://') ? 'PGlite' : 'PostgreSQL';
  step(`membuka database ${dbKind} dan menjalankan migrasi...`);
  const { db, close } = await openDatabase(env.DATABASE_URL);
  step('database siap');

  const storage = new WorkspaceStorage(env.DATA_DIR);
  const approved = env.BUILD_REQUIRE_APPROVAL ? env.BUILD_APPROVED_WORKSPACES : null;
  const runner =
    env.BUILD_RUNNER === 'remote' && env.BUILDER_URL && env.BUILDER_TOKEN
      ? guardApproved(
          createRemoteRunner({
            url: env.BUILDER_URL,
            token: env.BUILDER_TOKEN,
            timeoutMs: env.BUILD_TIMEOUT_MS,
          }),
          approved,
        )
      : createDocusaurusRunner({
          storage,
          readerDir: env.READER_DIR,
          sitesDir: path.join(env.DATA_DIR, 'sites'),
          timeoutMs: env.BUILD_TIMEOUT_MS,
          maxMemoryMb: env.BUILD_MAX_MEMORY_MB,
          faster: env.DOCUSAURUS_FASTER,
          ssgWorkers: env.BUILD_SSG_WORKERS,
          approved,
          baseUrl: env.BUILD_BASE_URL,
        });
  const builds = new BuildQueue({
    debounceMs: env.BUILD_DEBOUNCE_MS,
    runner,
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
    ai: createAiProvider(env),
  });
  // WebSocket Yjs di /collab/:workspaceId/*path (SPEC 7, D-039).
  const collab = new CollabHub({
    storage,
    authorize: collabAuthorizer({ auth, db }),
    allowedOrigins: [env.STUDIO_ORIGIN],
    maxFileBytes: MAX_FILE_BYTES,
  });
  step(`aplikasi siap (build runner: ${env.BUILD_RUNNER}), membuka port ${env.API_PORT}...`);

  const server = serve({ fetch: app.fetch, port: env.API_PORT, hostname: env.API_HOST }, () => {
    const address = server.address() as AddressInfo;
    const host = address.family === 'IPv6' ? `[${address.address}]` : address.address;
    console.log(`[api] API listening on ${host}:${address.port} (+${Date.now() - startedAt} ms)`);
    console.log(`[api] health: http://localhost:${address.port}/health, docs: /docs`);
  });
  // Tanpa listener ini, EADDRINUSE dkk. hanya menjadi stack trace tanpa konteks.
  server.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EADDRINUSE') {
      failStartup(
        new Error(
          `Port ${env.API_PORT} sudah dipakai proses lain. Hentikan proses itu ` +
            `(mis. \`netstat -ano | findstr :${env.API_PORT}\`) atau ganti API_PORT.`,
        ),
      );
    }
    failStartup(error);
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
}

main().catch(failStartup);
