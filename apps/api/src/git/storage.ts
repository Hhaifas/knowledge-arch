import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { KeyedMutex } from '../lib/keyed-mutex.ts';
import { normalizeWorkspacePath } from '../lib/path-safety.ts';
import { ConflictError, FilesExistError, MergeConflictError, StorageError } from './errors.ts';
import { ZERO_OID, assertBranchName } from './refs.ts';
import {
  WorkspaceRepo,
  syncWorktree,
  type Author,
  type BlameResult,
  type Change,
  type CommitResult,
  type FileChange,
  type Head,
  type HistoryEntry,
  type RemoteTarget,
  type TreeEntry,
} from './repo.ts';

export const DEFAULT_BRANCH = 'main';
const WORKSPACE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface BranchInfo {
  name: string;
  commit: string;
  /** Waktu commit terakhir (author), ISO 8601. */
  updatedAt: string;
  /** Titik cabang dari main; dasar diff untuk publish. */
  mergeBase: string | null;
  /** Commit di branch yang belum ada di main. */
  ahead: number;
  /** Commit di main yang belum ada di branch. */
  behind: number;
}

/**
 * Head sebuah branch berubah karena commit lewat storage ini. `tag` diteruskan apa adanya
 * dari pemanggil (mis. ID sesi kolaborasi yang menyimpan, D-039).
 */
