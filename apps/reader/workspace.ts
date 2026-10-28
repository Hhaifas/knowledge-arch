import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const readerDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(readerDir, '../..');

/** Workspace contoh yang ikut di-commit; dipakai bila WORKSPACE_PATH tidak diset. */
export const defaultWorkspacePath = path.join(repoRoot, 'examples', 'sample-workspace');

/** Docusaurus tidak membaca `.env`; muat `.env` root bila ada. Env yang sudah diset tidak ditimpa. */
export function loadRootEnv(): void {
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
