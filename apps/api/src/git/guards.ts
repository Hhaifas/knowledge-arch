import { normalizeWorkspacePath } from '../lib/path-safety.ts';
import { ConflictError, StorageError } from './errors.ts';
import type { WorkspaceRepo } from './repo.ts';

/** Pemeriksaan path dan tree sebelum `WorkspaceStorage` menulis commit. */

/** Tolak tree yang memuat symlink (120000), submodule (160000), atau path tidak aman. */
export async function assertSafeTree(repo: WorkspaceRepo, commit: string): Promise<void> {
  const [special] = await repo.specialEntries(commit);
  if (special) {
    throw new StorageError('unsafe_remote', `Symlink/submodule tidak diizinkan: ${special.path}`);
  }
  for (const entry of await repo.listTree(commit)) {
    try {
      normalizeWorkspacePath(entry.path);
    } catch {
      throw new StorageError('unsafe_remote', `Path tidak aman di remote: ${entry.path}`);
    }
  }
}

/** Semua folder induk sebuah path, dari yang teratas (`a/b/c` → `a`, `a/b`). */
export function ancestors(filePath: string): string[] {
  const parts = filePath.split('/');
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
}

type Entries = Map<string, { type: string }>;

/** `dir` belum ada atau berupa folder; file dengan nama itu → path_conflict. */
export function assertFolder(entries: Entries, dir: string): void {
  if (entries.get(dir)?.type === 'blob') {
    throw new StorageError('path_conflict', `${dir} adalah file, bukan folder`);
  }
}

/** Tidak ada folder induk `target` yang ternyata file. */
export function assertNoFileAncestor(entries: Entries, target: string): void {
  for (const dir of ancestors(target)) assertFolder(entries, dir);
}

/** SHA yang dibaca klien masih sama dengan versi sekarang (optimistic locking). */
export function assertBase(
  filePath: string,
  expected: string | null,
  current: string | null,
): void {
  if (expected !== current) throw new ConflictError(filePath, expected, current);
}
