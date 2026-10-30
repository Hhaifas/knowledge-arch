import { existsSync } from 'node:fs';
import { mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { KeyedMutex } from '../lib/keyed-mutex.ts';
import { normalizeWorkspacePath } from '../lib/path-safety.ts';
import { ConflictError, StorageError } from './errors.ts';
import { assertBranchName } from './refs.ts';
import {
  WorkspaceRepo,
  syncWorktree,
  type Author,
  type Change,
  type CommitResult,
  type Head,
  type TreeEntry,
} from './repo.ts';

export const DEFAULT_BRANCH = 'main';
const WORKSPACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface WriteResult extends CommitResult {
  path: string;
  /** SHA blob baru (dipakai klien sebagai baseSha berikutnya); null untuk hapus. */
  sha: string | null;
}

/**
 * Storage konten workspace: satu repo bare per workspace + worktree `main` untuk
 * reader (D-010). Semua operasi tulis per workspace diserialisasi lewat mutex dan
 * memeriksa `baseSha` agar edit yang bersamaan tidak saling menimpa diam-diam.
 */
export class WorkspaceStorage {
  readonly #locks = new KeyedMutex();

  constructor(readonly dataDir: string) {}

  paths(workspaceId: string) {
    if (!WORKSPACE_ID.test(workspaceId)) {
      throw new StorageError('workspace_not_found', `ID workspace tidak valid: ${workspaceId}`);
    }
    const root = path.join(this.dataDir, 'workspaces', workspaceId);
    return {
      root,
      gitDir: path.join(root, 'repo.git'),
      /** Worktree branch main; ini yang dibaca reader sebagai WORKSPACE_PATH. */
      worktree: path.join(root, DEFAULT_BRANCH),
    };
  }

  exists(workspaceId: string): boolean {
    return existsSync(this.paths(workspaceId).gitDir);
  }

  /** Buat repo bare dengan commit awal, lalu worktree main. */
  async create(
    workspaceId: string,
    options: { author: Author; files: Record<string, string | Buffer>; message?: string },
  ): Promise<CommitResult> {
    const { root, gitDir, worktree } = this.paths(workspaceId);
    return this.#locks.runExclusive(workspaceId, async () => {
      if (existsSync(root)) {
        throw new StorageError('workspace_exists', `Workspace sudah ada: ${workspaceId}`);
      }
      const repo = await WorkspaceRepo.init(gitDir, DEFAULT_BRANCH);
      const changes: Change[] = Object.entries(options.files).map(([p, content]) => ({
        type: 'put',
        path: normalizeWorkspacePath(p),
        content,
      }));
      const result = await repo.commit({
        branch: DEFAULT_BRANCH,
        parent: null,
        changes,
        message: options.message ?? 'chore: inisialisasi workspace',
        author: options.author,
      });
      await repo.addWorktree(worktree, DEFAULT_BRANCH);
      return result;
    });
  }

  /** Pindahkan folder workspace ke `data/trash/` (tidak dihapus permanen). */
  async archive(workspaceId: string): Promise<string> {
    const { root } = this.paths(workspaceId);
    return this.#locks.runExclusive(workspaceId, async () => {
      if (!existsSync(root)) throw new StorageError('workspace_not_found', workspaceId);
      const trashDir = path.join(this.dataDir, 'trash');
      await mkdir(trashDir, { recursive: true });
      const target = path.join(trashDir, `${workspaceId}-${Date.now()}`);
      await rename(root, target);
      return target;
    });
  }

  async tree(workspaceId: string, ref: string): Promise<{ commit: string; entries: TreeEntry[] }> {
    const repo = this.#repo(workspaceId);
    const commit = await repo.resolveRef(ref);
    return { commit, entries: await repo.listTree(commit) };
  }

  async readFile(
    workspaceId: string,
    ref: string,
    filePath: string,
  ): Promise<{ commit: string; path: string; sha: string; content: Buffer }> {
    const repo = this.#repo(workspaceId);
    const safePath = normalizeWorkspacePath(filePath);
    const commit = await repo.resolveRef(ref);
    const entry = await repo.entryAt(commit, safePath);
    if (!entry) throw new StorageError('file_not_found', `File tidak ditemukan: ${safePath}`);
    if (entry.type !== 'blob') throw new StorageError('not_a_file', `Bukan file: ${safePath}`);
    return { commit, path: safePath, sha: entry.sha, content: await repo.readBlob(entry.sha) };
  }

  async headCommit(workspaceId: string, branch: string): Promise<string> {
    return this.#repo(workspaceId).resolveRef(assertBranchName(branch));
  }

  async listBranches(workspaceId: string) {
    return this.#repo(workspaceId).listBranches();
  }

  /**
   * Tulis file. `baseSha` = SHA blob yang terakhir dibaca klien, atau null untuk file
   * baru. Tidak cocok → ConflictError dengan SHA saat ini.
   */
  async writeFile(
    workspaceId: string,
    input: {
      branch: string;
      path: string;
      content: Buffer | string;
      baseSha: string | null;
      message: string;
      author: Author;
    },
  ): Promise<WriteResult> {
    const safePath = normalizeWorkspacePath(input.path);
    return this.#mutate(workspaceId, input.branch, async (repo, head) => {
      const entries = await repo.entriesAt(head.commit, [...ancestors(safePath), safePath]);
      assertNoFileAncestor(entries, safePath);
      const current = entries.get(safePath);
      if (current && current.type !== 'blob') {
        throw new StorageError('path_conflict', `Sudah ada folder dengan nama ${safePath}`);
      }
      assertBase(safePath, input.baseSha, current?.sha ?? null);

      const result = await repo.commit({
        branch: input.branch,
        parent: head,
        changes: [{ type: 'put', path: safePath, content: input.content }],
        message: input.message,
        author: input.author,
      });
      return { ...result, path: safePath, sha: result.blobs.get(safePath) ?? null };
    });
  }

  async deleteFile(
    workspaceId: string,
    input: { branch: string; path: string; baseSha: string; message: string; author: Author },
  ): Promise<WriteResult> {
    const safePath = normalizeWorkspacePath(input.path);
    return this.#mutate(workspaceId, input.branch, async (repo, head) => {
      const current = await repo.entryAt(head.commit, safePath);
      if (!current) throw new StorageError('file_not_found', `File tidak ditemukan: ${safePath}`);
      if (current.type !== 'blob' && current.type !== 'tree') {
        throw new StorageError('not_a_file', `Bukan file atau folder: ${safePath}`);
      }
      // Untuk folder, baseSha = SHA tree: isi folder yang berubah sejak dibaca → konflik.
      assertBase(safePath, input.baseSha, current.sha);
      const paths =
        current.type === 'blob'
          ? [safePath]
          : (await repo.filesUnder(head.commit, safePath)).map((e) => e.path);
      const result = await repo.commit({
        branch: input.branch,
        parent: head,
        changes: paths.map((p) => ({ type: 'delete', path: p })),
        message: input.message,
        author: input.author,
      });
      return { ...result, path: safePath, sha: null };
    });
  }

  /** Pindah atau salin file maupun folder (seluruh isinya). */
  async moveOrCopy(
    workspaceId: string,
    input: {
      mode: 'move' | 'copy';
      branch: string;
      from: string;
      to: string;
      baseSha?: string | null;
      message: string;
      author: Author;
    },
  ): Promise<WriteResult> {
    const from = normalizeWorkspacePath(input.from);
    const to = normalizeWorkspacePath(input.to);
    if (from === to || to.startsWith(`${from}/`)) {
      throw new StorageError(
        'path_conflict',
        `Tujuan tidak boleh sama dengan atau di dalam ${from}`,
      );
    }
    return this.#mutate(workspaceId, input.branch, async (repo, head) => {
      const entries = await repo.entriesAt(head.commit, [from, ...ancestors(to), to]);
      const source = entries.get(from);
      if (!source) throw new StorageError('file_not_found', `Tidak ditemukan: ${from}`);
      if (entries.has(to)) throw new StorageError('path_conflict', `Tujuan sudah ada: ${to}`);
      assertNoFileAncestor(entries, to);

      const files =
        source.type === 'blob'
          ? [{ ...source, rel: '' }]
          : (await repo.filesUnder(head.commit, from)).map((e) => ({
              ...e,
              rel: e.path.slice(from.length),
            }));
      if (source.type === 'blob' && input.baseSha !== undefined) {
        assertBase(from, input.baseSha, source.sha);
      }

      const changes: Change[] = [];
      for (const file of files) {
        changes.push({ type: 'putBlob', path: `${to}${file.rel}`, sha: file.sha, mode: file.mode });
        if (input.mode === 'move') changes.push({ type: 'delete', path: file.path });
      }
      const result = await repo.commit({
        branch: input.branch,
        parent: head,
        changes,
        message: input.message,
        author: input.author,
      });
      return { ...result, path: to, sha: source.type === 'blob' ? source.sha : null };
    });
  }

  async #mutate<T extends CommitResult>(
    workspaceId: string,
    branch: string,
    task: (repo: WorkspaceRepo, head: Head) => Promise<T>,
  ): Promise<T> {
    assertBranchName(branch);
    const repo = this.#repo(workspaceId);
    return this.#locks.runExclusive(workspaceId, async () => {
      const head = await repo.resolveHead(branch);
      const result = await task(repo, head);
      if (result.changed && branch === DEFAULT_BRANCH) {
        // Worktree hanya turunan dari repo: gagal sinkron tidak membatalkan commit.
        await syncWorktree(this.paths(workspaceId).worktree).catch((error: unknown) => {
          console.error(`Gagal sinkron worktree ${workspaceId}:`, error);
        });
      }
      return result;
    });
  }

  #repo(workspaceId: string): WorkspaceRepo {
    const { gitDir } = this.paths(workspaceId);
    if (!existsSync(gitDir)) {
      throw new StorageError('workspace_not_found', `Workspace tidak ditemukan: ${workspaceId}`);
    }
    return new WorkspaceRepo(gitDir);
  }
}

function ancestors(filePath: string): string[] {
  const parts = filePath.split('/');
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join('/'));
}

function assertNoFileAncestor(entries: Map<string, { type: string }>, target: string): void {
  for (const dir of ancestors(target)) {
    if (entries.get(dir)?.type === 'blob') {
      throw new StorageError('path_conflict', `${dir} adalah file, bukan folder`);
    }
  }
}

function assertBase(filePath: string, expected: string | null, current: string | null): void {
  if (expected !== current) throw new ConflictError(filePath, expected, current);
}
