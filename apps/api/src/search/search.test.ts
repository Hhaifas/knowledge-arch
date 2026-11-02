import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WorkspaceStorage } from '../git/storage.ts';
import { extractDocument, plainLine, snippetFor } from './extract.ts';
import { SearchService } from './service.ts';

const alice = { name: 'Alice', email: 'alice@example.com' };
const bob = { name: 'Bob', email: 'bob@example.com' };

describe('ekstraksi teks', () => {
  it('membaca frontmatter, heading, dan membuang markup', () => {
    const doc = extractDocument(
      'docs/a.mdx',
      [
        '---',
        'title: Panduan Instalasi',
        'tags: [setup, { label: Pemula, permalink: /p }]',
        'description: Cara memasang',
        '---',
        "import Tabs from '@theme/Tabs';",
        '',
        '# Judul Dokumen',
        '',
        '{/* komentar rahasia */}',
        'Teks **tebal** dan [tautan](./x.md).',
        '',
        ':::tip Catatan',
        'Isi tip.',
        ':::',
      ].join('\n'),
    );
    expect(doc.title).toBe('Panduan Instalasi');
    expect(doc.tags).toEqual(['setup', 'Pemula']);
    expect(doc.headings).toEqual(['Judul Dokumen']);
    expect(doc.body).toContain('Teks tebal dan tautan.');
    expect(doc.body).not.toContain('komentar rahasia');
    expect(doc.body).not.toContain('import');
    expect(doc.bodyLine).toBe(6);
  });

  it('judul cadangan dari heading pertama lalu nama file', () => {
    expect(extractDocument('docs/x.md', '# Halo\n').title).toBe('Halo');
    expect(extractDocument('docs/catatan-rapat.md', 'teks\n').title).toBe('catatan-rapat');
    expect(plainLine('> - **a** `b`')).toBe('- a b');
  });

  it('cuplikan dengan sorotan dan nomor baris asli', () => {
    const snippet = snippetFor(
      '---\ntitle: x\n---\n\nSatu dua.\nKata Kunci di sini, kunci lagi.\n',
      ['kunci'],
    );
    expect(snippet).toMatchObject({ line: 6, text: 'Kata Kunci di sini, kunci lagi.' });
    expect(snippet?.highlights).toEqual([
      [5, 10],
      [20, 25],
    ]);
  });
});

describe('SearchService', () => {
  let dataDir: string;
  let storage: WorkspaceStorage;
  let service: SearchService;
  const ws = randomUUID();

  beforeAll(async () => {
    dataDir = await mkdtemp(path.join(os.tmpdir(), 'ka-search-'));
    storage = new WorkspaceStorage(dataDir);
    service = new SearchService(storage);
    await storage.create(ws, {
      author: alice,
      files: {
        'docs/intro.md':
          '---\ntitle: Pengantar\ntags: [umum]\n---\n\nSelamat datang di dokumentasi.\n',
        'docs/panduan/instalasi.md':
          '---\ntags: [setup]\n---\n# Instalasi\n\nJalankan perintah pnpm install.\n',
        'docs/panduan/konfigurasi.mdx': '# Konfigurasi\n\nAtur berkas konfigurasi.\n',
        'static/logo.png': Buffer.from([0x89, 0x50]),
        'README.txt': 'instalasi bukan dokumen',
      },
    });
    const file = await storage.readFile(ws, 'main', 'docs/panduan/konfigurasi.mdx');
    await storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/panduan/konfigurasi.mdx',
      content: '# Konfigurasi\n\nAtur berkas konfigurasi dan instalasi lanjutan.\n',
      baseSha: file.sha,
      message: 'ubah',
      author: bob,
    });
  });

  afterAll(async () => {
    await rm(dataDir, { recursive: true, force: true });
  });

  it('menemukan dokumen, judul diberi bobot lebih, dan hanya file .md/.mdx', async () => {
    const result = await service.search(ws, 'main', { q: 'instalasi', limit: 10 });
    expect(result.hits.map((h) => h.path)).toEqual([
      'docs/panduan/instalasi.md',
      'docs/panduan/konfigurasi.mdx',
    ]);
    expect(result.hits[0]).toMatchObject({
      title: 'Instalasi',
      tags: ['setup'],
      lastAuthor: 'Alice',
    });
    expect(result.hits[1]?.snippet).toMatchObject({ line: 3 });
    expect(result.facets).toEqual({
      tags: ['setup', 'umum'],
      authors: ['Alice', 'Bob'],
      folders: ['docs', 'docs/panduan'],
    });
  });

  it('filter folder, tag, dan author', async () => {
    const byTag = await service.search(ws, 'main', { q: '', tag: 'umum', limit: 10 });
    expect(byTag.hits.map((h) => h.path)).toEqual(['docs/intro.md']);
    const byAuthor = await service.search(ws, 'main', { q: 'instalasi', author: 'Bob', limit: 10 });
    expect(byAuthor.hits.map((h) => h.path)).toEqual(['docs/panduan/konfigurasi.mdx']);
    const byFolder = await service.search(ws, 'main', {
      q: 'selamat',
      folder: 'docs/panduan',
      limit: 10,
    });
    expect(byFolder.hits).toEqual([]);
  });

  it('indeks diperbarui setelah commit baru', async () => {
    await storage.writeFile(ws, {
      branch: 'main',
      path: 'docs/baru.md',
      content: '# Topik Unik Zebra\n',
      baseSha: null,
      message: 'tambah',
      author: alice,
    });
    const result = await service.search(ws, 'main', { q: 'zebra', limit: 10 });
    expect(result.hits.map((h) => h.path)).toEqual(['docs/baru.md']);
  });
});
