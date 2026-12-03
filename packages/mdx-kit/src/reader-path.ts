/**
 * Perkiraan URL halaman di reader untuk sebuah dokumen, mengikuti aturan Docusaurus:
 * `docs/` = root (routeBasePath '/'), ekstensi dibuang, `index`/`README` = folder,
 * prefiks angka (`01-intro`) dibuang, dan `slug` di frontmatter dihormati.
 * Partial (`_nama.mdx`) dan file di luar `docs/` → null.
 *
 * Dipakai studio (tombol "Buka di Reader", panel analitik) dan API (portal publik).
 */
export function readerPathFor(path: string, content: string): string | null {
  if (!path.startsWith('docs/') || !/\.mdx?$/i.test(path)) return null;
  const rel = path.slice('docs/'.length);
  const segments = rel.split('/');
  if (segments.some((s) => s.startsWith('_'))) return null;

  const slug = /^---\r?\n[\s\S]*?^slug:\s*['"]?([^'"\r\n]+?)['"]?\s*$/m.exec(content)?.[1];
  const dir = segments.slice(0, -1).filter(Boolean).map(stripNumberPrefix);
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
