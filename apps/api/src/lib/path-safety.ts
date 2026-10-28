import path from 'node:path';

/** Path yang ditolak; `code` stabil untuk dipakai klien dan test. */
export class UnsafePathError extends Error {
  constructor(
    readonly code:
      | 'empty'
      | 'too_long'
      | 'absolute'
      | 'backslash'
      | 'control_char'
      | 'traversal'
      | 'empty_segment'
      | 'dot_segment'
      | 'reserved_segment'
      | 'windows_reserved'
      | 'trailing_dot_or_space'
      | 'outside_root',
    readonly input: string,
  ) {
    super(`Path tidak aman (${code}): ${JSON.stringify(input)}`);
    this.name = 'UnsafePathError';
  }
}

const MAX_PATH_LENGTH = 1024;
// Nama perangkat Windows tidak bisa di-checkout ke worktree di Windows (CON, NUL, COM1, ...).
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;
// eslint-disable-next-line no-control-regex -- sengaja mencocokkan karakter kontrol
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/**
 * Normalisasi path relatif di dalam workspace menjadi bentuk POSIX kanonik
 * (`docs/intro.md`). Ditolak: path absolut/drive letter, backslash, karakter kontrol,
 * segmen `..`/`.`/kosong, segmen `.git`, nama perangkat Windows, dan segmen yang
 * diakhiri titik/spasi. Path yang lolos aman dipakai sebagai path di tree Git
 * maupun di worktree pada Windows dan POSIX.
 */
export function normalizeWorkspacePath(input: string): string {
  if (input.length === 0) throw new UnsafePathError('empty', input);
  if (input.length > MAX_PATH_LENGTH) throw new UnsafePathError('too_long', input);
  if (CONTROL_CHARS.test(input)) throw new UnsafePathError('control_char', input);
  if (input.includes('\\')) throw new UnsafePathError('backslash', input);
  if (input.startsWith('/') || /^[a-zA-Z]:/.test(input)) {
    throw new UnsafePathError('absolute', input);
  }

  const segments = input.split('/');
  for (const [i, segment] of segments.entries()) {
    // Satu garis miring di akhir ("docs/") diterima sebagai penanda folder.
    if (segment === '' && i === segments.length - 1 && i > 0) continue;
    if (segment === '') throw new UnsafePathError('empty_segment', input);
    if (segment === '..') throw new UnsafePathError('traversal', input);
    if (segment === '.') throw new UnsafePathError('dot_segment', input);
    if (segment.toLowerCase() === '.git') throw new UnsafePathError('reserved_segment', input);
    if (WINDOWS_RESERVED.test(segment)) throw new UnsafePathError('windows_reserved', input);
    if (/[. ]$/.test(segment)) throw new UnsafePathError('trailing_dot_or_space', input);
  }

  const normalized = path.posix.normalize(input).replace(/\/$/, '');
  // Pertahanan berlapis: hasil normalisasi tidak boleh keluar dari root.
  if (normalized.startsWith('../') || normalized === '..' || path.posix.isAbsolute(normalized)) {
    throw new UnsafePathError('traversal', input);
  }
  return normalized;
}

/**
 * Gabungkan root dengan path relatif yang sudah dinormalisasi, lalu pastikan
 * hasil absolutnya tetap berada di dalam root (dipakai untuk operasi filesystem).
 */
export function resolveInsideRoot(root: string, relativePath: string): string {
  const safe = normalizeWorkspacePath(relativePath);
  const absoluteRoot = path.resolve(root);
  const resolved = path.resolve(absoluteRoot, ...safe.split('/'));
  const rel = path.relative(absoluteRoot, resolved);
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new UnsafePathError('outside_root', relativePath);
  }
  return resolved;
}
