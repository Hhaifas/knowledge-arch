import { execFile, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { SimpleGit } from 'simple-git';
import { ConflictError, StorageError } from './errors.ts';
import { authorEnv, baseEnv, gitAt } from './git-env.ts';
import { LOG_FORMAT, chunk, parseBlame, parseLog, parseLsTree, parseNameStatus } from './parse.ts';
import { ZERO_OID, assertBranchName, assertReadableRef, isCommitSha } from './refs.ts';
import type {
  Author,
  BlameResult,
  Change,
  CommitInfo,
  CommitResult,
  Entry,
  FileChange,
  Head,
  HistoryEntry,
  MergeResult,
  RemoteTarget,
  TreeEntry,
} from './types.ts';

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

  /** Entri symlink (120000) dan submodule (160000) di seluruh tree commit. */
  async specialEntries(commit: string): Promise<{ path: string; mode: string }[]> {
    const out = await this.#git().raw(['ls-tree', '-r', '-z', '--full-tree', commit]);
    return parseLsTree(out)
      .filter((e) => e.mode === '120000' || e.mode === '160000')
      .map(({ path, mode }) => ({ path, mode }));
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
   * Baca banyak blob dengan satu proses `git cat-file --batch` (jauh lebih cepat daripada satu
   * proses per blob, terutama di Windows). Blob yang tidak ada dilewati.
   */
  async readBlobs(shas: string[]): Promise<Map<string, Buffer>> {
    const result = new Map<string, Buffer>();
    const unique = [...new Set(shas)];
    if (unique.length === 0) return result;
    const out = await new Promise<Buffer>((resolve, reject) => {
      const child = spawn('git', [`--git-dir=${this.gitDir}`, 'cat-file', '--batch'], {
        env: baseEnv(),
        windowsHide: true,
      });
      const chunks: Buffer[] = [];
      child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve(Buffer.concat(chunks));
        else reject(new Error(`git cat-file gagal (${code})`));
      });
      child.stdin.end(`${unique.join('\n')}\n`);
    });
    let pos = 0;
    while (pos < out.length) {
      const eol = out.indexOf(0x0a, pos);
      if (eol === -1) break;
      const [sha, type, size] = out.subarray(pos, eol).toString('utf8').split(' ');
      pos = eol + 1;
      if (type === 'missing' || !sha || size === undefined) continue;
      const length = Number(size);
      result.set(sha, out.subarray(pos, pos + length));
      pos += length + 1; // isi + newline penutup
    }
    return result;
  }

  /**
   * Author per file dari `limit` commit terakhir: semua author dan yang terbaru. Satu proses
   * git untuk seluruh repo (dipakai filter author di pencarian).
   */
  async fileAuthors(
    ref: string,
    limit = 2000,
  ): Promise<Map<string, { authors: string[]; last: string }>> {
    const out = await this.#git().raw([
      '-c',
      'core.quotePath=false',
      'log',
      `--max-count=${limit}`,
      '--format=%x1e%an',
      '--name-only',
      ref,
      '--',
    ]);
    const result = new Map<string, { authors: string[]; last: string }>();
    for (const record of out.split('\x1e')) {
      const [author, ...files] = record.split('\n');
      if (!author) continue;
      for (const file of files) {
        if (!file) continue;
        const entry = result.get(file);
        if (!entry) result.set(file, { authors: [author], last: author });
        else if (!entry.authors.includes(author)) entry.authors.push(author);
      }
    }
    return result;
  }

  /** Waktu commit (author, ISO 8601) terakhir yang mengubah setiap file pada `ref`. */
  async fileUpdatedAt(ref: string, limit = 5000): Promise<Map<string, string>> {
    const out = await this.#git().raw([
      '-c',
      'core.quotePath=false',
      'log',
      `--max-count=${limit}`,
      '--format=%x1e%aI',
      '--name-only',
      ref,
      '--',
    ]);
    const result = new Map<string, string>();
    for (const record of out.split('\x1e')) {
      const [date, ...files] = record.split('\n');
      if (!date) continue;
      // Log terbaru dulu: kemunculan pertama = perubahan terakhir.
      for (const file of files) if (file && !result.has(file)) result.set(file, date);
    }
    return result;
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

  /** Arsip ZIP isi tree sebuah commit (`git archive`), dialirkan dari stdout proses git. */
  archiveZip(commit: string): NodeJS.ReadableStream {
    const child = spawn('git', [`--git-dir=${this.gitDir}`, 'archive', '--format=zip', commit], {
      env: baseEnv(),
      windowsHide: true,
    });
    child.stderr.resume();
    return child.stdout;
  }

  /**
   * Ambil `branch` dari remote ke `refs/remote-sync/<branch>` (bukan refs/heads, agar tidak
   * pernah menimpa branch lokal). Kredensial lewat env `GIT_CONFIG_*`, bukan argumen
   * (argumen proses terlihat oleh pengguna lain di mesin yang sama).
   */
  async fetchRemote(remote: RemoteTarget, branch: string): Promise<string | null> {
    assertBranchName(branch);
    const ref = `refs/remote-sync/${branch}`;
    try {
      await this.#network(
        ['fetch', '--no-tags', remote.url, `+refs/heads/${branch}:${ref}`],
        remote,
        [0],
      );
    } catch (error) {
      // Branch belum ada di remote (repo kosong atau branch baru): bukan kegagalan.
      if (error instanceof StorageError && /couldn't find remote ref/i.test(error.message)) {
        return null;
      }
      throw error;
    }
    const { code, stdout } = await this.#run(
      ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
      [0, 1],
    );
    return code === 0 ? stdout.trim() : null;
  }

  /** Push branch ke remote tanpa force; ditolak (non-fast-forward) → false. */
  async pushRemote(remote: RemoteTarget, branch: string): Promise<boolean> {
    assertBranchName(branch);
    const { code } = await this.#network(
      ['push', '--porcelain', remote.url, `refs/heads/${branch}:refs/heads/${branch}`],
      remote,
      [0, 1],
    );
    return code === 0;
  }

  #network(
    args: string[],
    remote: RemoteTarget,
    okCodes: number[],
  ): Promise<{ code: number; stdout: string }> {
    const env: Record<string, string> = {
      ...baseEnv(),
      GIT_ASKPASS: '',
      GIT_LFS_SKIP_SMUDGE: '1',
      GIT_CONFIG_COUNT: '2',
      GIT_CONFIG_KEY_0: 'protocol.allow',
      GIT_CONFIG_VALUE_0: remote.allowFile ? 'always' : 'never',
      GIT_CONFIG_KEY_1: 'protocol.https.allow',
      GIT_CONFIG_VALUE_1: 'always',
    };
    if (remote.token) {
      const basic = Buffer.from(`x-access-token:${remote.token}`).toString('base64');
      env.GIT_CONFIG_COUNT = '3';
      env.GIT_CONFIG_KEY_2 = 'http.extraHeader';
      env.GIT_CONFIG_VALUE_2 = `Authorization: Basic ${basic}`;
    }
    return new Promise((resolve, reject) => {
      execFile(
        'git',
        [`--git-dir=${this.gitDir}`, ...args],
        { env, timeout: 120_000, maxBuffer: 16 * 1024 * 1024, windowsHide: true },
        (error, stdout, stderr) => {
          const code = error ? (typeof error.code === 'number' ? error.code : -1) : 0;
          if (okCodes.includes(code)) resolve({ code, stdout });
          // Pesan git bisa memuat URL; token tidak pernah ada di URL (lihat extraHeader).
          else reject(new StorageError('remote_failed', stderr.trim().split('\n').at(-1) ?? ''));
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

/**
 * Gabung tiga arah teks (`git merge-file`), tanpa repo. `clean: false` berarti ada bagian
 * yang bentrok; `text` lalu berisi penanda konflik dan tidak boleh dipakai otomatis.
 */
export async function mergeText(
  base: string,
  ours: string,
  theirs: string,
): Promise<{ clean: boolean; text: string }> {
  const dir = path.join(os.tmpdir(), `ka-merge-${randomUUID()}`);
  await mkdir(dir, { recursive: true });
  try {
    const files = { ours, base, theirs };
    await Promise.all(
      Object.entries(files).map(([name, text]) => writeFile(path.join(dir, name), text)),
    );
    return await new Promise((resolve, reject) => {
      execFile(
        'git',
        ['merge-file', '-p', ...Object.keys(files).map((name) => path.join(dir, name))],
        { env: baseEnv(), maxBuffer: 64 * 1024 * 1024, windowsHide: true },
        (error, stdout, stderr) => {
          // Kode keluar = jumlah konflik (positif) atau negatif untuk error.
          const code = error ? (typeof error.code === 'number' ? error.code : -1) : 0;
          if (code >= 0 && code < 128) resolve({ clean: code === 0, text: stdout });
          else reject(new Error(`git merge-file gagal (${code}): ${stderr.trim()}`));
        },
      );
    });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
