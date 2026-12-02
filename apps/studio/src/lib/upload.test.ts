import { describe, expect, it } from 'vitest';
import { UPLOAD_ACCEPT, hasExternalFiles, isUploadable, partitionUploads } from './upload';

describe('upload', () => {
  it('menerima dokumen dan gambar yang didukung (tanpa peduli huruf besar)', () => {
    for (const name of ['a.md', 'B.MDX', 'c.png', 'd.JPeG', 'e.webp', 'f.avif', 'g.gif']) {
      expect(isUploadable(name), name).toBe(true);
    }
    for (const name of ['a.svg', 'b.exe', 'md', '.md', 'c.md.txt', 'd']) {
      expect(isUploadable(name), name).toBe(false);
    }
  });

  it('memisahkan file yang ditolak', () => {
    const { accepted, rejected } = partitionUploads([
      { name: 'a.md' },
      { name: 'x.svg' },
      { name: 'b.png' },
    ]);
    expect(accepted.map((f) => f.name)).toEqual(['a.md', 'b.png']);
    expect(rejected.map((f) => f.name)).toEqual(['x.svg']);
  });

  it('accept dan deteksi drag dari luar', () => {
    expect(UPLOAD_ACCEPT).toContain('.mdx');
    expect(hasExternalFiles(['Files'])).toBe(true);
    expect(hasExternalFiles(['application/x-ka-path'])).toBe(false);
  });
});