export interface CommitEvent {
  workspaceId: string;
  branch: string;
  commit: string;
  tag?: string;
}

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
  /** `commit` dipancarkan di dalam kunci tulis; listener harus cepat dan tidak melempar. */
  readonly events = new EventEmitter<{ commit: [CommitEvent] }>();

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

  /** Isi banyak blob sekaligus (per SHA blob). */
  async readBlobs(workspaceId: string, shas: string[]): Promise<Map<string, Buffer>> {
    return this.#repo(workspaceId).readBlobs(shas);
  }

  async fileAuthors(workspaceId: string, commit: string) {
    return this.#repo(workspaceId).fileAuthors(commit);
  }

  async fileUpdatedAt(workspaceId: string, ref: string) {
    return this.#repo(workspaceId).fileUpdatedAt(ref);
  }

  /** ZIP isi workspace pada sebuah ref (export). */
  async exportZip(
    workspaceId: string,
    ref: string,
  ): Promise<{ commit: string; stream: NodeJS.ReadableStream }> {
    const repo = this.#repo(workspaceId);
    const commit = await repo.resolveRef(ref);
    return { commit, stream: repo.archiveZip(commit) };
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
      tag?: string;
    },
  ): Promise<WriteResult> {
    const safePath = normalizeWorkspacePath(input.path);
    const write = async (repo: WorkspaceRepo, head: Head) => {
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
    };
    return this.#mutate(workspaceId, input.branch, write, input.tag);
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

  /** Riwayat commit sebuah ref, atau hanya yang mengubah `path` (file: mengikuti rename). */
  async history(
    workspaceId: string,
    input: { ref: string; path?: string; limit: number; skip?: number },
  ): Promise<{ commit: string; entries: HistoryEntry[] }> {
    const repo = this.#repo(workspaceId);
    const commit = await repo.resolveRef(input.ref);
    const safePath = input.path === undefined ? undefined : normalizeWorkspacePath(input.path);
    const entry = safePath ? await repo.entryAt(commit, safePath) : null;
    const entries = await repo.log(commit, {
      ...(safePath && { path: safePath, follow: entry?.type === 'blob' }),
      limit: input.limit,
      ...(input.skip !== undefined && { skip: input.skip }),
    });
    return { commit, entries };
  }

  async blame(
    workspaceId: string,
    ref: string,
    filePath: string,
  ): Promise<{ commit: string; path: string } & BlameResult> {
    const repo = this.#repo(workspaceId);
    const safePath = normalizeWorkspacePath(filePath);
    const commit = await repo.resolveRef(ref);
    const entry = await repo.entryAt(commit, safePath);
    if (!entry) throw new StorageError('file_not_found', `File tidak ditemukan: ${safePath}`);
    if (entry.type !== 'blob') throw new StorageError('not_a_file', `Bukan file: ${safePath}`);
    return { commit, path: safePath, ...(await repo.blame(commit, safePath)) };
  }

  /** File yang berbeda antara dua ref (dua titik: isi `from` dibanding isi `to`). */
  async diff(
    workspaceId: string,
    input: { from: string; to: string; path?: string },
  ): Promise<{ from: string; to: string; files: FileChange[] }> {
    const repo = this.#repo(workspaceId);
    const [from, to] = [await repo.resolveRef(input.from), await repo.resolveRef(input.to)];
    const safePath = input.path === undefined ? undefined : normalizeWorkspacePath(input.path);
    return { from, to, files: await repo.diffFiles(from, to, safePath) };
  }

  /**
   * Kembalikan isi file ke versinya pada commit `from` (byte identik, satu commit baru).
   * `sourcePath` = path file pada commit itu bila sudah di-rename sejak saat itu.
   * `baseSha` = SHA saat ini yang dilihat klien (null bila file sudah dihapus).
   */
  async restoreFile(
    workspaceId: string,
    input: {
      branch: string;
      path: string;
      from: string;
      sourcePath?: string;
      baseSha: string | null;
      message: string;
      author: Author;
    },
  ): Promise<WriteResult> {
    const target = normalizeWorkspacePath(input.path);
    const sourcePath = normalizeWorkspacePath(input.sourcePath ?? input.path);
    const repo = this.#repo(workspaceId);
    const fromCommit = await repo.resolveRef(input.from);
    const source = await repo.entryAt(fromCommit, sourcePath);
    if (!source) {
      throw new StorageError('file_not_found', `File tidak ada pada ${input.from}: ${sourcePath}`);
    }
    if (source.type !== 'blob') throw new StorageError('not_a_file', `Bukan file: ${sourcePath}`);
    return this.#mutate(workspaceId, input.branch, async (_repo, head) => {
      const entries = await repo.entriesAt(head.commit, [...ancestors(target), target]);
      assertNoFileAncestor(entries, target);
      const current = entries.get(target);
      if (current && current.type !== 'blob') {
        throw new StorageError('path_conflict', `Sudah ada folder dengan nama ${target}`);
      }
      assertBase(target, input.baseSha, current?.sha ?? null);
      const result = await repo.commit({
        branch: input.branch,
        parent: head,
        changes: [{ type: 'putBlob', path: target, sha: source.sha, mode: source.mode }],
        message: input.message,
        author: input.author,
      });
      return { ...result, path: target, sha: source.sha };
    });
  }

  /**
   * Simpan aset baru di `dir` dengan nama unik: bila `name` sudah dipakai, dicoba
   * `nama-1.ext`, `nama-2.ext`, dst. Tidak pernah menimpa file yang ada.
   */
  async addAsset(
    workspaceId: string,
    input: {
      branch: string;
      dir: string;
      name: string;
      content: Buffer;
      message: (path: string) => string;
      author: Author;
    },
  ): Promise<WriteResult> {
    const dir = normalizeWorkspacePath(input.dir);
    normalizeWorkspacePath(input.name); // satu segmen yang aman
    if (input.name.includes('/')) throw new StorageError('path_conflict', 'Nama aset tidak valid');
    const dot = input.name.lastIndexOf('.');
    const stem = dot > 0 ? input.name.slice(0, dot) : input.name;
    const ext = dot > 0 ? input.name.slice(dot) : '';
    return this.#mutate(workspaceId, input.branch, async (repo, head) => {
      const dirEntries = await repo.entriesAt(head.commit, [...ancestors(`${dir}/x`), dir]);
      assertNoFileAncestor(dirEntries, `${dir}/x`);
      if (dirEntries.get(dir)?.type === 'blob') {
        throw new StorageError('path_conflict', `${dir} adalah file, bukan folder`);
      }
      const taken = new Set(
        dirEntries.has(dir) ? (await repo.listDir(head.commit, dir)).map((e) => e.path) : [],
      );
      let target = `${dir}/${input.name}`;
      for (let i = 1; taken.has(target); i++) {
        if (i > 999) throw new StorageError('path_conflict', `Nama aset sudah dipakai: ${target}`);
        target = `${dir}/${stem}-${i}${ext}`;
      }
      const result = await repo.commit({
        branch: input.branch,
        parent: head,
        changes: [{ type: 'put', path: target, content: input.content }],
        message: input.message(target),
        author: input.author,
      });
      return { ...result, path: target, sha: result.blobs.get(target) ?? null };
    });
  }

  /**
   * Unggah beberapa file baru ke `dir` (`''` = root) dalam satu commit. Isi disimpan apa
   * adanya. Bila ada path tujuan yang sudah dipakai → FilesExistError berisi semuanya dan
   * tidak ada yang ditulis (tidak pernah menimpa).
   */
  async addFiles(
    workspaceId: string,
    input: {
      branch: string;
      dir: string;
      files: { name: string; content: Buffer }[];
      message: string;
      author: Author;
    },
  ): Promise<CommitResult & { files: { path: string; sha: string | null }[] }> {
    const dir = input.dir === '' ? '' : normalizeWorkspacePath(input.dir);
    const planned = input.files.map(({ name, content }) => {
      const joined = dir ? `${dir}/${name}` : name;
      // Nama harus satu segmen: tanpa '/' dan tidak berubah oleh normalisasi.
      if (name.includes('/') || normalizeWorkspacePath(joined) !== joined) {
        throw new StorageError('path_conflict', `Nama file tidak valid: ${name}`);
      }
      return { path: joined, content };
    });
    const targets = planned.map((f) => f.path);
    const dupes = targets.filter((t, i) => targets.indexOf(t) !== i);
    if (dupes.length > 0) {
      throw new StorageError('path_conflict', `Nama file ganda: ${[...new Set(dupes)].join(', ')}`);
    }
    return this.#mutate(workspaceId, input.branch, async (repo, head) => {
      const parents = dir ? [...ancestors(`${dir}/x`), dir] : [];
      const entries = await repo.entriesAt(head.commit, [...parents, ...targets]);
      if (dir) assertNoFileAncestor(entries, `${dir}/x`);
      if (entries.get(dir)?.type === 'blob') {
        throw new StorageError('path_conflict', `${dir} adalah file, bukan folder`);
      }
      const existing = targets.filter((t) => entries.has(t));
      if (existing.length > 0) throw new FilesExistError(existing);

      const result = await repo.commit({
        branch: input.branch,
        parent: head,
        changes: planned.map((f) => ({ type: 'put', path: f.path, content: f.content })),
        message: input.message,
        author: input.author,
      });
      return {
        ...result,
        files: targets.map((p) => ({ path: p, sha: result.blobs.get(p) ?? null })),
      };
    });
  }

  /** Branch beserta posisinya terhadap `main` (ahead = commit yang akan dipublish). */
  async branches(workspaceId: string): Promise<BranchInfo[]> {
    const repo = this.#repo(workspaceId);
    const list = await repo.listBranches();
    const main = list.find((b) => b.name === DEFAULT_BRANCH)?.commit ?? null;
    return Promise.all(
      list.map(async ({ name, commit }) => {
        const info = await repo.commitInfo(commit);
        if (!main || name === DEFAULT_BRANCH) {
          return { name, commit, updatedAt: info.date, mergeBase: commit, ahead: 0, behind: 0 };
        }
        const [mergeBase, ahead, behind] = await Promise.all([
          repo.mergeBase(main, commit),
          repo.countCommits(main, commit),
          repo.countCommits(commit, main),
        ]);
        return { name, commit, updatedAt: info.date, mergeBase, ahead, behind };
      }),
    );
  }

  async createBranch(
    workspaceId: string,
    input: { name: string; from: string },
  ): Promise<{ name: string; commit: string }> {
    const name = assertBranchName(input.name);
    const repo = this.#repo(workspaceId);
    return this.#locks.runExclusive(workspaceId, async () => {
      if (await repo.tryResolveRef(name)) {
        throw new StorageError('branch_exists', `Branch sudah ada: ${name}`);
      }
      // Git menolak `a` dan `a/b` bersamaan (ref disimpan sebagai file/folder).
      const clash = (await repo.listBranches()).find(
        (b) => b.name.startsWith(`${name}/`) || name.startsWith(`${b.name}/`),
      );
      if (clash) throw new StorageError('branch_exists', `Bentrok dengan branch ${clash.name}`);
      const commit = await repo.resolveRef(input.from);
      await repo.updateBranch(name, commit, ZERO_OID, `branch ${name} dari ${input.from}`);
      return { name, commit };
    });
  }

  /** Hapus branch; `expected` = commit yang dilihat klien (tolak bila sudah bergeser). */
  async deleteBranch(workspaceId: string, input: { name: string; expected: string }) {
    const name = assertBranchName(input.name);
    if (name === DEFAULT_BRANCH) {
      throw new StorageError('protected_branch', `Branch ${DEFAULT_BRANCH} tidak bisa dihapus`);
    }
    const repo = this.#repo(workspaceId);
    await this.#locks.runExclusive(workspaceId, async () => {
      await repo.resolveRef(name);
      await repo.deleteBranch(name, input.expected);
    });
  }

  /**
   * Publish = merge branch ke `main` (commit merge dengan dua parent), seperti pull request
   * ringan. `expected` = head branch yang sudah ditinjau pengguna: commit baru di branch
   * sejak itu → ConflictError, agar yang dipublish selalu yang sudah dilihat.
   */
  async publish(
    workspaceId: string,
    input: {
      branch: string;
      expected: string;
      message: string;
      author: Author;
      deleteBranch: boolean;
    },
  ): Promise<{ commit: string; files: FileChange[]; branchDeleted: boolean }> {
    const name = assertBranchName(input.branch);
    if (name === DEFAULT_BRANCH) {
      throw new StorageError('protected_branch', `Tidak bisa publish ${DEFAULT_BRANCH} ke dirinya`);
    }
    const repo = this.#repo(workspaceId);
    return this.#locks.runExclusive(workspaceId, async () => {
      const head = await repo.resolveRef(name);
      if (head !== input.expected) throw new ConflictError(null, input.expected, head);
      const main = await repo.resolveRef(DEFAULT_BRANCH);
      if ((await repo.countCommits(main, head)) === 0) {
        throw new StorageError('nothing_to_publish', `Tidak ada perubahan baru di ${name}`);
      }
      const base = await repo.mergeBase(main, head);
      const files = base ? await repo.diffFiles(base, head) : [];
      const merged = await repo.mergeTrees(main, head);
      if (!merged.clean) throw new MergeConflictError(merged.conflicts);

      const commit = await repo.commitTree({
        tree: merged.tree,
        parents: [main, head],
        message: input.message,
        author: input.author,
      });
      await repo.updateBranch(DEFAULT_BRANCH, commit, main, `publish ${name}`);
      this.#emit({ workspaceId, branch: DEFAULT_BRANCH, commit });
      await syncWorktree(this.paths(workspaceId).worktree).catch((error: unknown) => {
        console.error(`Gagal sinkron worktree ${workspaceId}:`, error);
      });
      let branchDeleted = false;
      if (input.deleteBranch) {
        // Publish sudah berhasil; gagal menghapus branch tidak membatalkannya.
        branchDeleted = await repo.deleteBranch(name, head).then(
          () => true,
          () => false,
        );
      }
      return { commit, files, branchDeleted };
    });
  }

  /** Ambil branch dari remote dan hitung selisihnya dengan branch lokal (tanpa mengubah apa pun). */
  async remoteStatus(
    workspaceId: string,
    remote: RemoteTarget,
    branch: string,
  ): Promise<{ local: string; remote: string | null; ahead: number; behind: number }> {
    const repo = this.#repo(workspaceId);
    const remoteSha = await repo.fetchRemote(remote, branch);
    const local = await repo.resolveRef(assertBranchName(branch));
    if (!remoteSha) return { local, remote: null, ahead: 0, behind: 0 };
    return {
      local,
      remote: remoteSha,
      ahead: await repo.countCommits(remoteSha, local),
      behind: await repo.countCommits(local, remoteSha),
    };
  }

  /**
   * Tarik perubahan remote ke branch lokal: fast-forward bila bisa, selain itu commit merge
   * (`merge-tree`, seperti publish). Konflik → MergeConflictError, branch lokal tidak berubah.
   * Isi remote divalidasi dulu: symlink, submodule, dan path yang ditolak path-safety tidak
   * pernah masuk (worktree reader akan men-checkout-nya).
   */
  async pullRemote(
    workspaceId: string,
    input: { remote: RemoteTarget; branch: string; author: Author },
  ): Promise<{
    status: 'remote_empty' | 'up_to_date' | 'fast_forward' | 'merged';
    commit: string;
  }> {
    const branch = assertBranchName(input.branch);
    const repo = this.#repo(workspaceId);
    // Jaringan di luar kunci tulis: simpan biasa tidak ikut tertahan selama fetch.
    const remoteSha = await repo.fetchRemote(input.remote, branch);
    return this.#locks.runExclusive(workspaceId, async () => {
      const local = await repo.resolveRef(branch);
      if (!remoteSha) return { status: 'remote_empty' as const, commit: local };
      if ((await repo.mergeBase(remoteSha, local)) === remoteSha) {
        return { status: 'up_to_date' as const, commit: local };
      }
      await assertSafeTree(repo, remoteSha);
      let commit = remoteSha;
      let status: 'fast_forward' | 'merged' = 'fast_forward';
      if ((await repo.mergeBase(local, remoteSha)) !== local) {
        const merged = await repo.mergeTrees(local, remoteSha);
        if (!merged.clean) throw new MergeConflictError(merged.conflicts);
        commit = await repo.commitTree({
          tree: merged.tree,
          parents: [local, remoteSha],
          message: `Merge remote ${branch}`,
          author: input.author,
        });
        status = 'merged';
      }
      await repo.updateBranch(branch, commit, local, `pull remote ${branch}`);
      this.#emit({ workspaceId, branch, commit });
      if (branch === DEFAULT_BRANCH) {
        await syncWorktree(this.paths(workspaceId).worktree).catch((error: unknown) => {
          console.error(`Gagal sinkron worktree ${workspaceId}:`, error);
        });
      }
      return { status, commit };
    });
  }

  /** Push branch ke remote tanpa force. Ditolak (remote punya commit lain) → push_rejected. */
  async pushRemote(
    workspaceId: string,
    input: { remote: RemoteTarget; branch: string },
  ): Promise<{ commit: string }> {
    const branch = assertBranchName(input.branch);
    const repo = this.#repo(workspaceId);
    const commit = await repo.resolveRef(branch);
    if (!(await repo.pushRemote(input.remote, branch))) {
      throw new StorageError('push_rejected', 'Remote punya commit yang belum ditarik; tarik dulu');
    }
    return { commit };
  }

  async #mutate<T extends CommitResult>(
    workspaceId: string,
    branch: string,
    task: (repo: WorkspaceRepo, head: Head) => Promise<T>,
    tag?: string,
  ): Promise<T> {
    assertBranchName(branch);
    const repo = this.#repo(workspaceId);
    return this.#locks.runExclusive(workspaceId, async () => {
      const head = await repo.resolveHead(branch);
      const result = await task(repo, head);
      if (result.changed) {
        this.#emit({ workspaceId, branch, commit: result.commit, ...(tag && { tag }) });
      }
      if (result.changed && branch === DEFAULT_BRANCH) {
        // Worktree hanya turunan dari repo: gagal sinkron tidak membatalkan commit.
        await syncWorktree(this.paths(workspaceId).worktree).catch((error: unknown) => {
          console.error(`Gagal sinkron worktree ${workspaceId}:`, error);
        });
      }
      return result;
    });
  }

  #emit(event: CommitEvent): void {
    try {
      this.events.emit('commit', event);
    } catch (error) {
      console.error('Listener commit gagal:', error);
    }
  }

  #repo(workspaceId: string): WorkspaceRepo {
    const { gitDir } = this.paths(workspaceId);
    if (!existsSync(gitDir)) {
      throw new StorageError('workspace_not_found', `Workspace tidak ditemukan: ${workspaceId}`);
    }
    return new WorkspaceRepo(gitDir);
  }
}

/** Tolak tree yang memuat symlink (120000), submodule (160000), atau path tidak aman. */
async function assertSafeTree(repo: WorkspaceRepo, commit: string): Promise<void> {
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
