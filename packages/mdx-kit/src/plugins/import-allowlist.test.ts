import path from 'node:path';
import { compile } from '@mdx-js/mdx';
import { describe, expect, it } from 'vitest';
import { checkImportSource, remarkImportAllowlist } from './import-allowlist';

const root = path.resolve('workspace');
const file = path.join(root, 'docs', 'fitur', 'halaman.mdx');

function compileMdx(source: string) {
  return compile(
    { value: source, path: file },
    {
      remarkPlugins: [[remarkImportAllowlist, { rootDir: root }]],
    },
  );
}

describe('checkImportSource', () => {
  it.each([
    '@theme/Tabs',
    '@theme/TabItem',
    '@theme/Admonition',
    '@knowledge-arch/mdx-kit',
    './_partial.mdx',
    '../gambar/diagram.png',
    '../../static/img/logo.svg',
  ])('mengizinkan %s', (source) => {
    expect(checkImportSource(source, file, root)).toBeNull();
  });

  it.each([
    ['fs', 'tidak diizinkan'],
    ['node:child_process', 'tidak diizinkan'],
    ['@theme/Layout', 'tidak diizinkan'],
    ['https://evil.example/x.js', 'tidak diizinkan'],
    ['./script.js', 'hanya untuk gambar'],
    ['../../../rahasia.md', 'keluar dari root'],
    ['../../../../apps/api/.env.png', 'keluar dari root'],
  ])('menolak %s', (source, message) => {
    expect(checkImportSource(source, file, root)).toContain(message);
  });
});

describe('remarkImportAllowlist', () => {
  it('meloloskan MDX dengan import dari allowlist', async () => {
    await expect(
      compileMdx("import Tabs from '@theme/Tabs';\n\nexport const x = 1;\n\n# Hai {x}\n"),
    ).resolves.toBeDefined();
  });

  it('menggagalkan build untuk import di luar allowlist', async () => {
    await expect(compileMdx("import fs from 'node:fs';\n\n# Hai\n")).rejects.toThrow(
      /tidak diizinkan/,
    );
  });

  it('menolak re-export dari modul lain', async () => {
    await expect(compileMdx("export { readFile } from 'node:fs';\n")).rejects.toThrow(
      /tidak diizinkan/,
    );
  });

  it('menolak import() dinamis dan require() di dalam export', async () => {
    await expect(compileMdx("export const m = import('node:fs');\n")).rejects.toThrow(
      /import\(\) dinamis/,
    );
    await expect(compileMdx("export const m = require('node:fs');\n")).rejects.toThrow(
      /require\(\)/,
    );
  });
});
