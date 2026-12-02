import { assetFileName, sniffImage } from './assets.ts';

/**
 * Validasi unggahan file ke workspace (Explorer studio): dokumen `.md`/`.mdx` dan gambar.
 * Dokumen disimpan byte-identik dengan nama aslinya (nama = slug dokumen); gambar diperiksa
 * dari magic bytes dan namanya dibuat aman seperti unggahan aset.
 */

export type UploadErrorCode = 'unsupported_type' | 'invalid_encoding' | 'file_too_large';

export class UploadError extends Error {
  constructor(
    readonly code: UploadErrorCode,
    readonly fileName: string,
    readonly maxBytes?: number,
  ) {
    super(`Unggahan ditolak (${code}): ${fileName}`);
    this.name = 'UploadError';
  }
}

export interface UploadLimits {
  /** Batas dokumen; sama dengan batas simpan file teks lewat PUT. */
  documentMaxBytes: number;
  imageMaxBytes: number;
}

export interface ClassifiedUpload {
  name: string;
  kind: 'document' | 'image';
  contentType: string;
}

const DOCUMENT = /\.(md|mdx)$/i;
const utf8 = new TextDecoder('utf-8', { fatal: true });

/** Tentukan jenis dan nama simpan sebuah unggahan; melempar UploadError bila ditolak. */
export function classifyUpload(
  originalName: string,
  content: Uint8Array,
  limits: UploadLimits,
): ClassifiedUpload {
  // Sebagian browser lama mengirim path lengkap; yang dipakai hanya nama file.
  const name = originalName.replace(/^.*[\\/]/, '');

  if (DOCUMENT.test(name)) {
    if (name.startsWith('.')) throw new UploadError('unsupported_type', name);
    if (content.byteLength > limits.documentMaxBytes) {
      throw new UploadError('file_too_large', name, limits.documentMaxBytes);
    }
    try {
      utf8.decode(content);
    } catch {
      throw new UploadError('invalid_encoding', name);
    }
    if (content.includes(0)) throw new UploadError('invalid_encoding', name);
    const mdx = name.toLowerCase().endsWith('.mdx');
    return { name, kind: 'document', contentType: mdx ? 'text/mdx' : 'text/markdown' };
  }

  const image = sniffImage(content);
  if (!image) throw new UploadError('unsupported_type', name);
  if (content.byteLength > limits.imageMaxBytes) {
    throw new UploadError('file_too_large', name, limits.imageMaxBytes);
  }
  return { name: assetFileName(name, image), kind: 'image', contentType: image.mime };
}
