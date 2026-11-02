import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SITE_CONFIG_FILE,
  parseSiteConfig,
  type SiteConfig,
} from '@knowledge-arch/mdx-kit/site-config';

const readerDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(readerDir, '../..');

/** Workspace contoh yang ikut di-commit; dipakai bila WORKSPACE_PATH tidak diset. */
export const defaultWorkspacePath = path.join(repoRoot, 'examples', 'sample-workspace');

/**
 * Docusaurus tidak membaca `.env`; muat `.env` root bila ada. Env yang sudah diset tidak ditimpa.
 * Build antrean API (`KA_ISOLATED_BUILD=1`) tidak pernah memuatnya: `.env` berisi secret server,
 * sedangkan kode MDX pengguna tereksekusi selama build (SPEC 8, D-043).
 */
export function loadRootEnv(env: NodeJS.ProcessEnv = process.env): void {
  if (env.KA_ISOLATED_BUILD === '1') return;
  const envFile = path.join(repoRoot, '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
}

/**
 * Tentukan folder workspace dan folder docs-nya.
 * WORKSPACE_PATH boleh relatif (terhadap cwd) atau absolut; hasilnya selalu absolut.
 */
export function resolveWorkspace(env: NodeJS.ProcessEnv = process.env): {
  root: string;
  docs: string;
} {
  const raw = env.WORKSPACE_PATH?.trim();
  const root = raw ? path.resolve(raw) : defaultWorkspacePath;
  return { root, docs: path.join(root, 'docs') };
}

/**
 * Konfigurasi situs dari `knowledge-arch.config.json` di root workspace (data saja, divalidasi
 * Zod). Berkas tidak ada → kosong; tidak valid → peringatan dan default dipakai, agar build
 * tidak gagal karena konfigurasi.
 */
export function loadSiteConfig(root: string): SiteConfig {
  const file = path.join(root, SITE_CONFIG_FILE);
  if (!existsSync(file)) return {};
  const parsed = parseSiteConfig(readFileSync(file, 'utf8'));
  if (parsed.ok) return parsed.config;
  console.warn(`[reader] ${SITE_CONFIG_FILE} diabaikan:
${parsed.error}`);
  return {};
}

const BASE_URL = /^\/(?:[A-Za-z0-9_-]+\/)*$/;

/**
 * `baseUrl` Docusaurus dari `READER_BASE_URL` (mis. `/<workspace-id>/` saat situs disajikan
 * di bawah path, D-048). Nilai tidak valid ditolak agar env tidak bisa menyuntik apa pun.
 */
export function resolveBaseUrl(env: NodeJS.ProcessEnv = process.env): string {
  const value = env.READER_BASE_URL?.trim();
  if (!value) return '/';
  if (!BASE_URL.test(value)) {
    throw new Error(`READER_BASE_URL tidak valid: ${JSON.stringify(value)} (contoh: /docs/)`);
  }
  return value;
}
