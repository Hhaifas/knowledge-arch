import { describe, expect, it } from 'vitest';
import { findFrontmatter, parseFrontmatter, updateFrontmatter, validateField } from './frontmatter';

const doc = `---
# komentar dipertahankan
title: 'Panduan Mulai'
sidebar_position: 2
tags:
  - mulai
  - dasar
custom_key: {a: 1}
---

# Isi
`;

describe('parseFrontmatter', () => {
  it('membaca field form dan kunci lain', () => {
    const parsed = parseFrontmatter(doc);
    expect(parsed).toMatchObject({
      ok: true,
      values: { title: 'Panduan Mulai', sidebar_position: 2, tags: ['mulai', 'dasar'] },
      otherKeys: ['custom_key'],
      errors: {},
    });
  });

  it('melaporkan nilai tidak valid tanpa membuangnya', () => {
    const parsed = parseFrontmatter('---\nsidebar_position: dua\nslug: a b\n---\n');
    expect(parsed).toMatchObject({
      ok: true,
      errors: { sidebar_position: 'number', slug: 'slug' },
      values: {},
    });
  });

  it('YAML rusak dan dokumen tanpa frontmatter', () => {
    expect(parseFrontmatter('---\ntitle: [x\n---\n').ok).toBe(false);
    expect(parseFrontmatter('# Judul\n')).toMatchObject({ ok: true, block: null, values: {} });
    expect(findFrontmatter('---\n---\nisi')).toEqual({ start: 4, end: 4, yaml: '' });
    expect(findFrontmatter('--- \r\ntitle: a\r\n---\r\nisi')?.yaml).toBe('title: a\r\n');
  });
});

describe('updateFrontmatter', () => {
  it('hanya mengganti teks nilai field yang diubah', () => {
    const next = updateFrontmatter(doc, 'title', 'Panduan Baru');
    expect(next).toBe(doc.replace("'Panduan Mulai'", 'Panduan Baru'));
    expect(updateFrontmatter(doc, 'sidebar_position', 10)).toBe(
      doc.replace('sidebar_position: 2', 'sidebar_position: 10'),
    );
  });

  it('nilai sama → dokumen identik (tidak ada perubahan diam-diam)', () => {
    expect(updateFrontmatter(doc, 'title', 'Panduan Mulai')).toBe(doc);
    expect(updateFrontmatter(doc, 'tags', ['mulai', 'dasar'])).toBe(doc);
    expect(updateFrontmatter(doc, 'slug', undefined)).toBe(doc);
  });

  it('daftar blok tetap bergaya blok', () => {
    expect(updateFrontmatter(doc, 'tags', ['mulai', 'lanjut', 'c: d'])).toBe(
      doc.replace('  - dasar\n', '  - lanjut\n  - "c: d"\n'),
    );
  });

  it('menambah, menghapus, dan mengutip bila perlu', () => {
    const added = updateFrontmatter(doc, 'description', 'Ringkas: cara mulai');
    expect(added).toContain('custom_key: {a: 1}\ndescription: "Ringkas: cara mulai"\n---\n');
    const removed = updateFrontmatter(doc, 'tags', undefined);
    expect(removed).toBe(doc.replace('tags:\n  - mulai\n  - dasar\n', ''));
    expect(updateFrontmatter(doc, 'title', 'yes')).toContain('title: "yes"');
    expect(updateFrontmatter(doc, 'title', '123')).toContain('title: "123"');
    expect(updateFrontmatter('---\ntags: [a]\n---\n', 'tags', ['a', 'b'])).toBe(
      '---\ntags: [a, b]\n---\n',
    );
  });

  it('membuat frontmatter bila belum ada, mempertahankan CRLF', () => {
    expect(updateFrontmatter('# Judul\n', 'title', 'Judul')).toBe(
      '---\ntitle: Judul\n---\n\n# Judul\n',
    );
    const crlf = '---\r\ntitle: A\r\n---\r\nisi\r\n';
    expect(updateFrontmatter(crlf, 'slug', '/a')).toBe(
      '---\r\ntitle: A\r\nslug: /a\r\n---\r\nisi\r\n',
    );
  });

  it('hasil selalu bisa dibaca ulang dengan nilai yang sama', () => {
    const tricky = ['a "b"', "it's", '#tag', '- x', 'multi\nline', ' spasi '];
    for (const value of tricky) {
      const next = updateFrontmatter(doc, 'description', value);
      const parsed = parseFrontmatter(next);
      expect(parsed.ok && parsed.values.description).toBe(value.trim());
    }
  });

  it('menolak YAML rusak', () => {
    expect(() => updateFrontmatter('---\ntitle: [x\n---\n', 'title', 'a')).toThrow();
  });
});

describe('validateField', () => {
  it('memakai skema Zod', () => {
    expect(validateField('title', '')).toBe('required');
    expect(validateField('title', 'Oke')).toBeNull();
    expect(validateField('slug', '/a b')).toBe('slug');
    expect(validateField('sidebar_position', Number.NaN)).toBe('number');
  });
});
