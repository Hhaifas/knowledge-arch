import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ConflictError, MergeConflictError } from './errors.ts';
import { parseBlame, parseLog, parseNameStatus } from './parse.ts';
import { WorkspaceStorage } from './storage.ts';

const alice = { name: 'Alice', email: 'alice@example.com' };
const bob = { name: 'Bob', email: 'bob@example.com' };

let dataDir: string;
let storage: WorkspaceStorage;
let ws: string;

beforeAll(async () => {
  dataDir = await mkdtemp(path.join(os.tmpdir(), 'ka-history-'));
  storage = new WorkspaceStorage(dataDir);
});

afterAll(async () => {
  await rm(dataDir, { recursive: true, force: true });
});

beforeEach(async () => {
  ws = randomUUID();
  await storage.create(ws, {
    author: alice,
    files: { 'docs/intro.md': 'satu\ndua\ntiga\n', 'docs/lain.md': 'lain\n' },
  });
});

async function write(file: string, content: string, author = alice, branch = 'main') {
  const current = await storage.readFile(ws, branch, file).catch(() => null);
  return storage.writeFile(ws, {
    branch,
    path: file,
    content,
    baseSha: current?.sha ?? null,
    message: `ubah ${file}`,
    author,
  });
}

describe('parser', () => {
  it('name-status termasuk rename', () => {
    expect(parseNameStatus('M\0a.md\0R087\0lama.md\0baru.md\0A\0c d.md\0')).toEqual([
      { status: 'modified', path: 'a.md' },
      { status: 'renamed', path: 'baru.md', oldPath: 'lama.md' },
      { status: 'added', path: 'c d.md' },
    ]);
  });

  it('log dengan dan tanpa name-status', () => {
    const sha = 'a'.repeat(40);
    const header = `${sha}\x1f${'b'.repeat(40)}\x1fAlice\x1fa@x\x1f2026-10-30T10:00:00+07:00\x1fpesan`;
    expect(parseLog(`\x1e${header}\0\nM\0docs/a.md\0`)).toEqual([
      {
        commit: sha,
        parents: ['b'.repeat(40)],
        author: { name: 'Alice', email: 'a@x' },
        date: '2026-10-30T10:00:00+07:00',
        subject: 'pesan',
        path: 'docs/a.md',
        status: 'modified',
      },
    ]);
    expect(parseLog(`\x1e${header}\0`)[0]?.path).toBeNull();
  });

  it('blame porcelain menjadi rentang', () => {
    const a = 'a'.repeat(40);
    const b = 'b'.repeat(40);
    const out = [
      `${a} 1 1 2`,
      'author Alice',
      'author-mail <a@x>',
      'author-time 1793342934',
      'summary awal',
      'filename f.md',
      '\tsatu',
      `${a} 2 2`,
      '\tdua',
      `${b} 3 3 1`,
      'author Bob',
      'author-mail <b@x>',
      'author-time 1793342999',
      'summary ubah',
      'filename f.md',
      '\ttiga',
    ].join('\n');
    const { ranges, commits } = parseBlame(out);
    expect(ranges).toEqual([
      { start: 1, count: 2, commit: a },
      { start: 3, count: 1, commit: b },
    ]);
    expect(commits.get(b)?.author).toEqual({ name: 'Bob', email: 'b@x' });
  });
});

