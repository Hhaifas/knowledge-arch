import { simpleGit, type SimpleGit } from 'simple-git';
import type { Author } from './types.ts';

/** Environment proses git yang terisolasi (lihat D-021), untuk perintah di luar repo. */
export function gitEnv(): Record<string, string> {
  return baseEnv();
}

export function gitAt(baseDir: string, extraEnv: Record<string, string> = {}): SimpleGit {
  return simpleGit({
    baseDir,
    // Hanya variabel GIT_* yang diset oleh modul ini; nilainya konstanta atau data user
    // yang sudah divalidasi (nama/email author). GIT_CONFIG_GLOBAL selalu '/dev/null'.
    allowEnvironment: GIT_ENV_KEYS,
    unsafe: { allowUnsafeConfigPaths: true },
  }).env(baseEnv(extraEnv));
}

export function authorEnv(author: Author): Record<string, string> {
  return {
    GIT_AUTHOR_NAME: author.name,
    GIT_AUTHOR_EMAIL: author.email,
    GIT_COMMITTER_NAME: author.name,
    GIT_COMMITTER_EMAIL: author.email,
  };
}

// Hanya variabel yang dibutuhkan untuk menemukan dan menjalankan git yang diwariskan.
// Variabel lain (GIT_ASKPASS, GIT_DIR, GIT_SSH_COMMAND, ...) bisa mengubah perilaku
// git secara tak terduga, dan simple-git sendiri memblokir sebagiannya.
const INHERITED_ENV = ['PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'LC_ALL'];
const GIT_ENV_KEYS = [
  'GIT_CONFIG_NOSYSTEM',
  'GIT_CONFIG_GLOBAL',
  'GIT_TERMINAL_PROMPT',
  'GIT_INDEX_FILE',
  'GIT_WORK_TREE',
  'GIT_AUTHOR_NAME',
  'GIT_AUTHOR_EMAIL',
  'GIT_COMMITTER_NAME',
  'GIT_COMMITTER_EMAIL',
] as const;

export function baseEnv(extra: Record<string, string> = {}): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    // Windows memakai `Path`/`SystemRoot`; cocokkan tanpa peka huruf besar-kecil.
    if (value !== undefined && INHERITED_ENV.includes(key.toUpperCase())) env[key] = value;
  }
  return {
    ...env,
    // Abaikan config git global/sistem milik pengguna mesin (gpgsign, autocrlf, hooksPath, ...):
    // perilaku storage harus sama di semua mesin. Config repo tetap dipakai.
    GIT_CONFIG_NOSYSTEM: '1',
    // Literal '/dev/null' dikenali juga oleh Git for Windows; os.devNull di Windows tidak.
    GIT_CONFIG_GLOBAL: '/dev/null',
    // Jangan pernah meminta input interaktif (kredensial) dari proses server.
    GIT_TERMINAL_PROMPT: '0',
    ...extra,
  };
}
