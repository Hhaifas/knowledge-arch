import { describe, expect, it } from 'vitest';
import {
  checkVisualSafety,
  hasPlaceholderCollision,
  mergeVisualEdit,
  protect,
  unprotect,
} from './index';

describe('protect / unprotect', () => {
  it('mengganti konstruksi source-only dengan placeholder dan memulihkannya utuh', () => {
    const source = [
      'Teks $a^2$ dan footnote[^1] serta <kbd>K</kbd>.',
      '',
      '$$',
      'x = y',
      '$$',
      '',
      '[^1]: Catatan',
      '    lanjutan.',
      '',
    ].join('\n');
    const { markdown, raws } = protect(source, 'md');
    expect(markdown).toBe(
      [
        'Teks :kaRaw{#r0} dan footnote:kaRaw{#r1} serta :kaRaw{#r2}K:kaRaw{#r3}.',
        '',
        '::kaRaw{#r4}',
        '',
        '::kaRaw{#r5}',
        '',
      ].join('\n'),
    );
    expect(raws.map((r) => [r.kind, r.block])).toEqual([
      ['inlineMath', false],
      ['footnoteReference', false],
      ['html', false],
      ['html', false],
      ['math', true],
      ['footnoteDefinition', true],
    ]);
    expect(unprotect(markdown, raws)).toBe(source);
  });

  it('MDX: import/export, ekspresi, dan JSX di luar allowlist dilindungi; allowlist tidak', () => {
    const source = [
      "import Tabs from '@theme/Tabs';",
      '',
      '{/* komentar */}',
      '',
      '<Tabs>',
      '  <TabItem value="a">A</TabItem>',
      '</Tabs>',
      '',
      '<div>lain</div>',
      '',
    ].join('\n');
    const { markdown, raws } = protect(source, 'mdx');
    expect(raws.map((r) => [r.kind, r.block])).toEqual([
      ['mdxjsEsm', true],
      ['mdxFlowExpression', true],
      ['mdxJsxTextElement', false],
    ]);
    expect(markdown).toContain('<Tabs>');
    expect(unprotect(markdown, raws)).toBe(source);
  });

  it('daftar yang bertetangga dilindungi (Lexical meleburkannya)', () => {
    const { raws } = protect('- a\n- b\n\n* c\n', 'md');
    expect(raws).toEqual([{ kind: 'list', value: '* c', block: true }]);
  });

  it('URL polos dilindungi, tautan biasa tidak', () => {
    const { raws } = protect('Lihat https://a.id:80/x dan [b](https://b.id).\n', 'md');
    expect(raws.map((r) => r.value)).toEqual(['https://a.id:80/x']);
  });

  it('mendeteksi dokumen yang sudah memakai nama placeholder', () => {
    expect(hasPlaceholderCollision('::kaRaw{#r0}')).toBe(true);
    expect(hasPlaceholderCollision('biasa')).toBe(false);
  });
});

describe('checkVisualSafety', () => {
  it('menerima normalisasi yang setara (penanda daftar, emphasis, setext)', () => {
    const original = 'Judul\n=====\n\n* a\n* b\n\n__tebal__ dan _miring_\n';
    const normalized = '# Judul\n\n- a\n- b\n\n**tebal** dan *miring*\n';
    expect(checkVisualSafety(original, normalized, 'md')).toEqual({ ok: true });
  });

  it('menolak perubahan isi (nomor awal daftar, hard break, blok hilang)', () => {
    expect(checkVisualSafety('5. lima\n', '1. lima\n', 'md').ok).toBe(false);
    expect(checkVisualSafety('a  \nb\n', 'a\nb\n', 'md').ok).toBe(false);
    const missing = checkVisualSafety('# A\n\nB\n', '# A\n', 'md');
    expect(missing).toMatchObject({ ok: false, line: 3 });
  });

  it('label admonition bermakna', () => {
    const original = ':::note[Judul]\nIsi\n:::\n';
    expect(checkVisualSafety(original, ':::note\nJudul\n\nIsi\n:::\n', 'md').ok).toBe(false);
  });
});

describe('mergeVisualEdit', () => {
  const original = [
    '---',
    'title: Contoh',
    '---',
    '',
    '* Butir satu',
    '* Butir dua',
    '',
    'Paragraf __pertama__.',
    '',
    '',
    'Paragraf kedua.',
    '',
  ].join('\n');
  // Ekspor editor tanpa edit: penanda daftar dan emphasis dinormalisasi, spasi antarblok rapat.
  const normalized = [
    '---',
    'title: Contoh',
    '---',
    '',
    '- Butir satu',
    '- Butir dua',
    '',
    'Paragraf **pertama**.',
    '',
    'Paragraf kedua.',
    '',
  ].join('\n');

  it('tanpa edit mengembalikan dokumen asli byte demi byte', () => {
    expect(mergeVisualEdit(original, normalized, normalized, 'md')).toBe(original);
  });

  it('hanya blok yang diedit memakai teks editor; blok lain dan pemisah tetap', () => {
    const edited = normalized.replace('Paragraf kedua.', 'Paragraf kedua diubah.');
    expect(mergeVisualEdit(original, normalized, edited, 'md')).toBe(
      original.replace('Paragraf kedua.', 'Paragraf kedua diubah.'),
    );
  });

  it('blok baru di tengah dan blok yang dihapus', () => {
    const inserted = normalized.replace('Paragraf kedua.', '## Baru\n\nParagraf kedua.');
    expect(mergeVisualEdit(original, normalized, inserted, 'md')).toBe(
      original.replace('Paragraf kedua.', '## Baru\n\nParagraf kedua.'),
    );
    const removed = normalized.replace('Paragraf **pertama**.\n\n', '');
    expect(mergeVisualEdit(original, normalized, removed, 'md')).toBe(
      original.replace('Paragraf __pertama__.\n\n\n', ''),
    );
  });

  it('mempertahankan CRLF dan ketiadaan newline di akhir', () => {
    const crlf = '# A\r\n\r\nB\r\n\r\nC';
    const norm = '# A\n\nB\n\nC\n';
    const edited = '# A\n\nB diubah\nbaris dua\n\nC\n';
    expect(mergeVisualEdit(crlf, norm, edited, 'md')).toBe(
      '# A\r\n\r\nB diubah\r\nbaris dua\r\n\r\nC',
    );
  });

  it('kembali ke ekspor editor bila penggabungan mengubah struktur (daftar melebur)', () => {
    const doc = '* a\n\nTeks\n';
    const norm = '- a\n\nTeks\n';
    // Pengguna mengganti paragraf dengan daftar: bila digabung dengan `* a` asli, kedua daftar
    // tetap terpisah karena penanda berbeda; maksud editor adalah dua daftar `-` yang melebur.
    const edited = '- a\n\n- b\n';
    const merged = mergeVisualEdit(doc, norm, edited, 'md');
    expect(checkVisualSafety(merged, edited, 'md')).toEqual({ ok: true });
  });
});
