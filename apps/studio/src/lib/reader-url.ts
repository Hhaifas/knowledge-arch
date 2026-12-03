// Aturan file → URL Docusaurus dipakai bersama studio dan API (portal), jadi ada di mdx-kit.
export { readerPathFor } from '@knowledge-arch/mdx-kit/reader-path';

/** Situs hasil build workspace di listener situs API (D-054); `{id}` = ID workspace. */
export const DEFAULT_READER_URL = 'http://localhost:3003/sites/{id}';

/** Template URL situs reader yang tertanam saat build studio (`NEXT_PUBLIC_READER_URL`). */
export const READER_URL = process.env.NEXT_PUBLIC_READER_URL || DEFAULT_READER_URL;

/**
 * Portal publik semua workspace terbit (D-062): listener situs API di dev, nginx situs di
 * Compose. Tertanam saat build studio (`NEXT_PUBLIC_PORTAL_URL`).
 */
export const PORTAL_URL = process.env.NEXT_PUBLIC_PORTAL_URL || 'http://localhost:3003/';

/**
 * URL halaman di situs hasil build milik workspace: template `NEXT_PUBLIC_READER_URL`
 * (boleh memuat `{id}`, garis miring di akhir diabaikan) + path halaman reader.
 */
export function readerSiteUrl(
  template: string,
  workspaceId: string,
  pagePath: string | null,
): string {
  const base = template.replaceAll('{id}', encodeURIComponent(workspaceId)).replace(/\/+$/, '');
  return `${base}${pagePath ?? '/'}`;
}
