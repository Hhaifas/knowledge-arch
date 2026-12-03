import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { isBranchName } from '../git/refs.ts';
import { gitEnv } from '../git/git-env.ts';
import { normalizeWorkspacePath } from '../lib/path-safety.ts';

export interface ImportLimits {
  /** Batas ukuran per file setelah diekstrak. */
  maxFileBytes: number;
  /** Batas total ukuran setelah diekstrak (mencegah zip bomb). */
  maxTotalBytes: number;
  maxFiles: number;
}

export const DEFAULT_IMPORT_LIMITS: ImportLimits = {
  maxFileBytes: 10 * 1024 * 1024,
  maxTotalBytes: 200 * 1024 * 1024,
  maxFiles: 5000,
};

export interface Skipped {
  path: string;
  reason: 'unsafe_path' | 'too_large' | 'ignored';
}

export interface ImportedFiles {
  files: Record<string, Buffer>;
  skipped: Skipped[];
  /** true bila semua path dipindah ke bawah `docs/` (sumber tanpa folder docs/). */
  movedIntoDocs: boolean;
}

export class ImportError extends Error {
  constructor(
    readonly code:
      | 'invalid_zip'
      | 'too_many_files'
      | 'too_large'
      | 'empty'
      | 'invalid_url'
      | 'invalid_ref'
      | 'clone_failed'
      | 'subdir_not_found',
    message: string,
  ) {
    super(message);
    this.name = 'ImportError';
  }
}

// Folder/berkas yang tidak pernah diimpor: metadata VCS/OS dan dependensi.
const IGNORED = /(^|\/)(\.git|node_modules|__MACOSX|\.DS_Store|Thumbs\.db)(\/|$)/;

/** Folder teratas bersama (mis. `repo-main/` pada ZIP unduhan GitHub), atau null. */
function commonRoot(paths: string[]): string | null {
  let root: string | null = null;
  for (const p of paths) {
    const slash = p.indexOf('/');
    if (slash === -1) return null;
    const top = p.slice(0, slash);
    if (root === null) root = top;
    else if (root !== top) return null;
  }
  return root;
}

/**
 * Saring dan normalisasi daftar file mentah dari sumber impor: path aman (path-safety yang
 * sama dengan API), batas ukuran, folder teratas tunggal dibuang, opsional hanya subfolder,
 * dan dipindah ke `docs/` bila sumber tidak punya folder docs/ (konvensi Docusaurus).
 */
export function prepareFiles(
  raw: { path: string; content: Buffer }[],
  options: { subdir?: string | undefined; limits?: ImportLimits } = {},
): ImportedFiles {
  const limits = options.limits ?? DEFAULT_IMPORT_LIMITS;
  const skipped: Skipped[] = [];
  let entries = raw
    .map((e) => ({ ...e, path: e.path.replace(/\\/g, '/').replace(/^\/+/, '') }))
    .filter((e) => {
      if (!IGNORED.test(e.path)) return true;
      skipped.push({ path: e.path, reason: 'ignored' });
      return false;
    });
  const root = commonRoot(entries.map((e) => e.path));
  if (root !== null) entries = entries.map((e) => ({ ...e, path: e.path.slice(root.length + 1) }));
  if (options.subdir) {
    const prefix = `${options.subdir.replace(/^\/+|\/+$/g, '')}/`;
    entries = entries.filter((e) => e.path.startsWith(prefix));
    if (entries.length === 0) {
      throw new ImportError('subdir_not_found', `Folder tidak ditemukan: ${options.subdir}`);
    }
    entries = entries.map((e) => ({ ...e, path: e.path.slice(prefix.length) }));
  }

  const files: Record<string, Buffer> = {};
  let total = 0;
  for (const entry of entries) {
    let safe: string;
    try {
      safe = normalizeWorkspacePath(entry.path);
    } catch {
      skipped.push({ path: entry.path, reason: 'unsafe_path' });
      continue;
    }
    if (entry.content.byteLength > limits.maxFileBytes) {
      skipped.push({ path: entry.path, reason: 'too_large' });
      continue;
    }
    total += entry.content.byteLength;
    if (total > limits.maxTotalBytes) {
      throw new ImportError('too_large', 'Total ukuran impor melebihi batas');
    }
    files[safe] = entry.content;
  }
  const paths = Object.keys(files);
  if (paths.length === 0) throw new ImportError('empty', 'Tidak ada file yang bisa diimpor');
  if (paths.length > limits.maxFiles) {
    throw new ImportError('too_many_files', `Lebih dari ${limits.maxFiles} file`);
  }
  const movedIntoDocs = !paths.some((p) => p.startsWith('docs/'));
  if (!movedIntoDocs) return { files, skipped, movedIntoDocs };
  const moved: Record<string, Buffer> = {};
  for (const [p, content] of Object.entries(files))
    moved[normalizeWorkspacePath(`docs/${p}`)] = content;
  return { files: moved, skipped, movedIntoDocs };
}

