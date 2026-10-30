import { encodePath } from './api';
import { dirname, joinPath } from './paths';

/** Tipe gambar yang diterima API (dicek ulang di server dari isi file). */
export const IMAGE_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
];

export function isUploadableImage(file: File): boolean {
  return IMAGE_MIME_TYPES.includes(file.type);
}

/** Folder aset relatif untuk sebuah dokumen: `docs/panduan/a.md` → `docs/panduan/assets`. */
export function assetDirFor(docPath: string): string {
  return joinPath(dirname(docPath), 'assets');
}

/** Tautan relatif dari dokumen ke aset (keduanya path workspace). */
export function relativeLink(docPath: string, assetPath: string): string {
  const from = dirname(docPath).split('/').filter(Boolean);
  const to = assetPath.split('/');
  let common = 0;
  while (common < from.length && common < to.length - 1 && from[common] === to[common]) common++;
  const up = from.length - common;
  const rest = to.slice(common).join('/');
  return up === 0 ? `./${rest}` : `${'../'.repeat(up)}${rest}`;
}

/** Nama file untuk gambar yang di-paste (biasanya bernama `image.png`). */
export function pastedImageName(file: File, now = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const ext = file.type.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png';
  return file.name && file.name !== 'image.png' ? file.name : `gambar-${stamp}.${ext}`;
}

/** Teks alt awal dari nama file aset: `diagram-arsitektur-1.png` → `diagram arsitektur 1`. */
export function altFromPath(assetPath: string): string {
  return assetPath
    .slice(assetPath.lastIndexOf('/') + 1)
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ');
}

/**
 * Path workspace dari `src` gambar di dokumen, untuk pratinjau di editor. URL absolut dan
 * data URL dikembalikan null (ditampilkan apa adanya). `/img/a.png` mengikuti konvensi
 * Docusaurus: file di folder `static/`.
 */
export function resolveImagePath(docPath: string, src: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//')) return null;
  const clean = decodeURIComponentSafe(src.split(/[?#]/)[0] ?? '');
  if (!clean) return null;
  const base = clean.startsWith('/') ? ['static'] : dirname(docPath).split('/').filter(Boolean);
  const parts = [...base];
  for (const segment of clean.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      if (parts.length === 0) return null; // keluar dari root workspace
      parts.pop();
    } else parts.push(segment);
  }
  return parts.length ? parts.join('/') : null;
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** URL pratinjau gambar lewat API (same-origin, cookie sesi ikut). */
export function rawFileUrl(workspaceId: string, path: string, ref: string): string {
  return `/api/workspaces/${workspaceId}/raw/${encodePath(path)}?ref=${encodeURIComponent(ref)}`;
}
