import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { UnsafePathError } from '../lib/path-safety.ts';
import { ConflictError, FilesExistError, StorageError } from './errors.ts';
import { gitAt } from './git-env.ts';
import { WorkspaceStorage } from './storage.ts';

const alice = { name: 'Alice', email: 'alice@example.com' };
const bob = { name: 'Bob', email: 'bob@example.com' };

let dataDir: string;
let storage: WorkspaceStorage;
let ws: string;

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), 'ka-storage-'));
  storage = new WorkspaceStorage(dataDir);
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

beforeEach(async () => {
  ws = randomUUID();
  await storage.create(ws, {
    author: alice,
    files: { 'docs/intro.md': '# Halo\n', 'docs/guide/a.md': 'A\n', 'docs/guide/b.md': 'B\n' },
  });
});

function git() {
  return gitAt(storage.paths(ws).gitDir);
}

async function shaOf(filePath: string) {
  return (await storage.readFile(ws, 'main', filePath)).sha;
}

describe('create', () => {
  it('membuat repo bare dengan commit awal dan worktree main', async () => {
    const { gitDir, worktree } = storage.paths(ws);
    expect((await git().raw(['rev-parse', '--is-bare-repository'])).trim()).toBe('true');
    expect(await readFile(path.join(worktree, 'docs', 'intro.md'), 'utf8')).toBe('# Halo\n');
    expect(existsSync(gitDir)).toBe(true);
  });

  it('menolak ID yang bukan UUID (mencegah traversal lewat ID)', () => {
    expect(() => storage.paths('../../etc')).toThrow(StorageError);
  });

  it('menolak membuat workspace yang sudah ada', async () => {
    await expect(storage.create(ws, { author: alice, files: {} })).rejects.toMatchObject({
      code: 'workspace_exists',
    });
  });
});

describe('writeFile', () => {
  it('satu simpan = satu commit dengan author user, dan worktree ikut diperbarui', async () => {
    const base = await shaOf('docs/intro.md');
    const result = await storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/intro.md',
      content: '# Halo dunia\n',
      baseSha: base,
      message: 'docs: ubah intro',
      author: bob,
    });

    expect(result.changed).toBe(true);
    const log = await git().raw(['log', '-1', '--format=%an <%ae>|%cn|%s', 'main']);
    expect(log.trim()).toBe('Bob <bob@example.com>|Bob|docs: ubah intro');
    expect(result.sha).toBe(await shaOf('docs/intro.md'));
    expect(await readFile(path.join(storage.paths(ws).worktree, 'docs/intro.md'), 'utf8')).toBe(
      '# Halo dunia\n',
    );
    // Repo tetap valid menurut git sendiri.
    await expect(git().raw(['fsck', '--strict', '--no-progress'])).resolves.toBeDefined();
  });

  it('membuat file baru dengan baseSha null', async () => {
    const result = await storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/baru/catatan.mdx',
      content: 'baru',
      baseSha: null,
      message: 'docs: tambah catatan',
      author: alice,
    });
    expect(result.path).toBe('docs/baru/catatan.mdx');
    expect((await storage.readFile(ws, 'main', 'docs/baru/catatan.mdx')).content.toString()).toBe(
      'baru',
    );
  });

  it('menyimpan byte apa adanya (CRLF, BOM, tanpa newline akhir)', async () => {
    const content = Buffer.from('﻿baris 1\r\nbaris 2', 'utf8');
    await storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/crlf.md',
      content,
      baseSha: null,
      message: 'test: crlf',
      author: alice,
    });
    expect((await storage.readFile(ws, 'main', 'docs/crlf.md')).content.equals(content)).toBe(true);
    const onDisk = await readFile(path.join(storage.paths(ws).worktree, 'docs/crlf.md'));
    expect(onDisk.equals(content)).toBe(true);
  });

  it('tidak membuat commit bila isi tidak berubah', async () => {
    const before = (await storage.tree(ws, 'main')).commit;
    const result = await storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/intro.md',
      content: '# Halo\n',
      baseSha: await shaOf('docs/intro.md'),
      message: 'tanpa perubahan',
      author: alice,
    });
    expect(result).toMatchObject({ changed: false, commit: before });
  });

  it('menolak path tidak aman sebelum menyentuh git', async () => {
    await expect(
      storage.writeFile(ws, {
        branch: 'main',
        path: '../../luar.md',
        content: 'x',
        baseSha: null,
        message: 'jahat',
        author: alice,
      }),
    ).rejects.toBeInstanceOf(UnsafePathError);
  });

  it('menolak menulis di bawah path yang berupa file, atau menimpa folder', async () => {
    const write = (p: string) =>
      storage.writeFile(ws, {
        branch: 'main',
        path: p,
        content: 'x',
        baseSha: null,
        message: 'x',
        author: alice,
      });
    await expect(write('docs/intro.md/anak.md')).rejects.toMatchObject({ code: 'path_conflict' });
    await expect(write('docs/guide')).rejects.toMatchObject({ code: 'path_conflict' });
  });

  it('menolak branch yang tidak ada atau nama branch berbahaya', async () => {
    const write = (branch: string) =>
      storage.writeFile(ws, {
        branch,
        path: 'docs/x.md',
        content: 'x',
        baseSha: null,
        message: 'x',
        author: alice,
      });
    await expect(write('draft')).rejects.toMatchObject({ code: 'ref_not_found' });
    await expect(write('--upload-pack=evil')).rejects.toMatchObject({ code: 'invalid_ref' });
    await expect(write('a..b')).rejects.toMatchObject({ code: 'invalid_ref' });
  });
});

