import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { simpleGit, type SimpleGit } from 'simple-git';
import { ConflictError, StorageError } from './errors.ts';
import { ZERO_OID, assertBranchName, assertReadableRef, isCommitSha } from './refs.ts';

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

/**
 * Akses tingkat-rendah ke satu repo workspace bare. Semua operasi memakai perintah
 * plumbing dengan argumen terstruktur (tanpa shell), jadi tidak bergantung pada
 * checkout dan bisa menulis ke branch mana pun (D-010). Path yang masuk ke sini
 * harus sudah dinormalisasi oleh `normalizeWorkspacePath`.
 */
export class WorkspaceRepo {
  constructor(readonly gitDir: string) {}

  static async init(gitDir: string, initialBranch = 'main'): Promise<WorkspaceRepo> {
    assertBranchName(initialBranch);
    await mkdir(gitDir, { recursive: true });
    const git = gitAt(gitDir);
    await git.raw(['init', '--bare', '--quiet', `--initial-branch=${initialBranch}`]);
    // Byte di repo = byte di worktree: tanpa konversi CRLF di Windows (aturan round-trip).
    await git.raw(['config', 'core.autocrlf', 'false']);
    await git.raw(['config', 'core.eol', 'lf']);
    return new WorkspaceRepo(gitDir);
  }

