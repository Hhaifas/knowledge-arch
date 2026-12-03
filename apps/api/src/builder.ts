import path from 'node:path';
import { z } from 'zod';
import { createDocusaurusRunner, portalUrlSchema } from './build/docusaurus-runner.ts';
import { createBuilderServer } from './build/remote.ts';
import { WorkspaceStorage } from './git/storage.ts';

/**
 * Proses builder untuk container terisolasi (D-048). Env sengaja terpisah dari API: tanpa
 * DATABASE_URL, BETTER_AUTH_SECRET, atau kredensial lain; hanya token bersama dengan API.
 */
const env = z
  .object({
    BUILDER_PORT: z.coerce.number().int().min(1).max(65535).default(4100),
    BUILDER_TOKEN: z.string().min(32, 'BUILDER_TOKEN minimal 32 karakter'),
    DATA_DIR: z.string().min(1),
    READER_DIR: z.string().min(1),
    BUILD_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(10 * 60_000),
    BUILD_MAX_MEMORY_MB: z.coerce.number().int().min(256).default(1536),
    BUILD_SSG_WORKERS: z.coerce.number().int().min(1).max(16).default(2),
    BUILD_BASE_URL: z.string().default('/'),
    DOCUSAURUS_FASTER: z.enum(['true', 'false']).default('true'),
    /** Origin studio yang menyematkan situs (jembatan navigasi, D-059). Kosong = mati. */
    STUDIO_ORIGIN: z.union([z.url(), z.literal('')]).default(''),
    /** Override tautan navbar "← Beranda" (D-065). Kosong = `<STUDIO_ORIGIN>/welcome`. */
    BUILD_PORTAL_URL: portalUrlSchema,
  })
  .parse(process.env);

const dataDir = path.resolve(env.DATA_DIR);
const runner = createDocusaurusRunner({
  storage: new WorkspaceStorage(dataDir),
  readerDir: path.resolve(env.READER_DIR),
  sitesDir: path.join(dataDir, 'sites'),
  timeoutMs: env.BUILD_TIMEOUT_MS,
  maxMemoryMb: env.BUILD_MAX_MEMORY_MB,
  faster: env.DOCUSAURUS_FASTER === 'true',
  ssgWorkers: env.BUILD_SSG_WORKERS,
  // Kebijakan persetujuan ditegakkan API (route dan antrean) sebelum meminta builder.
  approved: null,
  baseUrl: env.BUILD_BASE_URL,
  studioOrigin: env.STUDIO_ORIGIN,
  portalUrl: env.BUILD_PORTAL_URL,
});

const server = createBuilderServer({ runner, token: env.BUILDER_TOKEN });
server.listen(env.BUILDER_PORT, () => {
  console.log(`Builder berjalan di port ${env.BUILDER_PORT}`);
});
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
