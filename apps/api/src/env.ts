import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { portalUrlSchema } from './build/docusaurus-runner.ts';

// src/env.ts tiga tingkat di bawah root repo.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const DEV_AUTH_SECRET = 'dev-only-secret-ganti-di-produksi-0000000000';

const booleanFlag = (fallback: 'true' | 'false') =>
  z
    .enum(['true', 'false', '1', '0'])
    .default(fallback)
    .transform((v) => v === 'true' || v === '1');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    /** Alamat bind API. Kosong = semua interface (IPv4 dan IPv6). */
    API_HOST: z.string().min(1).optional(),
    STUDIO_ORIGIN: z.url().default('http://localhost:3002'),
    /** Root data: workspaces/, sites/, db/, trash/ (D-002). */
    DATA_DIR: z.string().min(1).default(path.join(repoRoot, 'data')),
    /** `postgres://...` untuk PostgreSQL; kosong = PGlite di DATA_DIR/db (D-012). */
    DATABASE_URL: z.string().optional(),
    /** Batas waktu membuka database + migrasi saat start; lewat = API keluar dengan error. */
    DB_INIT_TIMEOUT_MS: z.coerce.number().int().positive().default(60_000),
    BETTER_AUTH_SECRET: z.string().min(32).optional(),
    /** URL publik API sebagaimana dilihat Better Auth. */
    BETTER_AUTH_URL: z.url().default('http://localhost:4000'),
    /** Percayai X-Forwarded-For (aktifkan hanya di belakang proxy tepercaya). */
    TRUST_PROXY: booleanFlag('false'),
    /** SMTP untuk magic link, mis. smtp://user:pass@host:587. Kosong = log (dev) / nonaktif (prod). */
    SMTP_URL: z.string().optional(),
    MAIL_FROM: z.string().default('knowledge-arch <no-reply@knowledge-arch.local>'),
    /** OAuth; provider aktif hanya bila ID dan secret diisi. */
    GITHUB_CLIENT_ID: z.string().optional(),
    GITHUB_CLIENT_SECRET: z.string().optional(),
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(300),
    AUTH_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(30),
    /** Folder apps/reader yang dipakai antrean build (D-006). */
    READER_DIR: z
      .string()
      .min(1)
      .default(path.join(repoRoot, 'apps', 'reader')),
    /** Batas ukuran satu unggahan aset (byte). */
    ASSET_MAX_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(5 * 1024 * 1024),
    /** Batas ukuran ZIP yang diunggah untuk impor workspace (byte). */
    IMPORT_MAX_BYTES: z.coerce
      .number()
      .int()
      .positive()
      .default(50 * 1024 * 1024),
    BUILD_DEBOUNCE_MS: z.coerce.number().int().min(0).default(3000),
    BUILD_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(10 * 60_000),
    BUILD_MAX_MEMORY_MB: z.coerce.number().int().min(256).default(1536),
    /** Worker thread SSG per build antrean; kecil agar mesin dev tidak kehabisan memori (D-038). */
    BUILD_SSG_WORKERS: z.coerce.number().int().min(1).max(16).default(2),
    /**
     * Build hanya untuk workspace yang disetujui operator (SPEC 8). Kosong = aktif di produksi,
     * mati di dev/test.
     */
    BUILD_REQUIRE_APPROVAL: z
      .enum(['true', 'false', '1', '0'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === 'true' || v === '1')),
    /** ID workspace yang disetujui (dipisah koma) bila BUILD_REQUIRE_APPROVAL=true. */
    BUILD_APPROVED_WORKSPACES: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      ),
    /** Docusaurus Faster (rspack + swc) untuk build antrean (D-025). */
    DOCUSAURUS_FASTER: booleanFlag('true'),
    /** `local` = proses anak API; `remote` = container builder terisolasi (D-048). */
    BUILD_RUNNER: z.enum(['local', 'remote']).default('local'),
    BUILDER_URL: z.url().optional(),
    BUILDER_TOKEN: z.string().min(32).optional(),
    /**
     * Template `baseUrl` situs hasil build; `{id}` = ID workspace (D-048). Default cocok dengan
     * listener situs API `/sites/<id>/` (D-054).
     */
    BUILD_BASE_URL: z
      .string()
      .regex(/^\/(?:(?:[A-Za-z0-9_-]+|\{id\})\/)*$/, 'Contoh: / atau /{id}/')
      .default('/sites/{id}/'),
    /**
     * Tautan navbar "Semua dokumentasi" di situs hasil build ke portal publik (D-063), mis. `/`
     * (portal satu origin dengan situs). Kosong = tidak ada tautan.
     */
    BUILD_PORTAL_URL: portalUrlSchema,
    /**
     * Port listener situs hasil build (`/sites/<id>/`, D-054): origin terpisah dari API dan
     * studio karena situs berisi JS penulis. 0 = nonaktif (mis. situs disajikan nginx).
     */
    SITES_PORT: z.coerce.number().int().min(0).max(65535).default(3003),
    /**
     * Origin dev reader (`pnpm dev:reader`) yang boleh mengirim kunjungan ke `/__ka/hit` selain
     * origin situs sendiri (D-057). Kosong = hanya origin situs.
     */
    READER_DEV_ORIGIN: z.union([z.url(), z.literal('')]).default('http://localhost:3001'),
    /**
     * Percayai X-Forwarded-For hanya untuk `/__ka/hit` di API (proxy nginx situs di Compose).
     * Pemalsuan header hanya memengaruhi hitungan pengunjung, bukan rate limit login/API.
     */
    ANALYTICS_TRUST_PROXY: booleanFlag('false'),
    /** Kunjungan reader lebih tua dari ini dihapus saat API start dan setiap 24 jam (D-057). */
    ANALYTICS_RETENTION_DAYS: z.coerce.number().int().min(1).max(3650).default(180),
    /** Feature flag AI assist (SPEC 5.4 no. 15, D-047); butuh ANTHROPIC_API_KEY. */
    AI_ASSIST: booleanFlag('false'),
    ANTHROPIC_API_KEY: z.string().optional(),
    AI_MODEL: z.string().min(1).default('claude-opus-5-5'),
    AI_RATE_LIMIT_PER_MINUTE: z.coerce.number().int().positive().default(10),
  })
  .transform((env, ctx) => {
    if (env.NODE_ENV === 'production' && !env.BETTER_AUTH_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['BETTER_AUTH_SECRET'],
        message: 'Wajib diisi (minimal 32 karakter) di produksi',
      });
      return z.NEVER;
    }
    if (env.BUILD_RUNNER === 'remote' && (!env.BUILDER_URL || !env.BUILDER_TOKEN)) {
      ctx.addIssue({
        code: 'custom',
        path: ['BUILDER_URL'],
        message: 'BUILD_RUNNER=remote butuh BUILDER_URL dan BUILDER_TOKEN',
      });
      return z.NEVER;
    }
    const dataDir = path.resolve(env.DATA_DIR);
    return {
      ...env,
      BUILD_REQUIRE_APPROVAL: env.BUILD_REQUIRE_APPROVAL ?? env.NODE_ENV === 'production',
      DATA_DIR: dataDir,
      READER_DIR: path.resolve(env.READER_DIR),
      DATABASE_URL: env.DATABASE_URL || `pglite://${path.join(dataDir, 'db')}`,
      BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET ?? DEV_AUTH_SECRET,
    };
  });

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Konfigurasi env tidak valid:\n${z.prettifyError(parsed.error)}`);
  }
  return parsed.data;
}
