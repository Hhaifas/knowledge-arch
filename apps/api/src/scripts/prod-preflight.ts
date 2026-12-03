import { z } from 'zod';
import { loadEnv } from '../env.ts';

/** Bagian yang dijalankan `start:*` (D-053). */
export type StartTarget = 'all' | 'api' | 'studio';

/** Nilai studio yang dibakar `next build`; disimpan agar start bisa mendeteksi perubahan. */
export const STUDIO_BUILD_KEYS = [
  'API_ORIGIN',
  'STUDIO_ORIGIN',
  'NEXT_PUBLIC_PREVIEW_ORIGIN',
  'NEXT_PUBLIC_READER_URL',
  'NEXT_PUBLIC_COLLAB_URL',
] as const;

export type StudioBuildEnv = Partial<Record<(typeof STUDIO_BUILD_KEYS)[number], string>>;

export interface PreflightResult {
  /** Masalah yang membuat start/build dibatalkan. */
  errors: string[];
  /** Hal yang perlu diketahui operator tetapi tidak menghentikan proses. */
  warnings: string[];
}

const SECRET_HINT =
  "buat dengan: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\"";

const urlOrEmpty = z.union([z.literal(''), z.url()]).optional();
const studioBuildSchema = z.object({
  API_ORIGIN: z.url().optional(),
  STUDIO_ORIGIN: z.url().optional(),
  NEXT_PUBLIC_PREVIEW_ORIGIN: z.url().optional(),
  // URL reader boleh memuat placeholder {id} (D-048).
  NEXT_PUBLIC_READER_URL: z.string().optional(),
  NEXT_PUBLIC_COLLAB_URL: urlOrEmpty,
});

/** Ambil nilai studio build-time dari env (kosong dianggap tidak diset). */
export function studioBuildEnv(source: NodeJS.ProcessEnv): StudioBuildEnv {
  const picked: StudioBuildEnv = {};
  for (const key of STUDIO_BUILD_KEYS) {
    const value = source[key];
    if (value) picked[key] = value;
  }
  return picked;
}

/**
 * `NEXT_PUBLIC_READER_URL` tanpa `{id}` mengarah ke satu situs saja: tombol dokumentasi semua
 * workspace di studio membuka situs yang sama (D-066).
 */
function readerUrlWarning(source: NodeJS.ProcessEnv): string | null {
  const url = source.NEXT_PUBLIC_READER_URL;
  return url && !url.includes('{id}')
    ? `NEXT_PUBLIC_READER_URL=${url} tidak memuat {id}: semua workspace di studio dan landing ` +
        'akan membuka situs yang sama. Pakai mis. http://localhost:3003/sites/{id}.'
    : null;
}

/** Validasi sebelum `next build` produksi: nilai ini tertanam permanen di hasil build. */
export function checkStudioBuild(source: NodeJS.ProcessEnv): PreflightResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const parsed = studioBuildSchema.safeParse(studioBuildEnv(source));
  if (!parsed.success) {
    errors.push(`URL studio tidak valid:\n${z.prettifyError(parsed.error)}`);
    return { errors, warnings };
  }
  const studio = new URL(parsed.data.STUDIO_ORIGIN ?? 'http://localhost:3002').origin;
  const preview = new URL(parsed.data.NEXT_PUBLIC_PREVIEW_ORIGIN ?? 'http://127.0.0.1:3002').origin;
  if (studio === preview) {
    errors.push(
      `NEXT_PUBLIC_PREVIEW_ORIGIN (${preview}) harus berbeda dari STUDIO_ORIGIN agar preview ` +
        'MDX tersandbox (D-029). Lokal: http://127.0.0.1:3002; server: subdomain terpisah.',
    );
  }
  for (const key of STUDIO_BUILD_KEYS) {
    if (!source[key]) warnings.push(`${key} kosong: memakai nilai bawaan dev.`);
  }
  const reader = readerUrlWarning(source);
  if (reader) warnings.push(reader);
  return { errors, warnings };
}

export interface StartContext {
  target: StartTarget;
  /** `apps/studio/.next/BUILD_ID` ada. */
  studioBuilt: boolean;
  /** Nilai studio saat build terakhir (null bila stempel tidak ada). */
  studioBuiltWith: StudioBuildEnv | null;
  /** Perintah `git` bisa dijalankan. */
  gitAvailable: boolean;
  /** ID workspace yang ada di `<DATA_DIR>/workspaces` (opsional; untuk cek persetujuan build). */
  workspaceIds?: (dataDir: string) => string[];
}

