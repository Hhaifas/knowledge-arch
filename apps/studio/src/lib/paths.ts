export function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

export function dirname(path: string): string {
  const i = path.lastIndexOf('/');
  return i === -1 ? '' : path.slice(0, i);
}

export function joinPath(dir: string, name: string): string {
  return dir ? `${dir}/${name}` : name;
}

/** true bila `path` sama dengan `ancestor` atau berada di dalamnya. */
export function isSameOrInside(path: string, ancestor: string): boolean {
  return path === ancestor || path.startsWith(`${ancestor}/`);
}

export type FileKind = 'markdown' | 'mdx' | 'image' | 'json' | 'code' | 'other';

export function fileKind(path: string): FileKind {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  if (ext === 'md') return 'markdown';
  if (ext === 'mdx') return 'mdx';
  if (['png', 'jpg', 'jpeg', 'gif', 'svg', 'webp', 'avif', 'ico'].includes(ext)) return 'image';
  if (ext === 'json') return 'json';
  if (['ts', 'tsx', 'js', 'jsx', 'css', 'yml', 'yaml', 'toml'].includes(ext)) return 'code';
  return 'other';
}

export function isDocument(path: string): boolean {
  const kind = fileKind(path);
  return kind === 'markdown' || kind === 'mdx';
}

/**
 * Validasi nama satu segmen (file/folder) yang diketik pengguna. Mengembalikan kunci pesan
 * i18n bila tidak valid. Keamanan path tetap dicek ulang oleh API (path-safety).
 */
export function validateName(name: string): 'empty' | 'slash' | 'dots' | null {
  const trimmed = name.trim();
  if (!trimmed) return 'empty';
  if (/[/\\]/.test(trimmed)) return 'slash';
  if (trimmed === '.' || trimmed === '..') return 'dots';
  return null;
}

/** Judul awal untuk dokumen baru dari nama file: `panduan-mulai.md` → `Panduan mulai`. */
export function titleFromFilename(name: string): string {
  const stem = name
    .replace(/\.[^.]+$/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return stem ? stem.charAt(0).toUpperCase() + stem.slice(1) : name;
}

export function newDocumentContent(name: string): string {
  const title = titleFromFilename(name);
  return `---\ntitle: ${JSON.stringify(title)}\n---\n\n# ${title}\n\n`;
}
