import { lintDocument } from '@knowledge-arch/mdx-kit/preview';
import { describe, expect, it } from 'vitest';
import {
  altFromPath,
  assetDirFor,
  pastedImageName,
  relativeLink,
  resolveImagePath,
} from './assets';
import { parseFrontmatter } from './frontmatter';
import {
  SLASH_COMMANDS,
  matchSlashCommand,
  slashCommandsFor,
  toPlainMarkdown,
  toSnippet,
} from './slash-commands';
import { TEMPLATE_IDS, templateContent } from './templates';

describe('template file baru', () => {
  const cases = TEMPLATE_IDS.flatMap((id) => (['id', 'en'] as const).map((l) => [id, l] as const));
  it.each(cases)('%s (%s): frontmatter valid dan dokumen bisa dikompilasi', async (id, locale) => {
    const content = templateContent(id, 'panduan-mulai.md', locale);
    const parsed = parseFrontmatter(content);
    expect(parsed.ok && parsed.values.title).toBe('Panduan mulai');
    expect(parsed.ok && parsed.errors).toEqual({});
    expect(await lintDocument(content, 'md')).toEqual([]);
    expect(await lintDocument(content, 'mdx')).toEqual([]);
  });

  it('teks template mengikuti bahasa antarmuka', () => {
    expect(templateContent('tutorial', 'a.md', 'en')).toContain('## Step 1: Prepare');
    expect(templateContent('tutorial', 'a.md', 'id')).toContain('## Langkah 1: Persiapan');
  });
});

describe('aset', () => {
  it('folder dan tautan relatif', () => {
    expect(assetDirFor('docs/panduan/a.md')).toBe('docs/panduan/assets');
    expect(assetDirFor('intro.md')).toBe('assets');
    expect(relativeLink('docs/panduan/a.md', 'docs/panduan/assets/x.png')).toBe('./assets/x.png');
    expect(relativeLink('docs/panduan/a.md', 'docs/assets/x.png')).toBe('../assets/x.png');
    expect(relativeLink('a.md', 'assets/x.png')).toBe('./assets/x.png');
  });

  it('resolusi src gambar untuk pratinjau, tidak keluar dari workspace', () => {
    expect(resolveImagePath('docs/a/b.md', './assets/x.png')).toBe('docs/a/assets/x.png');
    expect(resolveImagePath('docs/a/b.md', '../img/y%20z.png?raw#h')).toBe('docs/img/y z.png');
    expect(resolveImagePath('docs/a/b.md', '/img/logo.png')).toBe('static/img/logo.png');
    expect(resolveImagePath('docs/b.md', '../../../etc/passwd')).toBeNull();
    expect(resolveImagePath('docs/b.md', 'https://contoh.id/a.png')).toBeNull();
    expect(resolveImagePath('docs/b.md', 'data:image/png;base64,AAA')).toBeNull();
  });

  it('nama gambar paste dan teks alt', () => {
    const pasted = new File([''], 'image.png', { type: 'image/png' });
    expect(pastedImageName(pasted, new Date('2026-10-30T07:08:09Z'))).toBe(
      'gambar-20261030-070809.png',
    );
    expect(pastedImageName(new File([''], 'foto.jpg', { type: 'image/jpeg' }))).toBe('foto.jpg');
    expect(altFromPath('docs/assets/diagram-arsitektur-1.png')).toBe('diagram arsitektur 1');
  });
});

describe('slash menu', () => {
  it('isi sesuai SPEC dan format', () => {
    const ids = (format: 'md' | 'mdx', mode: 'source' | 'visual') =>
      slashCommandsFor(format, mode).map((c) => c.id);
    for (const id of ['note', 'code', 'table', 'image', 'mermaid', 'math'] as const) {
      expect(ids('md', 'source')).toContain(id);
    }
    expect(ids('md', 'source')).not.toContain('tabs');
    expect(ids('mdx', 'source')).toContain('tabs');
    expect(ids('mdx', 'visual')).not.toContain('math'); // math source-only (D-032)
  });

  it.each(SLASH_COMMANDS.filter((c) => c.markdown !== null))(
    '$id: snippet valid di dokumen',
    async (command) => {
      const markdown = command.markdown ?? '';
      expect(toSnippet(markdown)).toContain('${}');
      const doc = `# Judul\n\n${toPlainMarkdown(markdown)}\n`;
      expect(await lintDocument(doc, command.formats?.[0] ?? 'md')).toEqual([]);
    },
  );

  it('pencarian memakai label, id, dan kata kunci', () => {
    const note = SLASH_COMMANDS.find((c) => c.id === 'note');
    if (!note) throw new Error('note tidak ada');
    expect(matchSlashCommand(note, 'Catatan', 'admon')).toBe(true);
    expect(matchSlashCommand(note, 'Catatan', 'cat')).toBe(true);
    expect(matchSlashCommand(note, 'Catatan', 'tabel')).toBe(false);
  });
});