/**
 * Validasi env sebelum `start:prod`/`start:api`/`start:studio`. Semua masalah dikumpulkan
 * sekaligus agar operator tidak harus memperbaikinya satu per satu.
 */
export function checkStart(source: NodeJS.ProcessEnv, ctx: StartContext): PreflightResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const env: NodeJS.ProcessEnv = { ...source, NODE_ENV: 'production' };

  if (ctx.target !== 'studio') {
    if (!env.BETTER_AUTH_SECRET) {
      errors.push(`BETTER_AUTH_SECRET kosong: wajib di produksi (>= 32 karakter; ${SECRET_HINT}).`);
    }
    try {
      // Secret pengganti hanya agar env lain tetap divalidasi; error di atas sudah dicatat.
      const parsed = loadEnv({
        ...env,
        BETTER_AUTH_SECRET: env.BETTER_AUTH_SECRET || 'x'.repeat(32),
      });
      if (parsed.BUILD_REQUIRE_APPROVAL && parsed.BUILD_APPROVED_WORKSPACES.length === 0) {
        errors.push(
          'BUILD_APPROVED_WORKSPACES kosong: build reader produksi hanya untuk workspace yang ' +
            'disetujui (D-043). Isi ID workspace tepercaya dipisah koma (lihat URL studio ' +
            '/w/<id> atau folder DATA_DIR/workspaces).',
        );
      }
      if (parsed.BUILD_REQUIRE_APPROVAL && ctx.workspaceIds) {
        const approved = new Set(parsed.BUILD_APPROVED_WORKSPACES);
        const missing = ctx.workspaceIds(parsed.DATA_DIR).filter((id) => !approved.has(id));
        if (missing.length > 0) {
          warnings.push(
            `Workspace ${missing.join(', ')} tidak ada di BUILD_APPROVED_WORKSPACES: situsnya ` +
              'tidak bisa dibangun, jadi tidak muncul di landing. Tambahkan ID-nya bila tepercaya.',
          );
        }
      }
      if (!parsed.BUILD_REQUIRE_APPROVAL) {
        warnings.push(
          'BUILD_REQUIRE_APPROVAL=false: semua workspace boleh build (kode MDX dieksekusi).',
        );
      }
      if (parsed.SITES_PORT > 0 && parsed.BUILD_BASE_URL !== '/sites/{id}/') {
        warnings.push(
          /^\/sites\/[A-Za-z0-9_-]+\/$/.test(parsed.BUILD_BASE_URL)
            ? `BUILD_BASE_URL=${parsed.BUILD_BASE_URL} berisi ID tetap: hanya workspace itu yang ` +
                'asetnya termuat. Pakai /sites/{id}/ agar berlaku untuk semua workspace.'
            : `BUILD_BASE_URL=${parsed.BUILD_BASE_URL} tidak cocok dengan listener situs API ` +
                '(/sites/<id>/, SITES_PORT): situs yang disajikan API akan kehilangan aset.',
        );
      }
      if (parsed.DATABASE_URL.startsWith('pglite://')) {
        warnings.push(
          `DATABASE_URL kosong: PGlite di ${parsed.DATABASE_URL.slice('pglite://'.length)} ` +
            '(cukup untuk satu mesin; gunakan PostgreSQL untuk server bersama).',
        );
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : String(error));
    }
    if (!ctx.gitAvailable) errors.push('Perintah `git` tidak ditemukan di PATH (wajib untuk API).');
  }

  if (ctx.target !== 'api') {
    const reader = readerUrlWarning(source);
    if (reader) warnings.push(reader);
    if (!ctx.studioBuilt) {
      errors.push('Studio belum dibangun: jalankan `pnpm build:prod` terlebih dahulu.');
    } else if (ctx.studioBuiltWith === null) {
      warnings.push(
        'Studio dibangun tanpa `pnpm build:prod`: nilai NEXT_PUBLIC_*/API_ORIGIN tidak diketahui.',
      );
    } else {
      const now = studioBuildEnv(source);
      const changed = STUDIO_BUILD_KEYS.filter((key) => now[key] !== ctx.studioBuiltWith?.[key]);
      if (changed.length > 0) {
        warnings.push(
          `${changed.join(', ')} berubah sejak build studio; nilai ini tertanam saat build, ` +
            'jalankan ulang `pnpm build:prod` agar berlaku.',
        );
      }
    }
  }

  return { errors, warnings };
}
