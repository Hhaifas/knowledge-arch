import { parse as parseYaml } from 'yaml';

export interface ExtractedDoc {
  title: string;
  description: string;
  tags: string[];
  headings: string[];
  /** Teks polos untuk indeks (markup dibuang, isi code block dipertahankan). */
  body: string;
  /** Baris (mulai 1) tempat isi setelah frontmatter dimulai. */
  bodyLine: number;
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

function asStrings(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.flatMap((v) => {
      if (typeof v === 'string') return [v];
      // Docusaurus juga menerima tag berupa objek { label, permalink }.
      if (v && typeof v === 'object' && typeof (v as { label?: unknown }).label === 'string') {
        return [(v as { label: string }).label];
      }
      return [];
    });
  }
  return typeof value === 'string' ? [value] : [];
}

/** Buang markup Markdown/MDX dari satu baris (untuk indeks dan cuplikan). */
export function plainLine(line: string): string {
  return line
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ')
    .replace(/<\/?[A-Za-z][^>]*>/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>+|[-*+]|\d+[.)]|:::+\w*)\s+/, '')
    .replace(/^\s*(```+|~~~+|:::+).*$/, '')
    .replace(/[*_`~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Ambil judul, tag, heading, dan teks polos dari dokumen `.md`/`.mdx`. */
export function extractDocument(path: string, content: string): ExtractedDoc {
  let data: Record<string, unknown> = {};
  let body = content;
  let bodyLine = 1;
  const fm = FRONTMATTER.exec(content);
  if (fm) {
    try {
      const parsed: unknown = parseYaml(fm[1] ?? '');
      if (parsed && typeof parsed === 'object') data = parsed as Record<string, unknown>;
    } catch {
      // YAML rusak: tetap indeks isinya (panel Problems yang melaporkannya).
    }
    body = content.slice(fm[0].length);
    bodyLine = fm[0].split('\n').length - (fm[0].endsWith('\n') ? 1 : 0) + 1;
  }
  body = body.replace(/\{\/\*[\s\S]*?\*\/\}/g, ' ');
  const lines = body.split(/\r?\n/);
  const headings: string[] = [];
  const text: string[] = [];
  for (const line of lines) {
    if (/^\s*(import|export)\s/.test(line)) continue;
    const heading = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
    if (heading?.[1]) headings.push(plainLine(heading[1]));
    const plain = plainLine(line);
    if (plain) text.push(plain);
  }
  const fileName =
    path
      .split('/')
      .pop()
      ?.replace(/\.mdx?$/, '') ?? path;
  const title =
    (typeof data.title === 'string' && data.title) ||
    (typeof data.sidebar_label === 'string' && data.sidebar_label) ||
    headings[0] ||
    fileName;
  return {
    title,
    description: typeof data.description === 'string' ? data.description : '',
    tags: asStrings(data.tags),
    headings,
    body: text.join('\n'),
    bodyLine,
  };
}

export interface Snippet {
  text: string;
  line: number;
  /** Rentang [awal, akhir) di `text` yang cocok dengan kata kunci. */
  highlights: [number, number][];
}

const SNIPPET_LENGTH = 180;

/**
 * Cuplikan baris pertama yang memuat kata kunci, dengan rentang sorotan. Baris dihitung pada
 * isi asli agar studio bisa melompat ke baris itu.
 */
export function snippetFor(content: string, terms: string[], fromLine = 1): Snippet | null {
  const words = terms.map((t) => t.toLowerCase()).filter(Boolean);
  if (words.length === 0) return null;
  const lines = content.split(/\r?\n/);
  for (let i = Math.max(0, fromLine - 1); i < lines.length; i++) {
    const plain = plainLine(lines[i] ?? '');
    const lower = plain.toLowerCase();
    const first = Math.min(...words.map((w) => lower.indexOf(w)).filter((n) => n >= 0));
    if (!Number.isFinite(first)) continue;
    const start = Math.max(0, first - 60);
    let text = plain.slice(start, start + SNIPPET_LENGTH);
    if (start > 0) text = `…${text}`;
    if (start + SNIPPET_LENGTH < plain.length) text = `${text}…`;
    const highlights: [number, number][] = [];
    const lowerText = text.toLowerCase();
    for (const word of words) {
      for (let at = lowerText.indexOf(word); at !== -1; at = lowerText.indexOf(word, at + 1)) {
        highlights.push([at, at + word.length]);
      }
    }
    highlights.sort((a, b) => a[0] - b[0]);
    // Gabungkan rentang yang bertumpuk.
    const merged: [number, number][] = [];
    for (const range of highlights) {
      const last = merged.at(-1);
      if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
      else merged.push([range[0], range[1]]);
    }
    return { text, line: i + 1, highlights: merged };
  }
  return null;
}
