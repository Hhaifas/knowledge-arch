import { describe, expect, it } from 'vitest';
import { UploadError, classifyUpload } from './uploads.ts';

const limits = { documentMaxBytes: 64, imageMaxBytes: 32 };
const text = (s: string) => new TextEncoder().encode(s);
const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

function codeOf(fn: () => unknown) {
  try {
    fn();
  } catch (error) {
    if (error instanceof UploadError) return error.code;
    throw error;
  }
  return null;
}

describe('classifyUpload', () => {
  it('dokumen .md/.mdx: nama asli dipertahankan', () => {
    expect(classifyUpload('Panduan Awal.md', text('# Hai\n'), limits)).toEqual({
      name: 'Panduan Awal.md',
      kind: 'document',
      contentType: 'text/markdown',
    });
    expect(classifyUpload('C:\\tmp\\komponen.MDX', text('x'), limits)).toMatchObject({
      name: 'komponen.MDX',
      kind: 'document',
      contentType: 'text/mdx',
    });
  });

  it('gambar dikenali dari isi dan namanya dibuat aman', () => {
    expect(classifyUpload('Diagram Saya.PNG', PNG, limits)).toEqual({
      name: 'diagram-saya.png',
      kind: 'image',
      contentType: 'image/png',
    });
  });

  it('menolak tipe lain, SVG, dan file tersembunyi', () => {
    expect(codeOf(() => classifyUpload('a.exe', text('MZ...........'), limits))).toBe(
      'unsupported_type',
    );
    expect(codeOf(() => classifyUpload('a.png', text('<svg onload="x"></svg>'), limits))).toBe(
      'unsupported_type',
    );
    expect(codeOf(() => classifyUpload('.rahasia.md', text('x'), limits))).toBe('unsupported_type');
  });

  it('dokumen harus UTF-8 valid tanpa byte NUL', () => {
    expect(codeOf(() => classifyUpload('a.md', Uint8Array.from([0xff, 0xfe]), limits))).toBe(
      'invalid_encoding',
    );
    expect(codeOf(() => classifyUpload('a.md', Uint8Array.from([0x41, 0, 0x42]), limits))).toBe(
      'invalid_encoding',
    );
  });

  it('batas ukuran per jenis', () => {
    expect(codeOf(() => classifyUpload('a.md', new Uint8Array(65).fill(0x41), limits))).toBe(
      'file_too_large',
    );
    const big = new Uint8Array(33);
    big.set(PNG);
    expect(codeOf(() => classifyUpload('a.png', big, limits))).toBe('file_too_large');
  });
});
