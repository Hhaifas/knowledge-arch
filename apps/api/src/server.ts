import { readdir, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { serve } from '@hono/node-server';
import { createAiProvider } from './ai/assist.ts';
import { hitRoutes, pageViewRecorder } from './analytics/collector.ts';
import { prunePageViews } from './analytics/service.ts';
import { createApp } from './app.ts';
import { createAuth } from './auth/auth.ts';
import { createDocusaurusRunner, guardApproved } from './build/docusaurus-runner.ts';
import { createRemoteRunner } from './build/remote.ts';
import { BuildQueue } from './build/queue.ts';
import { collabAuthorizer } from './collab/authorize.ts';
import { CollabHub } from './collab/hub.ts';
import { openDatabase } from './db/client.ts';
import { loadEnv } from './env.ts';
import { withTimeout } from './lib/timeout.ts';
import { createMailer } from './mail.ts';
import { WorkspaceStorage } from './git/storage.ts';
import { MAX_FILE_BYTES } from './routes/schemas.ts';
import { SearchService } from './search/service.ts';
import { PortalService } from './portal/service.ts';
import { portalRoutes } from './sites/portal.ts';
import { createSitesApp } from './sites/static.ts';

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

  step('inisialisasi database...');
  const { db, close } = await withTimeout(
    openDatabase(env.DATABASE_URL, { onStep: (message) => step(`db: ${message}`) }),
    env.DB_INIT_TIMEOUT_MS,
    'Inisialisasi database macet. Pastikan tidak ada proses API lain yang memakai folder ' +
      'PGlite yang sama (DATA_DIR/db), atau naikkan DB_INIT_TIMEOUT_MS',
  );
  step('database siap');

  const storage = new WorkspaceStorage(env.DATA_DIR);
  const approved = env.BUILD_REQUIRE_APPROVAL ? env.BUILD_APPROVED_WORKSPACES : null;
  // Sisa build yang terputus (API dihentikan saat build berjalan): tidak pernah jadi situs,
  // jadi aman dibuang. Dicatat agar penyebab "situs tidak muncul" terlihat di log.
  if (env.BUILD_RUNNER === 'local') {
    const workDir = path.join(env.DATA_DIR, 'sites', '.work');
    const stale = await readdir(workDir).catch(() => []);
    if (stale.length > 0) {
      console.warn(
        `[api] build reader sebelumnya terputus (${stale.join(', ')}); sisa build dibersihkan. ` +
          'Jalankan Build reader/Publish lagi.',
      );
      await rm(workDir, { recursive: true, force: true });
    }
  }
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
          studioOrigin: env.STUDIO_ORIGIN,
          portalUrl: env.BUILD_PORTAL_URL,
        });
  const builds = new BuildQueue({
    debounceMs: env.BUILD_DEBOUNCE_MS,
    runner,
    onError: (workspaceId, error) => console.error(`Build ${workspaceId} gagal:`, error),
  });
  const mailer = createMailer(env);
  const auth = createAuth(db, env, mailer);
  // Satu SearchService untuk API dan portal publik: indeks per workspace dipakai bersama.
  const search = new SearchService(storage);
  const app = createApp({
    env,
    db,
    auth,
    storage,
    builds,
    search,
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

  // Situs hasil build di port sendiri (D-054): origin berbeda dari API, sehingga JS penulis
  // di situs tidak bisa memanggil API sebagai pengunjung.
  const sitesServer =
    env.SITES_PORT > 0
      ? serve(
          {
            fetch: createSitesApp(path.join(env.DATA_DIR, 'sites'), {
              frameAncestors: [env.STUDIO_ORIGIN],
              portal: portalRoutes({
                service: new PortalService({
                  db,
                  storage,
                  search,
                  sitesDir: path.join(env.DATA_DIR, 'sites'),
                }),
                studioOrigin: env.STUDIO_ORIGIN,
                frameAncestors: [env.STUDIO_ORIGIN],
                trustProxy: env.TRUST_PROXY,
              }),
              hits: hitRoutes({
                record: pageViewRecorder(db),
                allowedOrigins: env.READER_DEV_ORIGIN ? [env.READER_DEV_ORIGIN] : [],
                trustProxy: env.TRUST_PROXY,
              }),
            }).fetch,
            port: env.SITES_PORT,
            hostname: env.API_HOST,
          },
          () => console.log(`[api] situs reader: http://localhost:${env.SITES_PORT}/sites/<id>/`),
        )
      : null;
  sitesServer?.on('error', (error: NodeJS.ErrnoException) => {
    failStartup(
      error.code === 'EADDRINUSE'
        ? new Error(`Port situs ${env.SITES_PORT} sudah dipakai. Ganti SITES_PORT (0 = nonaktif).`)
        : error,
    );
  });

  // Retensi kunjungan reader (D-057): saat start lalu setiap 24 jam; gagal tidak menghentikan API.
  const prune = () =>
    prunePageViews(db, env.ANALYTICS_RETENTION_DAYS).then(
      (n) => n > 0 && console.log(`[api] ${n} kunjungan reader lama dihapus`),
      (error: unknown) => console.error('[api] retensi kunjungan gagal:', error),
    );
  void prune();
  const pruneTimer = setInterval(() => void prune(), 24 * 60 * 60 * 1000);
  pruneTimer.unref();

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.on(signal, () => {
      clearInterval(pruneTimer);
      builds.dispose();
      void collab.close();
      sitesServer?.close();
      server.close();
      void close().finally(() => process.exit(0));
    });
  }
}

main().catch(failStartup);