describe('riwayat, diff, blame', () => {
  it('riwayat file terbaru dulu, mengikuti rename', async () => {
    await write('docs/intro.md', 'satu\ndua diubah\ntiga\n', bob);
    await storage.moveOrCopy(ws, {
      mode: 'move',
      branch: 'main',
      from: 'docs/intro.md',
      to: 'docs/mulai.md',
      message: 'rename',
      author: alice,
    });
    await write('docs/lain.md', 'tidak terkait\n');

    const { entries } = await storage.history(ws, {
      ref: 'main',
      path: 'docs/mulai.md',
      limit: 10,
    });
    expect(entries.map((e) => [e.subject, e.path, e.status])).toEqual([
      ['rename', 'docs/mulai.md', 'renamed'],
      ['ubah docs/intro.md', 'docs/intro.md', 'modified'],
      ['chore: inisialisasi workspace', 'docs/intro.md', 'added'],
    ]);
    expect(entries[1]?.author).toEqual(bob);

    const all = await storage.history(ws, { ref: 'main', limit: 2 });
    expect(all.entries).toHaveLength(2);
    expect(all.entries[0]?.subject).toBe('ubah docs/lain.md');
  });

  it('diff antar commit dan blame per baris', async () => {
    const first = await storage.headCommit(ws, 'main');
    const second = await write('docs/intro.md', 'satu\ndua diubah\ntiga\n', bob);
    const diff = await storage.diff(ws, { from: first, to: 'main' });
    expect(diff.files).toEqual([{ status: 'modified', path: 'docs/intro.md' }]);

    const blame = await storage.blame(ws, 'main', 'docs/intro.md');
    expect(blame.ranges).toEqual([
      { start: 1, count: 1, commit: first },
      { start: 2, count: 1, commit: second.commit },
      { start: 3, count: 1, commit: first },
    ]);
    expect(blame.commits.get(second.commit)?.author).toEqual(bob);
  });
});