/** Ekstrak ZIP di memori; ukuran yang dideklarasikan dicek sebelum didekompresi. */
export function filesFromZip(
  zip: Uint8Array,
  options: { subdir?: string | undefined; limits?: ImportLimits } = {},
): ImportedFiles {
  const limits = options.limits ?? DEFAULT_IMPORT_LIMITS;
  let declaredTotal = 0;
  let count = 0;
  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(zip, {
      filter: (file) => {
        if (file.name.endsWith('/')) return false; // folder
        count++;
        if (count > limits.maxFiles) {
          throw new ImportError('too_many_files', `Lebih dari ${limits.maxFiles} file`);
        }
        // Entri yang terlalu besar dilewati (tidak didekompresi); total dibatasi.
        if (file.originalSize > limits.maxFileBytes) return false;
        declaredTotal += file.originalSize;
        if (declaredTotal > limits.maxTotalBytes) {
          throw new ImportError('too_large', 'Total ukuran impor melebihi batas');
        }
        return true;
      },
    });
  } catch (error) {
    if (error instanceof ImportError) throw error;
    throw new ImportError('invalid_zip', 'Berkas bukan ZIP yang valid');
  }
  const raw = Object.entries(extracted).map(([name, data]) => ({
    path: name,
    content: Buffer.from(data.buffer, data.byteOffset, data.byteLength),
  }));
  return prepareFiles(raw, options);
}

const GITHUB_URL =
  /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/;

/** Hanya repo GitHub publik lewat HTTPS (cegah SSRF ke host internal atau protokol lain). */
export function parseGithubUrl(url: string): { owner: string; repo: string; url: string } {
  const match = GITHUB_URL.exec(url.trim());
  if (!match?.[1] || !match[2] || match[2] === '.' || match[2] === '..') {
    throw new ImportError('invalid_url', 'Gunakan URL https://github.com/<pemilik>/<repo>');
  }
  return { owner: match[1], repo: match[2], url: `https://github.com/${match[1]}/${match[2]}.git` };
}

export type Cloner = (url: string, ref: string | undefined, dir: string) => Promise<void>;

/** `git clone --depth 1` dengan env terisolasi, hanya HTTPS, tanpa submodule, batas waktu. */
export const gitClone: Cloner = (url, ref, dir) =>
  new Promise((resolve, reject) => {
    const args = [
      '-c',
      'protocol.allow=never',
      '-c',
      'protocol.https.allow=always',
      '-c',
      'core.symlinks=false',
      '-c',
      'http.followRedirects=false',
      'clone',
      '--depth=1',
      '--single-branch',
      '--no-tags',
      ...(ref ? ['--branch', ref] : []),
      '--',
      url,
      dir,
    ];
    execFile(
      'git',
      args,
      {
        env: { ...gitEnv(), GIT_LFS_SKIP_SMUDGE: '1' },
        timeout: 120_000,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
      },
      (error, _stdout, stderr) => {
        if (error) reject(new ImportError('clone_failed', stderr.trim().split('\n').at(-1) ?? ''));
        else resolve();
      },
    );
  });

async function walk(
  dir: string,
  base: string,
  limits: ImportLimits,
  out: { path: string; content: Buffer }[],
) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(base, full).split(path.sep).join('/');
    if (IGNORED.test(rel)) continue;
    const info = await lstat(full);
    if (info.isSymbolicLink()) continue;
    if (info.isDirectory()) await walk(full, base, limits, out);
    else if (info.isFile()) {
      if (out.length >= limits.maxFiles) {
        throw new ImportError('too_many_files', `Lebih dari ${limits.maxFiles} file`);
      }
      // Berkas terlalu besar tidak dibaca; prepareFiles mencatatnya sebagai dilewati.
      out.push({
        path: rel,
        content:
          info.size > limits.maxFileBytes
            ? Buffer.alloc(limits.maxFileBytes + 1)
            : await readFile(full),
      });
    }
  }
}

/** Klon repo GitHub publik (snapshot, tanpa riwayat) lalu siapkan file-nya. */
export async function filesFromGithub(
  url: string,
  options: {
    ref?: string | undefined;
    subdir?: string | undefined;
    limits?: ImportLimits;
    clone?: Cloner;
  } = {},
): Promise<ImportedFiles & { source: string }> {
  const repo = parseGithubUrl(url);
  if (options.ref && (!isBranchName(options.ref) || options.ref.startsWith('-'))) {
    throw new ImportError('invalid_ref', `Branch/tag tidak valid: ${options.ref}`);
  }
  const limits = options.limits ?? DEFAULT_IMPORT_LIMITS;
  const scratch = path.join(os.tmpdir(), `ka-import-${randomUUID()}`);
  await mkdir(scratch, { recursive: true });
  try {
    const dir = path.join(scratch, 'repo');
    await (options.clone ?? gitClone)(repo.url, options.ref, dir);
    const raw: { path: string; content: Buffer }[] = [];
    await walk(dir, dir, limits, raw);
    // Isi klon sudah berada di root (tanpa folder teratas pembungkus seperti ZIP).
    const prepared = prepareFiles(
      raw.map((r) => ({ ...r, path: `repo/${r.path}` })),
      { subdir: options.subdir, limits },
    );
    return { ...prepared, source: `${repo.owner}/${repo.repo}` };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}
