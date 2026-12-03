/** Tipe data repo workspace (dipakai `WorkspaceRepo`, storage, dan route). */

export interface Author {
  name: string;
  email: string;
}

export interface TreeEntry {
  path: string;
  type: 'file' | 'dir';
  mode: string;
  sha: string;
  /** Ukuran byte untuk file; null untuk folder. */
  size: number | null;
}

export interface Entry {
  path: string;
  type: 'blob' | 'tree' | 'commit';
  mode: string;
  sha: string;
}

export type Change =
  | { type: 'put'; path: string; content: Buffer | string }
  | { type: 'putBlob'; path: string; sha: string; mode: string }
  | { type: 'delete'; path: string };

export interface CommitResult {
  commit: string;
  /** false bila perubahan tidak mengubah tree (tidak ada commit baru). */
  changed: boolean;
  /** SHA blob per path yang ditulis dalam commit ini. */
  blobs: Map<string, string>;
}

export interface Head {
  commit: string;
  tree: string;
}

export interface CommitInfo {
  commit: string;
  parents: string[];
  author: Author;
  /** Waktu author, ISO 8601. */
  date: string;
  /** Baris pertama pesan commit. */
  subject: string;
}

export type ChangeStatus = 'added' | 'modified' | 'deleted' | 'renamed' | 'copied' | 'type';

export interface FileChange {
  status: ChangeStatus;
  path: string;
  /** Path lama untuk rename/copy. */
  oldPath?: string;
}

export interface HistoryEntry extends CommitInfo {
  /** Path file pada commit ini (berbeda dari path sekarang bila file pernah di-rename). */
  path: string | null;
  status: ChangeStatus | null;
}

/** Remote Git untuk sinkronisasi (D-042). `allowFile` hanya untuk test (remote lokal). */
export interface RemoteTarget {
  url: string;
  token?: string | null;
  allowFile?: boolean;
}

export interface BlameRange {
  /** Baris awal (mulai dari 1) dan jumlah baris berurutan dari commit yang sama. */
  start: number;
  count: number;
  commit: string;
}

export interface BlameResult {
  ranges: BlameRange[];
  commits: Map<string, CommitInfo>;
}

export type MergeResult = { clean: true; tree: string } | { clean: false; conflicts: string[] };