describe('restore', () => {
  it('mengembalikan isi versi lama sebagai commit baru (byte identik)', async () => {
    const first = await storage.headCommit(ws, 'main');
    const changed = await write('docs/intro.md', 'isi baru\r\n');
    const restored = await storage.restoreFile(ws, {
      branch: 'main',
      path: 'docs/intro.md',
      from: first,
      baseSha: changed.sha,
      message: 'pulihkan',
      author: bob,
    });
    expect(restored.changed).toBe(true);
    const file = await storage.readFile(ws, 'main', 'docs/intro.md');
    expect(file.content.toString()).toBe('satu\ndua\ntiga\n');
    const worktree = path.join(storage.paths(ws).worktree, 'docs', 'intro.md');
    expect(await readFile(worktree, 'utf8')).toBe('satu\ndua\ntiga\n');
  });

  it('memulihkan file yang sudah dihapus atau di-rename (sourcePath)', async () => {
    const first = await storage.headCommit(ws, 'main');
    const { sha } = await storage.readFile(ws, 'main', 'docs/lain.md');
    await storage.deleteFile(ws, {
      branch: 'main',
      path: 'docs/lain.md',
      baseSha: sha,
      message: 'hapus',
      author: alice,
    });
    await storage.restoreFile(ws, {
      branch: 'main',
      path: 'docs/lain-lagi.md',
      sourcePath: 'docs/lain.md',
      from: first,
      baseSha: null,
      message: 'pulihkan',
      author: alice,
    });
    expect((await storage.readFile(ws, 'main', 'docs/lain-lagi.md')).content.toString()).toBe(
      'lain\n',
    );
  });

  it('menolak bila file berubah sejak dilihat', async () => {
    const first = await storage.headCommit(ws, 'main');
    const { sha } = await storage.readFile(ws, 'main', 'docs/intro.md');
    await write('docs/intro.md', 'diubah orang lain\n', bob);
    await expect(
      storage.restoreFile(ws, {
        branch: 'main',
        path: 'docs/intro.md',
        from: first,
        baseSha: sha,
        message: 'pulihkan',
        author: alice,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('aset', () => {
  it('nama unik tanpa menimpa file yang ada', async () => {
    const add = () =>
      storage.addAsset(ws, {
        branch: 'main',
        dir: 'docs/assets',
        name: 'gambar.png',
        content: Buffer.from([1, 2, 3]),
        message: (p) => `aset ${p}`,
        author: alice,
      });
    expect((await add()).path).toBe('docs/assets/gambar.png');
    expect((await add()).path).toBe('docs/assets/gambar-1.png');
    expect((await add()).path).toBe('docs/assets/gambar-2.png');
    const file = await storage.readFile(ws, 'main', 'docs/assets/gambar-1.png');
    expect([...file.content]).toEqual([1, 2, 3]);
  });

  it('menolak folder tujuan yang berupa file', async () => {
    await expect(
      storage.addAsset(ws, {
        branch: 'main',
        dir: 'docs/intro.md',
        name: 'a.png',
        content: Buffer.from([1]),
        message: () => 'x',
        author: alice,
      }),
    ).rejects.toMatchObject({ code: 'path_conflict' });
  });
});

describe('branch dan publish', () => {
  it('buat branch, edit, lalu publish sebagai commit merge ke main', async () => {
    await storage.createBranch(ws, { name: 'draf/bab-1', from: 'main' });
    await write('docs/intro.md', 'satu\ndua dari branch\ntiga\n', bob, 'draf/bab-1');
    // main tidak berubah dan worktree reader tetap versi main.
    expect((await storage.readFile(ws, 'main', 'docs/intro.md')).content.toString()).toBe(
      'satu\ndua\ntiga\n',
    );
    await write('docs/lain.md', 'main juga berubah\n'); // perubahan lain di main: tetap bisa merge

    const branch = (await storage.branches(ws)).find((b) => b.name === 'draf/bab-1');
    expect(branch).toMatchObject({ ahead: 1, behind: 1 });
    const result = await storage.publish(ws, {
      branch: 'draf/bab-1',
      expected: branch?.commit ?? '',
      message: 'Publish draf/bab-1',
      author: alice,
      deleteBranch: true,
    });
    expect(result.files).toEqual([{ status: 'modified', path: 'docs/intro.md' }]);
    expect(result.branchDeleted).toBe(true);

    const worktree = path.join(storage.paths(ws).worktree, 'docs');
    expect(await readFile(path.join(worktree, 'intro.md'), 'utf8')).toBe(
      'satu\ndua dari branch\ntiga\n',
    );
    expect(await readFile(path.join(worktree, 'lain.md'), 'utf8')).toBe('main juga berubah\n');
    const [merge] = (await storage.history(ws, { ref: 'main', limit: 1 })).entries;
    expect(merge?.parents).toHaveLength(2);
    expect((await storage.branches(ws)).map((b) => b.name)).toEqual(['main']);
  });

  it('konflik merge dilaporkan per file dan main tidak berubah', async () => {
    await storage.createBranch(ws, { name: 'draf', from: 'main' });
    await write('docs/intro.md', 'satu\nversi branch\ntiga\n', bob, 'draf');
    await write('docs/intro.md', 'satu\nversi main\ntiga\n');
    const before = await storage.headCommit(ws, 'main');
    const head = await storage.headCommit(ws, 'draf');
    const attempt = storage.publish(ws, {
      branch: 'draf',
      expected: head,
      message: 'publish',
      author: alice,
      deleteBranch: false,
    });
    await expect(attempt).rejects.toBeInstanceOf(MergeConflictError);
    await expect(attempt).rejects.toMatchObject({ paths: ['docs/intro.md'] });
    expect(await storage.headCommit(ws, 'main')).toBe(before);
  });

  it('menolak publish bila branch bergeser sejak ditinjau, atau tidak ada perubahan', async () => {
    await storage.createBranch(ws, { name: 'draf', from: 'main' });
    const reviewed = await storage.headCommit(ws, 'draf');
    await expect(
      storage.publish(ws, {
        branch: 'draf',
        expected: reviewed,
        message: 'publish',
        author: alice,
        deleteBranch: false,
      }),
    ).rejects.toMatchObject({ code: 'nothing_to_publish' });
    await write('docs/intro.md', 'baru\n', bob, 'draf');
    await expect(
      storage.publish(ws, {
        branch: 'draf',
        expected: reviewed,
        message: 'publish',
        author: alice,
        deleteBranch: false,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('nama branch: duplikat, bentrok prefiks, dan main dilindungi', async () => {
    await storage.createBranch(ws, { name: 'draf', from: 'main' });
    await expect(storage.createBranch(ws, { name: 'draf', from: 'main' })).rejects.toMatchObject({
      code: 'branch_exists',
    });
    await expect(storage.createBranch(ws, { name: 'draf/a', from: 'main' })).rejects.toMatchObject({
      code: 'branch_exists',
    });
    await expect(storage.createBranch(ws, { name: '../x', from: 'main' })).rejects.toMatchObject({
      code: 'invalid_ref',
    });
    const main = await storage.headCommit(ws, 'main');
    await expect(storage.deleteBranch(ws, { name: 'main', expected: main })).rejects.toMatchObject({
      code: 'protected_branch',
    });
    await storage.deleteBranch(ws, { name: 'draf', expected: main });
    expect((await storage.branches(ws)).map((b) => b.name)).toEqual(['main']);
  });
});
