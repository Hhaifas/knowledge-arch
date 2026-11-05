import { describe, expect, it } from 'vitest';
import { ApiError, encodePath } from './api';
import { createDraftStore, draftDecision } from './drafts';
import {
  dirname,
  fileKind,
  isSameOrInside,
  joinPath,
  newDocumentContent,
  titleFromFilename,
  validateName,
} from './paths';
import { authErrorKey, nameFromEmail } from './auth';
import { DEFAULT_READER_URL, readerPathFor, readerSiteUrl } from './reader-url';
import { ancestorDirs, buildTree } from './tree';

describe('buildTree', () => {
  it('menyusun pohon: folder dulu, urutan angka alami, sha folder dipakai', () => {
    const tree = buildTree([
      { path: 'docs', type: 'dir', sha: 'd1', size: null },
      { path: 'docs/b.md', type: 'file', sha: 'f1', size: 1 },
      { path: 'docs/10-z.md', type: 'file', sha: 'f2', size: 1 },
      { path: 'docs/2-a.md', type: 'file', sha: 'f3', size: 1 },
      { path: 'docs/sub', type: 'dir', sha: 'd2', size: null },
      { path: 'docs/sub/x.md', type: 'file', sha: 'f4', size: 1 },
      { path: 'README.md', type: 'file', sha: 'f5', size: 1 },
    ]);
    expect(tree.map((n) => n.path)).toEqual(['docs', 'README.md']);
    const docs = tree[0];
    expect(docs?.sha).toBe('d1');
    expect(docs?.children.map((n) => n.name)).toEqual(['sub', '2-a.md', '10-z.md', 'b.md']);
  });

  it('membuat folder implisit bila entri folder tidak dikirim', () => {
    const tree = buildTree([{ path: 'a/b/c.md', type: 'file', sha: 'x', size: 1 }]);
    expect(tree[0]?.children[0]?.children[0]?.path).toBe('a/b/c.md');
  });

  it('ancestorDirs', () => {
    expect(ancestorDirs('docs/a/b.md')).toEqual(['docs', 'docs/a']);
    expect(ancestorDirs('x.md')).toEqual([]);
  });
});

describe('paths', () => {
  it('helper dasar', () => {
    expect(dirname('docs/a.md')).toBe('docs');
    expect(dirname('a.md')).toBe('');
    expect(joinPath('', 'a.md')).toBe('a.md');
    expect(isSameOrInside('docs/a/b.md', 'docs/a')).toBe(true);
    expect(isSameOrInside('docs/ab', 'docs/a')).toBe(false);
    expect(fileKind('x.MDX')).toBe('mdx');
    expect(fileKind('img/logo.svg')).toBe('image');
  });

  it('validasi nama dari input pengguna', () => {
    expect(validateName('  ')).toBe('empty');
    expect(validateName('a/b')).toBe('slash');
    expect(validateName('a\\b')).toBe('slash');
    expect(validateName('..')).toBe('dots');
    expect(validateName('catatan.md')).toBeNull();
  });

  it('isi dokumen baru', () => {
    expect(titleFromFilename('panduan-mulai_cepat.md')).toBe('Panduan mulai cepat');
    expect(newDocumentContent('rapat.md')).toBe('---\ntitle: "Rapat"\n---\n\n# Rapat\n\n');
  });

  it('encodePath mempertahankan pemisah', () => {
    expect(encodePath('docs/catatan rapat#1.md')).toBe('docs/catatan%20rapat%231.md');
  });
});

describe('drafts', () => {
  function memoryStorage() {
    const data = new Map<string, string>();
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
  }

  it('simpan, baca, hapus per workspace + path', () => {
    const storage = memoryStorage();
    const store = createDraftStore(() => storage);
    store.set('ws', 'docs/a.md', { content: 'x', baseSha: 's1' });
    expect(store.get('ws', 'docs/a.md')).toMatchObject({ content: 'x', baseSha: 's1' });
    expect(store.get('ws2', 'docs/a.md')).toBeNull();
    store.remove('ws', 'docs/a.md');
    expect(store.get('ws', 'docs/a.md')).toBeNull();
  });

  it('storage yang melempar tidak merusak editor', () => {
    const store = createDraftStore(() => {
      throw new Error('SecurityError');
    });
    expect(store.set('ws', 'a', { content: 'x', baseSha: null })).toBe(false);
    expect(store.get('ws', 'a')).toBeNull();
  });

  it('keputusan pemulihan draf', () => {
    const server = { sha: 's1', content: 'server' };
    expect(draftDecision(null, server)).toBe('none');
    expect(draftDecision({ content: 'server', baseSha: 's0', updatedAt: 0 }, server)).toBe('none');
    expect(draftDecision({ content: 'draf', baseSha: 's1', updatedAt: 0 }, server)).toBe('restore');
    expect(draftDecision({ content: 'draf', baseSha: 's0', updatedAt: 0 }, server)).toBe('stale');
  });
});

describe('readerPathFor', () => {
  it.each([
    ['docs/intro.md', '', '/intro'],
    ['docs/menulis/format-teks.md', '', '/menulis/format-teks'],
    ['docs/01-mulai/02-pasang.mdx', '', '/mulai/pasang'],
    ['docs/panduan/index.md', '', '/panduan'],
    ['docs/intro.md', '---\ntitle: X\nslug: /\n---\n', '/'],
    ['docs/menulis/a.md', '---\nslug: /khusus/a\n---\n', '/khusus/a'],
    ['docs/menulis/a.md', "---\nslug: 'relatif'\n---\n", '/menulis/relatif'],
  ])('%s → %s', (path, content, expected) => {
    expect(readerPathFor(path, content)).toBe(expected);
  });

  it('partial dan file di luar docs tidak punya halaman', () => {
    expect(readerPathFor('docs/fitur/_partial.mdx', '')).toBeNull();
    expect(readerPathFor('static/img/a.svg', '')).toBeNull();
  });
});

describe('ApiError', () => {
  it('mengenali konflik 409', () => {
    expect(new ApiError(409, { error: 'conflict', currentSha: 'x' }).isConflict).toBe(true);
    expect(new ApiError(409, { error: 'path_conflict' }).isConflict).toBe(false);
  });
});

describe('readerSiteUrl', () => {
  it.each([
    [DEFAULT_READER_URL, '/intro', 'http://localhost:3003/sites/ws-1/intro'],
    ['http://localhost:3003/sites/{id}/', '/intro', 'http://localhost:3003/sites/ws-1/intro'],
    ['https://docs.contoh.id/{id}', null, 'https://docs.contoh.id/ws-1/'],
    ['https://docs.contoh.id', '/', 'https://docs.contoh.id/'],
  ])('%s + %s', (template, page, expected) => {
    expect(readerSiteUrl(template, 'ws-1', page)).toBe(expected);
  });
});

describe('nameFromEmail', () => {
  it.each([
    ['budi.s@contoh.id', 'budi.s'],
    [' ani@contoh.id ', 'ani'],
    ['@contoh.id', '@contoh.id'],
  ])('%s → %s', (email, expected) => {
    expect(nameFromEmail(email)).toBe(expected);
  });
});

describe('authErrorKey', () => {
  it('memetakan kode Better Auth ke pesan ramah, kode lain → null', () => {
    expect(authErrorKey('USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL')).toBe('userExists');
    expect(authErrorKey('USER_ALREADY_EXISTS')).toBe('userExists');
    expect(authErrorKey('INVALID_EMAIL_OR_PASSWORD')).toBe('invalidCredentials');
    expect(authErrorKey('toString')).toBeNull();
    expect(authErrorKey('HTTP 500')).toBeNull();
  });
});