describe('deteksi konflik (baseSha)', () => {
  it('menolak simpan dengan baseSha usang dan melaporkan SHA saat ini', async () => {
    const base = await shaOf('docs/intro.md');
    await storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/intro.md',
      content: 'versi Alice\n',
      baseSha: base,
      message: 'alice',
      author: alice,
    });
    const current = await shaOf('docs/intro.md');

    const attempt = storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/intro.md',
      content: 'versi Bob\n',
      baseSha: base,
      message: 'bob',
      author: bob,
    });
    await expect(attempt).rejects.toBeInstanceOf(ConflictError);
    await expect(attempt).rejects.toMatchObject({ expectedSha: base, currentSha: current });
    expect((await storage.readFile(ws, 'main', 'docs/intro.md')).content.toString()).toBe(
      'versi Alice\n',
    );
  });

  it('menolak membuat file baru (baseSha null) bila file sudah ada', async () => {
    await expect(
      storage.writeFile(ws, {
        branch: 'main',
        path: 'docs/intro.md',
        content: 'timpa',
        baseSha: null,
        message: 'x',
        author: bob,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('menolak hapus dengan baseSha usang', async () => {
    await expect(
      storage.deleteFile(ws, {
        branch: 'main',
        path: 'docs/intro.md',
        baseSha: '0'.repeat(40),
        message: 'hapus',
        author: bob,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('kunci tulis per workspace', () => {
  it('simpan bersamaan ke file berbeda: semua tercatat, tidak ada yang hilang', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) =>
        storage.writeFile(ws, {
          branch: 'main',
          path: `docs/paralel/${i}.md`,
          content: `isi ${i}\n`,
          baseSha: null,
          message: `docs: paralel ${i}`,
          author: i % 2 ? alice : bob,
        }),
      ),
    );
    expect(results.every((r) => r.changed)).toBe(true);
    const count = await git().raw(['rev-list', '--count', 'main']);
    expect(Number(count)).toBe(9); // commit awal + 8
    const { entries } = await storage.tree(ws, 'main');
    const files = entries.filter((e) => e.type === 'file' && e.path.startsWith('docs/paralel/'));
    expect(files.map((e) => e.path).sort()).toEqual(
      Array.from({ length: 8 }, (_, i) => `docs/paralel/${i}.md`).sort(),
    );
  });

  it('simpan bersamaan ke file yang sama dengan baseSha sama: tepat satu menang', async () => {
    const base = await shaOf('docs/intro.md');
    const outcomes = await Promise.allSettled(
      [alice, bob, alice].map((author, i) =>
        storage.writeFile(ws, {
          branch: 'main',
          path: 'docs/intro.md',
          content: `versi ${i}\n`,
          baseSha: base,
          message: `edit ${i}`,
          author,
        }),
      ),
    );
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    const rejected = outcomes.filter((o) => o.status === 'rejected');
    expect(rejected).toHaveLength(2);
    for (const r of rejected) expect(r.reason).toBeInstanceOf(ConflictError);
  });
});

describe('delete, move, copy', () => {
  it('menghapus file', async () => {
    await storage.deleteFile(ws, {
      branch: 'main',
      path: 'docs/guide/a.md',
      baseSha: await shaOf('docs/guide/a.md'),
      message: 'hapus a',
      author: alice,
    });
    await expect(storage.readFile(ws, 'main', 'docs/guide/a.md')).rejects.toMatchObject({
      code: 'file_not_found',
    });
    expect(existsSync(path.join(storage.paths(ws).worktree, 'docs/guide/a.md'))).toBe(false);
  });

  it('memindah folder beserta isinya dalam satu commit', async () => {
    await storage.moveOrCopy(ws, {
      mode: 'move',
      branch: 'main',
      from: 'docs/guide',
      to: 'docs/panduan',
      message: 'pindah folder',
      author: alice,
    });
    const paths = (await storage.tree(ws, 'main')).entries.map((e) => e.path);
    expect(paths).toContain('docs/panduan/a.md');
    expect(paths).toContain('docs/panduan/b.md');
    expect(paths.some((p) => p.startsWith('docs/guide'))).toBe(false);
  });

  it('menyalin file dan menolak tujuan yang sudah ada', async () => {
    await storage.moveOrCopy(ws, {
      mode: 'copy',
      branch: 'main',
      from: 'docs/intro.md',
      to: 'docs/intro-salinan.md',
      message: 'salin',
      author: alice,
    });
    expect((await storage.readFile(ws, 'main', 'docs/intro-salinan.md')).content.toString()).toBe(
      '# Halo\n',
    );
    await expect(
      storage.moveOrCopy(ws, {
        mode: 'copy',
        branch: 'main',
        from: 'docs/intro.md',
        to: 'docs/guide/a.md',
        message: 'x',
        author: alice,
      }),
    ).rejects.toMatchObject({ code: 'path_conflict' });
  });

  it('menolak memindah folder ke dalam dirinya sendiri', async () => {
    await expect(
      storage.moveOrCopy(ws, {
        mode: 'move',
        branch: 'main',
        from: 'docs',
        to: 'docs/sub',
        message: 'x',
        author: alice,
      }),
    ).rejects.toMatchObject({ code: 'path_conflict' });
  });
});

describe('baca per ref', () => {
  it('membaca versi lama lewat SHA commit', async () => {
    const first = (await storage.tree(ws, 'main')).commit;
    await storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/intro.md',
      content: 'baru\n',
      baseSha: await shaOf('docs/intro.md'),
      message: 'ubah',
      author: alice,
    });
    expect((await storage.readFile(ws, first, 'docs/intro.md')).content.toString()).toBe(
      '# Halo\n',
    );
  });

  it('tree memuat file dan folder', async () => {
    const { entries } = await storage.tree(ws, 'main');
    expect(entries).toContainEqual(expect.objectContaining({ path: 'docs/guide', type: 'dir' }));
    expect(entries).toContainEqual(
      expect.objectContaining({ path: 'docs/intro.md', type: 'file', size: 7 }),
    );
  });

  it('archive memindah workspace ke trash, bukan menghapus', async () => {
    const target = await storage.archive(ws);
    expect(existsSync(storage.paths(ws).root)).toBe(false);
    expect(existsSync(path.join(target, 'repo.git'))).toBe(true);
  });
});

describe('hapus folder', () => {
  it('menghapus seluruh isi folder dalam satu commit, dengan baseSha = SHA tree', async () => {
    const before = Number(await git().raw(['rev-list', '--count', 'main']));
    const folder = (await storage.tree(ws, 'main')).entries.find((e) => e.path === 'docs/guide');
    expect(folder?.type).toBe('dir');
    await storage.deleteFile(ws, {
      branch: 'main',
      path: 'docs/guide',
      baseSha: folder?.sha ?? '',
      message: 'hapus folder',
      author: alice,
    });
    const paths = (await storage.tree(ws, 'main')).entries.map((e) => e.path);
    expect(paths.some((p) => p.startsWith('docs/guide'))).toBe(false);
    expect(paths).toContain('docs/intro.md');
    expect(Number(await git().raw(['rev-list', '--count', 'main']))).toBe(before + 1);
  });

  it('menolak bila isi folder berubah sejak dibaca', async () => {
    const folder = (await storage.tree(ws, 'main')).entries.find((e) => e.path === 'docs/guide');
    await storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/guide/baru.md',
      content: 'baru',
      baseSha: null,
      message: 'tambah',
      author: bob,
    });
    await expect(
      storage.deleteFile(ws, {
        branch: 'main',
        path: 'docs/guide',
        baseSha: folder?.sha ?? '',
        message: 'hapus folder',
        author: alice,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('addFiles', () => {
  const satu = { name: 'satu.md', content: Buffer.from('# Satu\r\n') };
  const files = [satu, { name: 'dua.mdx', content: Buffer.from('# Dua\n') }];
  const upload = (dir: string, list = files, branch = 'main') =>
    storage.addFiles(ws, { branch, dir, files: list, message: 'docs: unggah', author: alice });

  it('menulis semua file dalam satu commit, isi byte-identik', async () => {
    const before = await storage.headCommit(ws, 'main');
    const result = await upload('docs/baru');
    expect(result.files.map((f) => f.path)).toEqual(['docs/baru/satu.md', 'docs/baru/dua.mdx']);
    const parents = (await git().raw(['rev-list', '--parents', '-n', '1', result.commit])).trim();
    expect(parents).toBe(`${result.commit} ${before}`);
    const read = await storage.readFile(ws, 'main', 'docs/baru/satu.md');
    expect(read.content.toString()).toBe('# Satu\r\n');
    expect(read.sha).toBe(result.files[0]?.sha);
    const { worktree } = storage.paths(ws);
    expect(existsSync(path.join(worktree, 'docs', 'baru', 'dua.mdx'))).toBe(true);
  });

  it('dir kosong = root workspace', async () => {
    const result = await upload('', [{ name: 'README.md', content: Buffer.from('x') }]);
    expect(result.files[0]?.path).toBe('README.md');
  });

  it('menolak seluruh unggahan bila ada yang sudah ada, tanpa menulis apa pun', async () => {
    const before = await storage.headCommit(ws, 'main');
    const list = [
      { name: 'baru.md', content: Buffer.from('x') },
      { name: 'intro.md', content: Buffer.from('timpa?') },
    ];
    const error = await upload('docs', list).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(FilesExistError);
    expect((error as FilesExistError).paths).toEqual(['docs/intro.md']);
    expect(await storage.headCommit(ws, 'main')).toBe(before);
    expect((await storage.readFile(ws, 'main', 'docs/intro.md')).content.toString()).toBe(
      '# Halo\n',
    );
  });

  it('menolak path tidak aman, nama ganda, dan tujuan yang berupa file', async () => {
    await expect(upload('../luar')).rejects.toBeInstanceOf(UnsafePathError);
    await expect(
      upload('docs', [{ name: '../x.md', content: Buffer.from('x') }]),
    ).rejects.toMatchObject({ code: 'path_conflict' });
    await expect(upload('docs', [satu, satu])).rejects.toMatchObject({
      code: 'path_conflict',
    });
    await expect(upload('docs/intro.md')).rejects.toMatchObject({ code: 'path_conflict' });
  });

  it('unggah ke branch lain tidak menyentuh main', async () => {
    await storage.createBranch(ws, { name: 'draf', from: 'main' });
    const main = await storage.headCommit(ws, 'main');
    await upload('docs', files, 'draf');
    expect(await storage.headCommit(ws, 'main')).toBe(main);
    expect((await storage.readFile(ws, 'draf', 'docs/satu.md')).content.toString()).toBe(
      '# Satu\r\n',
    );
  });
});
