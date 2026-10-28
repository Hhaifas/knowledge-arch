import { describe, expect, it } from 'vitest';
import { stripMdxComments } from './text';

describe('stripMdxComments', () => {
  it('membuang komentar MDX satu baris, inline, dan multi-baris', () => {
    const input = '{/* awal */}\n\nTeks {/* inline */} lanjut.\n\n{/*\n  multi\n*/}\nAkhir.';
    expect(stripMdxComments(input)).toBe('\n\nTeks  lanjut.\n\n\nAkhir.');
  });

  it('mempertahankan komentar di dalam code block dan inline code', () => {
    const input = [
      '```mdx',
      '{/* di dalam kode */}',
      '```',
      '',
      '~~~~',
      '{/* tilde */}',
      '~~~~',
      '',
      'Inline `{/* kode */}` tetap.',
      '',
    ].join('\n');
    expect(stripMdxComments(input)).toBe(input);
  });

  it('fence penutup harus sejenis dan tidak lebih pendek', () => {
    const input = '````\n```\n{/* masih kode */}\n```\n````\n{/* dibuang */}\n';
    expect(stripMdxComments(input)).toBe('````\n```\n{/* masih kode */}\n```\n````\n\n');
  });

  it('teks tanpa komentar tidak berubah', () => {
    const input = 'Kurawal biasa {nilai} dan /* bukan komentar MDX */.\n';
    expect(stripMdxComments(input)).toBe(input);
  });
});