  /** SHA commit dari nama branch atau SHA commit; null bila tidak ada. */
  async tryResolveRef(ref: string): Promise<string | null> {
    assertReadableRef(ref);
    const spec = isCommitSha(ref) ? `${ref}^{commit}` : `refs/heads/${ref}^{commit}`;
    try {
      return (await this.#git().raw(['rev-parse', '--verify', '--quiet', spec])).trim() || null;
    } catch {
      return null;
    }
  }

  async resolveRef(ref: string): Promise<string> {
    const sha = await this.tryResolveRef(ref);
    if (!sha) throw new StorageError('ref_not_found', `Ref tidak ditemukan: ${ref}`);
    return sha;
  }

  /** Commit dan tree di head sebuah branch, dalam satu proses git. */
  async resolveHead(branch: string): Promise<Head> {
    assertBranchName(branch);
    const ref = `refs/heads/${branch}`;
    try {
      const [commit = '', tree = ''] = (
        await this.#git().raw(['rev-parse', `${ref}^{commit}`, `${ref}^{tree}`])
      )
        .trim()
        .split(/\r?\n/);
      if (commit && tree) return { commit, tree };
    } catch {
      // ditangani di bawah
    }
    throw new StorageError('ref_not_found', `Branch tidak ditemukan: ${branch}`);
  }

  async listBranches(): Promise<{ name: string; commit: string }[]> {
    const out = await this.#git().raw([
      'for-each-ref',
      '--format=%(refname:strip=2)%00%(objectname)',
      'refs/heads/',
    ]);
    return out
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [name = '', commit = ''] = line.split('\0');
        return { name, commit };
      });
  }

  /** Entri langsung pada path-path tertentu (bukan rekursif). Path yang tidak ada diabaikan. */
  async entriesAt(commit: string, paths: string[]): Promise<Map<string, Entry>> {
    const result = new Map<string, Entry>();
    if (paths.length === 0) return result;
    const out = await this.#git().raw(['ls-tree', '-z', '--full-tree', commit, '--', ...paths]);
    for (const entry of parseLsTree(out)) result.set(entry.path, entry);
    return result;
  }

  async entryAt(commit: string, filePath: string): Promise<Entry | null> {
    return (await this.entriesAt(commit, [filePath])).get(filePath) ?? null;
  }

  /** Entri langsung (tidak rekursif) di dalam sebuah folder. */
  async listDir(commit: string, dir: string): Promise<Entry[]> {
    const out = await this.#git().raw(['ls-tree', '-z', '--full-tree', commit, '--', `${dir}/`]);
    return parseLsTree(out);
  }

  /** Semua file (blob) rekursif di bawah sebuah folder. */
  async filesUnder(commit: string, dir: string): Promise<Entry[]> {
    const out = await this.#git().raw([
      'ls-tree',
      '-r',
      '-z',
      '--full-tree',
      commit,
      '--',
      `${dir}/`,
    ]);
    return parseLsTree(out).filter((e) => e.type === 'blob');
  }

  async listTree(commit: string): Promise<TreeEntry[]> {
    const out = await this.#git().raw(['ls-tree', '-r', '-t', '-l', '-z', '--full-tree', commit]);
    const entries: TreeEntry[] = [];
    for (const record of out.split('\0')) {
      if (!record) continue;
      const tab = record.indexOf('\t');
      const [mode = '', type = '', sha = '', size = ''] = record.slice(0, tab).trim().split(/\s+/);
      if (type !== 'blob' && type !== 'tree') continue; // lewati submodule
      entries.push({
        path: record.slice(tab + 1),
        type: type === 'tree' ? 'dir' : 'file',
        mode,
        sha,
        size: type === 'blob' ? Number(size) : null,
      });
    }
    return entries;
  }

  async readBlob(sha: string): Promise<Buffer> {
    return this.#git().showBuffer(sha);
  }

  /**
   * Terapkan perubahan sebagai satu commit di atas head `branch`, lalu majukan ref
   * secara atomik (compare-and-swap). Bila head bergeser di tengah jalan → ConflictError.
   */
  async commit(options: {
    branch: string;
    parent: Head | null;
    changes: Change[];
    message: string;
    author: Author;
  }): Promise<CommitResult> {
    const { branch, changes, message, author } = options;
    const parent = options.parent?.commit ?? null;
    assertBranchName(branch);

    const scratch = path.join(os.tmpdir(), `ka-git-${randomUUID()}`);
    const emptyWorkTree = path.join(scratch, 'worktree');
    await mkdir(emptyWorkTree, { recursive: true });
    const git = gitAt(this.gitDir, {
      GIT_INDEX_FILE: path.join(scratch, 'index'),
      // update-index menolak jalan tanpa work tree; pakai folder kosong sekali pakai.
      GIT_WORK_TREE: emptyWorkTree,
      ...authorEnv(author),
    });

    try {
      await git.raw(parent ? ['read-tree', parent] : ['read-tree', '--empty']);

      // Tulis semua blob baru dalam satu proses (spawn proses mahal di Windows).
      const puts = changes.filter((c) => c.type === 'put');
      const blobFiles = await Promise.all(
        puts.map(async (change, i) => {
          const file = path.join(scratch, `blob-${i}`);
          await writeFile(file, change.content);
          return file;
        }),
      );
      // --no-filters: simpan byte apa adanya, tanpa konversi line ending.
      const blobShas = blobFiles.length
        ? (await git.raw(['hash-object', '-w', '--no-filters', '--', ...blobFiles]))
            .trim()
            .split(/\r?\n/)
        : [];
      const blobs = new Map<string, string>();
      puts.forEach((change, i) => blobs.set(change.path, blobShas[i] ?? ''));

      const removals: string[] = [];
      const additions: string[] = [];
      for (const change of changes) {
        if (change.type === 'delete') removals.push(change.path);
        else if (change.type === 'put') {
          additions.push('--cacheinfo', '100644', blobs.get(change.path) ?? '', change.path);
        } else {
          additions.push('--cacheinfo', change.mode, change.sha, change.path);
          blobs.set(change.path, change.sha);
        }
      }
      // Hapus dulu baru tambah, supaya pindah file A→B dan B→A dalam satu commit tetap benar.
      for (const batch of chunk(removals, 200)) {
        await git.raw(['update-index', '--force-remove', '--', ...batch]);
      }
      for (const batch of chunk(additions, 4 * 200)) {
        await git.raw(['update-index', '--add', ...batch]);
      }

      const tree = (await git.raw(['write-tree'])).trim();
      if (options.parent && options.parent.tree === tree) {
        return { commit: options.parent.commit, changed: false, blobs };
      }

      const commitArgs = ['commit-tree', tree, '-m', message, '--no-gpg-sign'];
      if (parent) commitArgs.splice(2, 0, '-p', parent);
      const commit = (await git.raw(commitArgs)).trim();

      try {
        await git.raw([
          'update-ref',
          '-m',
          `knowledge-arch: ${message.split('\n')[0] ?? ''}`,
          `refs/heads/${branch}`,
          commit,
          parent ?? ZERO_OID,
        ]);
      } catch {
        throw new ConflictError(null, parent, await this.tryResolveRef(branch));
      }
      return { commit, changed: true, blobs };
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }

  /**
   * Riwayat commit (terbaru dulu). Dengan `path`: hanya commit yang mengubah path itu,
   * mengikuti rename untuk file (`--follow`) dan menyertakan path pada tiap commit.
   */
  async log(
    ref: string,
    options: { path?: string; follow?: boolean; limit: number; skip?: number },
  ): Promise<HistoryEntry[]> {
    const args = [
      '-c',
      'core.quotePath=false',
      'log',
      '-z',
      `--max-count=${options.limit}`,
      `--skip=${options.skip ?? 0}`,
      `--format=%x1e${LOG_FORMAT}`,
    ];
    if (options.path) {
      args.push('--name-status', '-M');
      if (options.follow) args.push('--follow');
    }
    args.push(ref, '--');
    if (options.path) args.push(options.path);
    return parseLog(await this.#git().raw(args));
  }

  async commitInfo(ref: string): Promise<CommitInfo> {
    const out = await this.#git().raw(['show', '-s', '-z', `--format=${LOG_FORMAT}`, ref, '--']);
    const [entry] = parseLog(`\x1e${out}`);
    if (!entry) throw new StorageError('ref_not_found', `Commit tidak ditemukan: ${ref}`);
    const { path: _path, status: _status, ...info } = entry;
    return info;
  }

  /** Atribusi per baris pada sebuah commit, dikelompokkan per rentang baris. */
  async blame(commit: string, filePath: string): Promise<BlameResult> {
    const out = await this.#git().raw(['blame', '--porcelain', commit, '--', filePath]);
    return parseBlame(out);
  }

  /** File yang berubah antara dua commit (rename terdeteksi). */
  async diffFiles(from: string, to: string, filePath?: string): Promise<FileChange[]> {
    const args = ['-c', 'core.quotePath=false', 'diff', '--name-status', '-z', '-M', from, to];
    args.push('--');
    if (filePath) args.push(filePath);
    return parseNameStatus(await this.#git().raw(args));
  }

  async mergeBase(a: string, b: string): Promise<string | null> {
    const { code, stdout } = await this.#run(['merge-base', a, b], [0, 1]);
    return code === 0 ? stdout.trim() : null;
  }

  /** Jumlah commit yang ada di `to` tetapi tidak di `from`. */
  async countCommits(from: string, to: string): Promise<number> {
    return Number((await this.#git().raw(['rev-list', '--count', `${from}..${to}`])).trim());
  }

  /** Gabung tiga arah tanpa worktree (`git merge-tree --write-tree`, git ≥ 2.38). */
  async mergeTrees(ours: string, theirs: string): Promise<MergeResult> {
    const { code, stdout } = await this.#run(
      [
        '-c',
        'core.quotePath=false',
        'merge-tree',
        '--write-tree',
        '-z',
        '--name-only',
        '--no-messages',
        ours,
        theirs,
      ],
      [0, 1],
    );
    const [tree = '', ...rest] = stdout.split('\0');
    if (code === 0) return { clean: true, tree: tree.trim() };
    return { clean: false, conflicts: [...new Set(rest.filter(Boolean))] };
  }

  /** Buat objek commit dari tree yang sudah ada (mis. hasil merge). */
  async commitTree(options: {
    tree: string;
    parents: string[];
    message: string;
    author: Author;
  }): Promise<string> {
    const git = gitAt(this.gitDir, authorEnv(options.author));
    const args = ['commit-tree', options.tree, '--no-gpg-sign', '-m', options.message];
    for (const parent of options.parents) args.push('-p', parent);
    return (await git.raw(args)).trim();
  }

  /**
   * Set ref branch secara atomik (compare-and-swap); `expected` = nilai lama, ZERO_OID =
   * branch harus belum ada. Ref bergeser → ConflictError.
   */
  async updateBranch(branch: string, commit: string, expected: string, reason: string) {
    assertBranchName(branch);
    try {
      await this.#git().raw([
        'update-ref',
        '-m',
        `knowledge-arch: ${reason}`,
        `refs/heads/${branch}`,
        commit,
        expected,
      ]);
    } catch {
      const current = await this.tryResolveRef(branch);
      throw new ConflictError(null, expected === ZERO_OID ? null : expected, current);
    }
  }

  async deleteBranch(branch: string, expected: string): Promise<void> {
    assertBranchName(branch);
    try {
      await this.#git().raw(['update-ref', '-d', `refs/heads/${branch}`, expected]);
    } catch {
      throw new ConflictError(null, expected, await this.tryResolveRef(branch));
    }
  }

  /** Jalankan git dan terima beberapa exit code (simple-git menganggap exit ≠ 0 gagal). */
  #run(args: string[], okCodes: number[]): Promise<{ code: number; stdout: string }> {
    return new Promise((resolve, reject) => {
      execFile(
        'git',
        [`--git-dir=${this.gitDir}`, ...args],
        { env: baseEnv(), maxBuffer: 64 * 1024 * 1024, windowsHide: true },
        (error, stdout, stderr) => {
          const code = error ? (typeof error.code === 'number' ? error.code : -1) : 0;
          if (okCodes.includes(code)) resolve({ code, stdout });
          else reject(new Error(`git gagal (${code}): ${stderr.trim()}`));
        },
      );
    });
  }

  async addWorktree(dir: string, branch: string): Promise<void> {
    assertBranchName(branch);
    await this.#git().raw(['worktree', 'add', '--quiet', dir, branch]);
  }

  #git(): SimpleGit {
    return gitAt(this.gitDir);
  }
}

