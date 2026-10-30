import { describe, expect, it } from 'vitest';
import { assetFileName, imageTypeOfPath, sniffImage } from './assets.ts';

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(
    parts.flatMap((p) => (typeof p === 'string' ? [...p].map((ch) => ch.charCodeAt(0)) : p)),
  );
const pad = (b: Uint8Array) => Uint8Array.from([...b, ...new Array<number>(16).fill(0)]);

describe('sniffImage', () => {
  it('mengenali tipe dari magic bytes', () => {
    expect(sniffImage(pad(bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a])))?.ext).toBe('png');
    expect(sniffImage(pad(bytes([0xff, 0xd8, 0xff, 0xe0]))))?.toMatchObject({ mime: 'image/jpeg' });
    expect(sniffImage(pad(bytes('GIF89a')))?.ext).toBe('gif');
    expect(sniffImage(pad(bytes('RIFF', [0, 0, 0, 0], 'WEBP')))?.ext).toBe('webp');
    expect(sniffImage(pad(bytes([0, 0, 0, 0x1c], 'ftypavif')))?.ext).toBe('avif');
  });

  it('menolak SVG, HTML, dan file yang menyamar dengan ekstensi gambar', () => {
    expect(sniffImage(pad(bytes('<svg xmlns="http://www.w3.org/2000/svg">')))).toBeNull();
    expect(sniffImage(pad(bytes('<!doctype html><script>')))).toBeNull();
    expect(sniffImage(bytes([0x89]))).toBeNull();
  });
});

describe('assetFileName', () => {
  const png = imageTypeOfPath('x.png');
  const jpeg = imageTypeOfPath('x.jpg');

  it('membuat nama aman dengan ekstensi sesuai isi', () => {
    if (!png || !jpeg) throw new Error('tipe tidak dikenal');
    expect(assetFileName('Gambar Saya (1).PNG', png)).toBe('gambar-saya-1.png');
    expect(assetFileName('Résumé café.jpeg', jpeg)).toBe('resume-cafe.jpeg');
    expect(assetFileName('foto.gif', jpeg)).toBe('foto.jpg');
    expect(assetFileName('../../etc/passwd', png)).toBe('passwd.png');
    expect(assetFileName('C:\\Users\\a\\b.png', png)).toBe('b.png');
    expect(assetFileName('???.png', png)).toBe('gambar.png');
    expect(assetFileName('.htaccess', png)).toBe('htaccess.png');
  });
});
