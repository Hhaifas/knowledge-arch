/**
 * Unggah file dari komputer ke Explorer. Pemeriksaan di sini hanya untuk pesan cepat;
 * API tetap memeriksa ulang tipe (dari isi file), ukuran, dan path.
 */

export const UPLOAD_MAX_FILES = 50;

const EXTENSIONS = ['md', 'mdx', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif'];

/** Nilai `accept` untuk `<input type="file">`. */
export const UPLOAD_ACCEPT = EXTENSIONS.map((ext) => `.${ext}`).join(',');

export function isUploadable(name: string): boolean {
  const dot = name.lastIndexOf('.');
  return dot > 0 && EXTENSIONS.includes(name.slice(dot + 1).toLowerCase());
}

/** Pisahkan file yang bisa dikirim dari yang tipenya jelas tidak didukung. */
export function partitionUploads<T extends { name: string }>(
  files: Iterable<T>,
): { accepted: T[]; rejected: T[] } {
  const accepted: T[] = [];
  const rejected: T[] = [];
  for (const file of files) (isUploadable(file.name) ? accepted : rejected).push(file);
  return { accepted, rejected };
}

/** true bila drag membawa file dari luar browser (bukan node Explorer). */
export function hasExternalFiles(types: readonly string[]): boolean {
  return types.includes('Files');
}