/** Samakan worktree dengan head branch-nya (worktree hanya cermin baca untuk reader). */
export async function syncWorktree(dir: string): Promise<void> {
  await gitAt(dir).raw(['reset', '--hard', '--quiet']);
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

function authorEnv(author: Author): Record<string, string> {
  return {
    GIT_AUTHOR_NAME: author.name,
    GIT_AUTHOR_EMAIL: author.email,
    GIT_COMMITTER_NAME: author.name,
    GIT_COMMITTER_EMAIL: author.email,
  };
}

// Field dipisah \x1f; record log diawali \x1e (lihat parseLog).
const LOG_FORMAT = '%H%x1f%P%x1f%an%x1f%ae%x1f%aI%x1f%s';

const STATUS: Record<string, ChangeStatus> = {
  A: 'added',
  M: 'modified',
  D: 'deleted',
  R: 'renamed',
  C: 'copied',
  T: 'type',
};

/** Parse `git diff --name-status -z`: `S\0path\0` atau `R100\0lama\0baru\0`. */
export function parseNameStatus(out: string): FileChange[] {
  const parts = out.split('\0');
  const changes: FileChange[] = [];
  let i = 0;
  while (i < parts.length) {
    const code = (parts[i++] ?? '').trim();
    if (!code) continue;
    const status = STATUS[code.charAt(0)] ?? 'modified';
    if (status === 'renamed' || status === 'copied') {
      const oldPath = parts[i++] ?? '';
      changes.push({ status, path: parts[i++] ?? '', oldPath });
    } else {
      changes.push({ status, path: parts[i++] ?? '' });
    }
  }
  return changes;
}

/**
 * Parse `git log -z --format=%x1e<LOG_FORMAT> [--name-status]`. Tiap record: header, lalu
 * (bila ada name-status) `\0\n` diikuti entri name-status yang dipisah `\0`.
 */
export function parseLog(out: string): HistoryEntry[] {
  const entries: HistoryEntry[] = [];
  for (const record of out.split('\x1e')) {
    if (!record.replace(/\0/g, '').trim()) continue;
    const nul = record.indexOf('\0');
    const header = nul === -1 ? record : record.slice(0, nul);
    const [commit = '', parents = '', name = '', email = '', date = '', subject = ''] =
      header.split('\x1f');
    const change = nul === -1 ? undefined : parseNameStatus(record.slice(nul + 1))[0];
    entries.push({
      commit: commit.trim(),
      parents: parents.split(' ').filter(Boolean),
      author: { name, email },
      date,
      subject,
      path: change?.path ?? null,
      status: change?.status ?? null,
    });
  }
  return entries;
}

/** Parse `git blame --porcelain` menjadi rentang baris berurutan per commit. */
export function parseBlame(out: string): BlameResult {
  const ranges: BlameRange[] = [];
  const commits = new Map<string, CommitInfo>();
  const pending = new Map<string, Record<string, string>>();
  let current: string | null = null;
  for (const line of out.split('\n')) {
    if (line.startsWith('\t')) continue; // isi baris file
    const header = /^([0-9a-f]{40}(?:[0-9a-f]{24})?) \d+ (\d+)(?: \d+)?$/.exec(line);
    if (header) {
      const commit = header[1] ?? '';
      const lineNo = Number(header[2]);
      current = commit;
      const last = ranges.at(-1);
      if (last && last.commit === commit && last.start + last.count === lineNo) last.count += 1;
      else ranges.push({ start: lineNo, count: 1, commit });
      if (!commits.has(commit) && !pending.has(commit)) pending.set(commit, {});
      continue;
    }
    const info = current ? pending.get(current) : undefined;
    if (!current || !info) continue;
    const space = line.indexOf(' ');
    const key = space === -1 ? line : line.slice(0, space);
    info[key] = space === -1 ? '' : line.slice(space + 1);
    // `filename` selalu menjadi baris terakhir header sebuah commit.
    if (key === 'filename') {
      commits.set(current, {
        commit: current,
        parents: [],
        author: {
          name: info.author ?? '',
          email: (info['author-mail'] ?? '').replace(/^<|>$/g, ''),
        },
        date: new Date(Number(info['author-time'] ?? 0) * 1000).toISOString(),
        subject: info.summary ?? '',
      });
      pending.delete(current);
    }
  }
  return { ranges, commits };
}

function chunk<T>(items: T[], size: number): T[][] {
  const batches: T[][] = [];
  for (let i = 0; i < items.length; i += size) batches.push(items.slice(i, i + size));
  return batches;
}

function parseLsTree(out: string): Entry[] {
  const entries: Entry[] = [];
  for (const record of out.split('\0')) {
    if (!record) continue;
    const tab = record.indexOf('\t');
    const [mode = '', type = '', sha = ''] = record.slice(0, tab).split(' ');
    if (type !== 'blob' && type !== 'tree' && type !== 'commit') continue;
    entries.push({ path: record.slice(tab + 1), type, mode, sha });
  }
  return entries;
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

function baseEnv(extra: Record<string, string> = {}): Record<string, string> {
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
