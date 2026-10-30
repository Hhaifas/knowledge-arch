import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  formatOf,
  lintDocument,
  normalizeLegacyAdmonitionTitles,
  previewComponents,
  renderPreview,
} from './index';

const here = path.dirname(fileURLToPath(import.meta.url));
const roots = [
  path.resolve(here, '../../fixtures/round-trip'),
  path.resolve(here, '../../../../examples/sample-workspace/docs'),
];

function listMarkdown(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return listMarkdown(full);
    return /\.mdx?$/.test(name) && name !== 'README.md' ? [full] : [];
  });
}

async function render(source: string, file = 'x.mdx') {
  const Content = await renderPreview(source, formatOf(file));
  return renderToStaticMarkup(<Content components={previewComponents} />);
}

describe('renderPreview', () => {
  const files = roots.flatMap(listMarkdown);

  it.each(files.map((f) => [path.basename(f), f]))('merender %s tanpa error', async (_n, file) => {
    const html = await render(readFileSync(file, 'utf8'), file);
    expect(html.length).toBeGreaterThan(0);
  });

  it('admonition, tab, kartu, math, dan mermaid sebagai blok kode', async () => {
    const html = await render(
      [
        ':::tip[Judul **kustom**]',
        'Isi tip.',
        ':::',
        '',
        ':::danger Judul lama',
        'Bahaya.',
        ':::',
        '',
        "import Tabs from '@theme/Tabs';",
        "import TabItem from '@theme/TabItem';",
        '',
        '<Tabs><TabItem value="a" label="A">Isi A</TabItem><TabItem value="b">Isi B</TabItem></Tabs>',
        '',
        '<Cards><Card title="Kartu" href="/x">Desk</Card></Cards>',
        '',
        '$E = mc^2$',
        '',
        '```mermaid',
        'flowchart LR',
        '```',
      ].join('\n'),
    );
    expect(html).toContain('data-type="tip"');
    expect(html).toContain('Judul kustom');
    expect(html).toContain('data-type="danger"');
    expect(html).toContain('Judul lama');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('Isi A');
    expect(html).not.toContain('Isi B'); // tab kedua tidak aktif
    expect(html).toContain('href="/x"');
    expect(html).toContain('class="katex"');
    expect(html).toContain('language-mermaid');
  });

  it('frontmatter tidak dirender; import partial diganti placeholder', async () => {
    const html = await render(
      "---\ntitle: Rahasia\n---\n\nimport Partial from './_p.mdx';\n\n# Judul\n\n<Partial />\n",
    );
    expect(html).not.toContain('Rahasia');
    expect(html).toContain('Judul');
  });

  it('.md diparse sebagai Markdown: komentar HTML dan kurawal aman', async () => {
    const html = await render('<!-- komentar -->\n\nKurawal {bukan ekspresi}.\n', 'a.md');
    expect(html).toContain('{bukan ekspresi}');
  });

  it('menandai blok dengan nomor baris source untuk sinkron scroll', async () => {
    const html = await render('# Satu\n\nParagraf\n\n## Dua\n');
    expect(html).toContain('data-line="1"');
    expect(html).toContain('data-line="3"');
    expect(html).toContain('data-line="5"');
  });
});

describe('lintDocument', () => {
  it('dokumen valid tanpa diagnostik', async () => {
    expect(await lintDocument('# Halo\n\n<Tabs />\n', 'mdx')).toEqual([]);
  });

  it('melaporkan error sintaks MDX beserta posisinya', async () => {
    const [diagnostic] = await lintDocument('# Halo\n\n<Tabs>\nisi\n</Card>\n', 'mdx');
    expect(diagnostic).toMatchObject({ line: 5 });
    expect(diagnostic?.message).toMatch(/Card|Tabs/);
  });

  it('melaporkan import di luar allowlist', async () => {
    const [diagnostic] = await lintDocument("import fs from 'node:fs';\n", 'mdx');
    expect(diagnostic?.message).toMatch(/tidak diizinkan/);
  });
});

describe('normalizeLegacyAdmonitionTitles', () => {
  it('mengubah judul lama tetapi tidak menyentuh code block', () => {
    const input = ':::danger Hati hati\nx\n:::\n\n```\n:::note Biar\n```\n';
    expect(normalizeLegacyAdmonitionTitles(input)).toBe(
      ':::danger[Hati hati]\nx\n:::\n\n```\n:::note Biar\n```\n',
    );
  });

  it('tidak mengubah tipe yang bukan admonition atau judul yang sudah berkurung', () => {
    const input = ':::custom Teks\n:::\n:::tip[Sudah]\n:::\n';
    expect(normalizeLegacyAdmonitionTitles(input)).toBe(input);
  });
});
