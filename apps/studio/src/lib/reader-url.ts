import { dirname } from './paths';

/**
 * Perkiraan URL halaman di reader untuk sebuah dokumen, mengikuti aturan Docusaurus:
 * `docs/` = root (routeBasePath '/'), ekstensi dibuang, `index`/`README` = folder,
 * prefiks angka (`01-intro`) dibuang, dan `slug` di frontmatter dihormati.
 * Partial (`_nama.mdx`) dan file di luar `docs/` → null.
 */
export function readerPathFor(path: string, content: string): string | null {
  if (!path.startsWith('docs/') || !/\.mdx?$/i.test(path)) return null;
  const rel = path.slice('docs/'.length);
  const segments = rel.split('/');
  if (segments.some((s) => s.startsWith('_'))) return null;

  const slug = /^---\r?\n[\s\S]*?^slug:\s*['"]?([^'"\r\n]+?)['"]?\s*$/m.exec(content)?.[1];
  const dir = dirname(rel).split('/').filter(Boolean).map(stripNumberPrefix);
  if (slug) {
    if (slug.startsWith('/')) return slug;
    return `/${[...dir, slug].join('/')}`;
  }

  const file = stripNumberPrefix((segments.at(-1) ?? '').replace(/\.mdx?$/i, ''));
  const parts = /^(index|readme)$/i.test(file) ? dir : [...dir, file];
  return `/${parts.join('/')}`;
}

function stripNumberPrefix(segment: string): string {
  return segment.replace(/^\d+\s*[-_.]\s*/, '');
}

/** Situs hasil build workspace di listener situs API (D-054); `{id}` = ID workspace. */
export const DEFAULT_READER_URL = 'http://localhost:3003/sites/{id}';

/** Template URL situs reader yang tertanam saat build studio (`NEXT_PUBLIC_READER_URL`). */
export const READER_URL = process.env.NEXT_PUBLIC_READER_URL || DEFAULT_READER_URL;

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
