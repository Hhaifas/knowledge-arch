import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WorkspaceStorage } from '../git/storage.ts';
import {
  categoryProblems,
  frontmatterProblems,
  headingIds,
  linkProblems,
  references,
} from './problems.ts';
import { SearchService } from './service.ts';

describe('heading dan referensi', () => {
  it('ID heading mengikuti slug Docusaurus, termasuk duplikat dan {#id}', () => {
    const ids = headingIds(
      '# Halo Dunia!\n## Halo Dunia\n### Pakai `kode`\n## Kustom {#id-saya}\n```\n# bukan heading\n```\n',
    );
    expect([...ids]).toEqual(['halo-dunia', 'halo-dunia-1', 'pakai-kode', 'id-saya']);
  });

  it('mengabaikan code block dan inline code', () => {
    const refs = references(
      '[a](./a.md) `[x](./x.md)`\n```\n![b](./b.png)\n```\n![c](c.png)\n[ref]: ./d.md\n<img src="/img/e.png" />\n',
    );
    expect(refs.map((r) => [r.kind, r.target, r.line])).toEqual([
      ['link', './a.md', 1],
      ['image', 'c.png', 5],
      ['link', './d.md', 6],
      ['image', '/img/e.png', 7],
    ]);
  });
});

describe('pemeriksaan', () => {
  const input = {
    docs: new Map([
      ['docs/a.md', '# A\n## Bagian Satu\n'],
      ['docs/sub/b.md', '# B\n'],
    ]),
    files: new Set(['docs/a.md', 'docs/sub/b.md', 'docs/img/x.png', 'static/img/logo.png']),
    categories: new Map<string, string>(),
  };

  it('tautan rusak, anchor hilang, dan gambar hilang', () => {
    const content = [
      '[ok](./sub/b.md) [ok anchor](a.md#bagian-satu) [rute](/docs/intro) [luar](https://x.y)',
      '[rusak](./tidak-ada.md) [anchor](./a.md#tidak-ada) [sendiri](#a)',
      '![ok](./img/x.png) ![ok abs](/img/logo.png) ![hilang](./img/y.png) ![web](https://x/y.png)',
      '[keluar](../../luar.md)',
    ].join('\n');
    const problems = linkProblems('docs/a.md', content, input);
    expect(problems.map((p) => [p.code, p.line, p.severity, p.target])).toEqual([
      ['broken_link', 2, 'error', './tidak-ada.md'],
      ['broken_anchor', 2, 'warning', './a.md#tidak-ada'],
      ['missing_image', 3, 'error', './img/y.png'],
      ['broken_link', 4, 'error', '../../luar.md'],
    ]);
  });

  it('frontmatter: YAML rusak dan tipe salah (dengan baris)', () => {
    expect(frontmatterProblems('a.md', '---\ntitle: [tidak ditutup\n---\n')[0]).toMatchObject({
      code: 'invalid_frontmatter',
      severity: 'error',
    });
    const typed = frontmatterProblems('a.md', '---\ntitle: Ok\nsidebar_position: dua\n---\n');
    expect(typed).toEqual([
      expect.objectContaining({ line: 3, message: expect.stringContaining('sidebar_position') }),
    ]);
    expect(frontmatterProblems('a.md', '---\ntitle: Ok\ncustom: 1\n---\n')).toEqual([]);
    expect(frontmatterProblems('a.md', '# tanpa frontmatter\n')).toEqual([]);
  });

  it('_category_.json', () => {
    expect(categoryProblems('docs/_category_.json', '{"label": "Ok", "position": 2}')).toEqual([]);
    expect(categoryProblems('docs/_category_.json', '{label:')[0]?.code).toBe('invalid_category');
    expect(categoryProblems('docs/_category_.json', '{"position": "dua"}')).toHaveLength(1);
  });
});

describe('SearchService.problems', () => {
  let dataDir: string;
  const ws = randomUUID();
  let service: SearchService;

  beforeAll(async () => {
    dataDir = await mkdtemp(path.join(os.tmpdir(), 'ka-problems-'));
    const storage = new WorkspaceStorage(dataDir);
    service = new SearchService(storage);
    await storage.create(ws, {
      author: { name: 'A', email: 'a@example.com' },
      files: {
        'docs/ok.md': '# Ok\n\n[ke rusak](./rusak.mdx)\n',
        'docs/rusak.mdx': '# Rusak\n\n<Tabs>\n',
        'docs/_category_.json': '{"label": 1}',
        'knowledge-arch.config.json':
          '{"navbar": {"items": [{"label": "x", "href": "javascript:x"}]}}',
      },
    });
  });

  afterAll(async () => {
    await rm(dataDir, { recursive: true, force: true });
  });

  it('workspace contoh bebas masalah (tanpa false positive)', async () => {
    const root = path.resolve(import.meta.dirname, '../../../../examples/sample-workspace');
    const files: Record<string, Buffer> = {};
    for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const full = path.join(entry.parentPath, entry.name);
      files[path.relative(root, full).split(path.sep).join('/')] = await readFile(full);
    }
    const sample = randomUUID();
    await new WorkspaceStorage(dataDir).create(sample, {
      author: { name: 'A', email: 'a@example.com' },
      files,
    });
    const { problems } = await service.problems(sample, 'main');
    expect(problems).toEqual([]);
  });

  it('menggabungkan sintaks MDX, tautan, dan kategori', async () => {
    const { problems } = await service.problems(ws, 'main');
    expect(problems.map((p) => [p.path, p.code])).toEqual([
      ['docs/_category_.json', 'invalid_category'],
      ['docs/rusak.mdx', 'mdx_syntax'],
      ['knowledge-arch.config.json', 'invalid_site_config'],
    ]);
  });
});
