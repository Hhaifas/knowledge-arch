/**
 * Validasi aset unggahan (SPEC 8: batasi ukuran dan tipe upload). Tipe ditentukan dari
 * isi file (magic bytes), bukan dari nama atau Content-Type kiriman klien. SVG sengaja
 * tidak diizinkan: SVG bisa memuat skrip dan dibuka langsung di situs reader.
 */

export interface ImageType {
  mime: string;
  /** Ekstensi kanonik (tanpa titik). */
  ext: string;
  /** Ekstensi lain yang diterima untuk tipe ini. */
  aliases: string[];
}

const PNG: ImageType = { mime: 'image/png', ext: 'png', aliases: [] };
const JPEG: ImageType = { mime: 'image/jpeg', ext: 'jpg', aliases: ['jpeg'] };
const GIF: ImageType = { mime: 'image/gif', ext: 'gif', aliases: [] };
const WEBP: ImageType = { mime: 'image/webp', ext: 'webp', aliases: [] };
const AVIF: ImageType = { mime: 'image/avif', ext: 'avif', aliases: [] };

export const IMAGE_TYPES = [PNG, JPEG, GIF, WEBP, AVIF] as const;

const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.subarray(start, end));

/** Kenali tipe gambar dari magic bytes; null bila bukan tipe yang diizinkan. */
export function sniffImage(bytes: Uint8Array): ImageType | null {
  if (bytes.length < 12) return null;
  if (
    bytes[0] === 0x89 &&
    ascii(bytes, 1, 4) === 'PNG' &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return PNG;
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return JPEG;
  const head6 = ascii(bytes, 0, 6);
  if (head6 === 'GIF87a' || head6 === 'GIF89a') return GIF;
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return WEBP;
  if (ascii(bytes, 4, 8) === 'ftyp' && ['avif', 'avis'].includes(ascii(bytes, 8, 12))) return AVIF;
  return null;
}

/** Tipe gambar dari ekstensi path (untuk menyajikan file mentah). */
export function imageTypeOfPath(filePath: string): ImageType | null {
  const ext = filePath.slice(filePath.lastIndexOf('.') + 1).toLowerCase();
  return IMAGE_TYPES.find((t) => t.ext === ext || t.aliases.includes(ext)) ?? null;
}

/**
 * Nama file aset yang aman dan ramah URL: huruf kecil ASCII, angka, `-`, `_`; ekstensi
 * mengikuti tipe hasil deteksi. `gambar Saya (1).PNG` → `gambar-saya-1.png`.
 */
export function assetFileName(original: string, type: ImageType): string {
  const base = original.replace(/^.*[\\/]/, '');
  const dot = base.lastIndexOf('.');
  const rawExt = dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
  const stem = (dot > 0 ? base.slice(0, dot) : base)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 80)
    .replace(/[-_]+$/, '');
  const ext = type.aliases.includes(rawExt) ? rawExt : type.ext;
  return `${stem || 'gambar'}.${ext}`;
}
