import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compile } from '@mdx-js/mdx';
import remarkDirective from 'remark-directive';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';
import { allowedComponents } from './allowlist';
import { rehypePlugins, remarkImportAllowlist, remarkPlugins } from './plugins';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturesDir = path.resolve(here, '../fixtures/round-trip');
const sampleRoot = path.resolve(here, '../../../examples/sample-workspace');

function listMarkdown(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return listMarkdown(full);
    return /\.mdx?$/.test(name) && name !== 'README.md' ? [full] : [];
  });
}

/** Kompilasi seperti reader: .md sebagai Markdown, .mdx sebagai MDX (format 'detect'). */
async function compileLikeReader(file: string, rootDir: string) {
  return compile(
    { value: readFileSync(file), path: file },
    {
      format: file.endsWith('.mdx') ? 'mdx' : 'md',
      remarkPlugins: [
        remarkGfm,
        remarkDirective,
        ...remarkPlugins,
        [remarkImportAllowlist, { rootDir }],
      ],
      rehypePlugins,
    },
  );
}

const fixtures = listMarkdown(fixturesDir);
const sampleDocs = listMarkdown(path.join(sampleRoot, 'docs'));

describe('fixture round-trip', () => {
  it('berisi cukup kasus (target ≥ 30 di Fase 3b)', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(25);
  });

  it.each(fixtures.map((f) => [path.basename(f), f]))('%s valid', async (_name, file) => {
    await expect(compileLikeReader(file, fixturesDir)).resolves.toBeDefined();
  });

  it('fixture CRLF benar-benar memakai CRLF', () => {
    const crlf = fixtures.filter((f) => f.endsWith('-crlf.md'));
    expect(crlf.length).toBeGreaterThan(0);
    for (const f of crlf) expect(readFileSync(f, 'utf8')).toContain('\r\n');
  });
});

describe('workspace contoh', () => {
  it('punya minimal 10 dokumen', () => {
    const pages = sampleDocs.filter((f) => !path.basename(f).startsWith('_'));
    expect(pages.length).toBeGreaterThanOrEqual(10);
  });

  it.each(sampleDocs.map((f) => [path.relative(sampleRoot, f), f]))(
    '%s valid',
    async (_name, file) => {
      await expect(compileLikeReader(file, sampleRoot)).resolves.toBeDefined();
    },
  );

  it('mencakup semua fitur matriks SPEC 5.2', () => {
    const all = sampleDocs.map((f) => readFileSync(f, 'utf8')).join('\n');
    const features: Record<string, RegExp> = {
      tabel: /^\|.*\|$/m,
      'task list': /^- \[[ x]\] /m,
      mermaid: /^```mermaid$/m,
      admonition: /^:::(note|tip|info|warning|danger)/m,
      'math inline': /\$[^$\n]+\$/,
      'math blok': /^\$\$$/m,
      frontmatter: /^---\ntitle:/m,
      import: /^import .+ from '/m,
      export: /^export const /m,
      'komentar MDX': /\{\/\*/,
      footnote: /\[\^[^\]]+\]:/,
      'HTML mentah': /<details>/,
      gambar: /!\[[^\]]*\]\(/,
      'code block bermeta': /^```\w+ .*title=/m,
    };
    for (const [name, pattern] of Object.entries(features)) {
      expect(pattern.test(all), name).toBe(true);
    }
    for (const component of allowedComponents) {
      expect(all.includes(`<${component}`), `komponen ${component}`).toBe(true);
    }
  });
});
