import type { Root } from 'mdast';
import remarkDirective from 'remark-directive';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkMdx from 'remark-mdx';
import remarkParse from 'remark-parse';
import { unified } from 'unified';
import { isAllowedComponent } from '../allowlist';
import type { DocFormat } from '../format';

/**
 * Round-trip editor visual (SPEC 5.3, D-032).
 *
 * Editor visual (MDXEditor) menormalisasi seluruh dokumen saat ekspor. Agar tidak ada
 * perubahan diam-diam dan tidak ada 'noise' diff:
 *
 * 1. `protect`: konstruksi yang tidak bisa diedit aman di visual (math, footnote, HTML mentah,
 *    import/export, ekspresi MDX, JSX di luar allowlist, directive selain admonition, referensi)
 *    diganti placeholder directive `:kaRaw{#rN}` / `::kaRaw{#rN}`. Teks aslinya disimpan dan
 *    dipasang kembali utuh oleh `unprotect`.
 * 2. `checkVisualSafety`: hasil ekspor visual tanpa edit harus setara secara semantik (mdast)
 *    dengan dokumen asli, blok demi blok. Bila tidak, file dibuka di mode source.
 * 3. `mergeVisualEdit`: setelah pengguna mengedit, hanya blok tingkat atas yang berubah yang
 *    memakai teks hasil editor; blok lain memakai byte asli (termasuk pemisah dan line ending).
 */

export const RAW_DIRECTIVE = 'kaRaw';

export interface RawSegment {
  /** Tipe node mdast asli (mis. `inlineMath`, `html`, `mdxjsEsm`). */
  kind: string;
  /** Teks asli apa adanya. */
  value: string;
  /** `true` bila berdiri sebagai blok (leaf directive), `false` bila inline. */
  block: boolean;
}

export interface Protected {
  markdown: string;
  raws: RawSegment[];
}

interface Position {
  start: { offset?: number; line: number };
  end: { offset?: number };
}

interface AnyNode {
  type: string;
  name?: string | null;
  value?: string;
  children?: AnyNode[];
  position?: Position;
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

type Processor = ReturnType<typeof createProcessor>;

function createProcessor(format: DocFormat) {
  const processor = unified()
    .use(remarkParse)
    .use(remarkFrontmatter, ['yaml'])
    .use(remarkGfm)
    .use(remarkDirective)
    .use(remarkMath);
  if (format === 'mdx') processor.use(remarkMdx);
  return processor;
}

const processors = new Map<DocFormat, Processor>();

/** Parse dengan sintaks yang sama dengan reader (GFM, directive, math, frontmatter, MDX). */
export function parseMarkdown(source: string, format: DocFormat): Root {
  let processor = processors.get(format);
  if (!processor) {
    processor = createProcessor(format);
    processors.set(format, processor);
  }
  return processor.parse(source);
}

const ADMONITIONS = new Set(['note', 'tip', 'info', 'warning', 'danger', 'caution', 'important']);

const BLOCK_RAW = new Set([
  'list',
  'math',
  'footnoteDefinition',
  'definition',
  'mdxjsEsm',
  'mdxFlowExpression',
  'mdxJsxFlowElement',
  'leafDirective',
  'containerDirective',
  'paragraph',
  'html',
]);

const PHRASING_PARENTS = new Set([
  'paragraph',
  'heading',
  'tableCell',
  'emphasis',
  'strong',
  'delete',
  'link',
  'linkReference',
  'mdxJsxTextElement',
  'textDirective',
]);

function isLegacyAdmonition(node: AnyNode): boolean {
  const first = node.children?.[0];
  return first?.type === 'text' && /^:{3,}/.test(first.value ?? '');
}

/** Apakah node harus dilindungi sebagai teks mentah di editor visual. */
function isRaw(node: AnyNode, previous: AnyNode | undefined, source: string): boolean {
  switch (node.type) {
    case 'link': {
      // URL polos (autolink literal GFM): ekspor editor meng-escape `:` sehingga URL rusak.
      const first = source.charAt(node.position?.start.offset ?? 0);
      return first !== '[' && first !== '<';
    }
    case 'list':
      // Lexical meleburkan daftar yang bertetangga menjadi satu daftar.
      return previous?.type === 'list';
    case 'inlineMath':
    case 'math':
    case 'footnoteReference':
    case 'footnoteDefinition':
    case 'definition':
    case 'linkReference':
    case 'imageReference':
    case 'html':
    case 'mdxjsEsm':
    case 'mdxFlowExpression':
    case 'mdxTextExpression':
    case 'textDirective':
    case 'leafDirective':
      return true;
    case 'containerDirective':
      return !ADMONITIONS.has(node.name ?? '');
    case 'mdxJsxFlowElement':
    case 'mdxJsxTextElement':
      return !node.name || !isAllowedComponent(node.name);
    case 'paragraph':
      return isLegacyAdmonition(node);
    default:
      return false;
  }
}

function offsets(node: AnyNode): [number, number] {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) throw new Error(`node ${node.type} tanpa posisi`);
  return [start, end];
}

/** Ganti konstruksi source-only dengan placeholder directive. */
export function protect(source: string, format: DocFormat): Protected {
  const tree = parseMarkdown(source, format) as unknown as AnyNode;
  const spans: { start: number; end: number; kind: string; block: boolean }[] = [];
  const walk = (node: AnyNode, parent: AnyNode | null, previous?: AnyNode) => {
    if (parent && isRaw(node, previous, source)) {
      const [start, end] = offsets(node);
      const block = BLOCK_RAW.has(node.type) && !PHRASING_PARENTS.has(parent.type);
      spans.push({ start, end, kind: node.type, block });
      return;
    }
    node.children?.forEach((child, i) => walk(child, node, node.children?.[i - 1]));
  };
  walk(tree, null);

  const raws: RawSegment[] = [];
  let markdown = '';
  let cursor = 0;
  for (const span of spans) {
    markdown += source.slice(cursor, span.start);
    const id = raws.length;
    raws.push({ kind: span.kind, value: source.slice(span.start, span.end), block: span.block });
    markdown += `${span.block ? '::' : ':'}${RAW_DIRECTIVE}{#r${id}}`;
    cursor = span.end;
  }
  markdown += source.slice(cursor);
  return { markdown, raws };
}

const PLACEHOLDER = new RegExp(`::?${RAW_DIRECTIVE}\\{#r(\\d+)\\}`, 'g');

/** Kembalikan placeholder ke teks aslinya. */
export function unprotect(markdown: string, raws: readonly RawSegment[]): string {
  return markdown.replace(PLACEHOLDER, (match, id: string) => raws[Number(id)]?.value ?? match);
}

/** Dokumen memakai nama placeholder sendiri: jangan dibuka di visual (tidak bisa dibedakan). */
export function hasPlaceholderCollision(source: string): boolean {
  return source.includes(RAW_DIRECTIVE);
}

// ---------------------------------------------------------------------------------------------
// Kesetaraan semantik

/** `**_x_**` dan `***x***` dirender sama (tebal + miring); bandingkan sebagai satu bentuk. */
function collapseStrongEmphasis(node: AnyNode): AnyNode {
  const only = node.children?.length === 1 ? node.children[0] : undefined;
  const pair =
    (node.type === 'strong' && only?.type === 'emphasis') ||
    (node.type === 'emphasis' && only?.type === 'strong');
  return pair && only ? { type: 'strongEmphasis', children: only.children ?? [] } : node;
}

const DROP_KEYS = new Set(['position', 'spread', 'data']);

function canon(input: AnyNode): unknown {
  const node = collapseStrongEmphasis(input);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (DROP_KEYS.has(key)) continue;
    if (key === 'children' && Array.isArray(value)) {
      out.children = mergeText(value as AnyNode[]).map(canon);
    } else if (key === 'attributes' && Array.isArray(value)) {
      out.attributes = (value as AnyNode[]).map(canonAttribute);
    } else if (key === 'value' && typeof value === 'string') {
      const lf = value.replace(/\r\n?/g, '\n');
      out.value = node.type === 'text' ? lf.replace(/[ \t]*\n[ \t]*/g, '\n') : lf;
    } else if (value !== null && value !== undefined) {
      out[key] = value;
    }
  }
  // Satu-satunya data yang bermakna: label directive (`:::note[Judul]`).
  if (node.data?.directiveLabel) out.directiveLabel = true;
  return out;
}

function canonAttribute(attribute: AnyNode): unknown {
  const value = attribute.value as unknown;
  return {
    type: attribute.type,
    name: attribute.name ?? null,
    value:
      value && typeof value === 'object'
        ? { type: (value as AnyNode).type, value: (value as AnyNode).value }
        : (value ?? null),
  };
}

function mergeText(children: AnyNode[]): AnyNode[] {
  const out: AnyNode[] = [];
  for (const child of children) {
    const last = out.at(-1);
    if (child.type === 'text' && last?.type === 'text') {
      out[out.length - 1] = { ...last, value: `${last.value ?? ''}${child.value ?? ''}` };
    } else {
      out.push(child);
    }
  }
  return out;
}

interface Block {
  start: number;
  end: number;
  node: AnyNode;
}

function topBlocks(source: string, format: DocFormat): Block[] {
  const tree = parseMarkdown(source, format) as unknown as AnyNode;
  return (tree.children ?? [])
    .filter((node) => !(node.type === 'paragraph' && (node.children?.length ?? 0) === 0))
    .map((node) => {
      const [start, end] = offsets(node);
      return { start, end, node };
    });
}

const key = (block: Block) => JSON.stringify(canon(block.node));

/** Potongan kecil di sekitar perbedaan pertama, untuk log dan pesan pengembang. */
function describeDifference(left: string | undefined, right: string | undefined): string {
  if (!left || !right) return `jumlah blok berbeda (${left ? 'blok hilang' : 'blok tambahan'})`;
  let i = 0;
  while (i < left.length && left[i] === right[i]) i++;
  const from = Math.max(0, i - 30);
  return `${left.slice(from, i + 30)} ≠ ${right.slice(from, i + 30)}`;
}

export type SafetyResult = { ok: true } | { ok: false; line: number; reason: string };

/**
 * Bandingkan dokumen asli dengan hasil ekspor visual tanpa edit. Setara bila jumlah blok
 * tingkat atas sama dan setiap pasangan blok sama secara semantik.
 */
export function checkVisualSafety(
  original: string,
  normalized: string,
  format: DocFormat,
): SafetyResult {
  let a: Block[];
  let b: Block[];
  try {
    a = topBlocks(original, format);
    b = topBlocks(normalized, format);
  } catch (error) {
    return { ok: false, line: 1, reason: `parse: ${(error as Error).message}` };
  }
  const count = Math.max(a.length, b.length);
  for (let i = 0; i < count; i++) {
    const left = a[i];
    const right = b[i];
    const leftKey = left && key(left);
    const rightKey = right && key(right);
    if (!leftKey || !rightKey || leftKey !== rightKey) {
      const line = (left ?? a.at(-1))?.node.position?.start.line ?? 1;
      return { ok: false, line, reason: describeDifference(leftKey, rightKey) };
    }
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------------------------
// Penggabungan

function dominantEol(text: string): '\n' | '\r\n' {
  const crlf = text.split('\r\n').length - 1;
  const lf = text.split('\n').length - 1 - crlf;
  return crlf > lf ? '\r\n' : '\n';
}

/** Pasangan indeks (j di `b` → i di `a`) dengan urutan sama dan nilai sama (LCS). */
function lcs(a: readonly string[], b: readonly string[]): Map<number, number> {
  const n = a.length;
  const m = b.length;
  const width = m + 1;
  const table = new Int32Array((n + 1) * width);
  const at = (i: number, j: number) => table[i * width + j] ?? 0;
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i * width + j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const matches = new Map<number, number>();
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      matches.set(j, i);
      i++;
      j++;
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      i++;
    } else {
      j++;
    }
  }
  return matches;
}

/**
 * Gabungkan edit visual ke dokumen asli.
 *
 * @param original dokumen saat editor visual dibuka (sumber byte asli)
 * @param normalized ekspor editor sebelum diedit (sudah `unprotect`)
 * @param edited ekspor editor setelah diedit (sudah `unprotect`)
 * @returns dokumen hasil; identik dengan `original` bila `edited` sama dengan `normalized`
 */
export function mergeVisualEdit(
  original: string,
  normalized: string,
  edited: string,
  format: DocFormat,
): string {
  if (edited === normalized) return original;
  const eol = dominantEol(original);
  const fix = (text: string) => (eol === '\n' ? text : text.replace(/\r?\n/g, '\r\n'));

  const o = topBlocks(original, format);
  const n = topBlocks(normalized, format);
  const e = topBlocks(edited, format);
  const fallback = fix(edited);
  const first = o[0];
  const last = o.at(-1);
  if (!first || !last || o.length !== n.length || e.length === 0) return fallback;

  const matches = lcs(
    n.map((b) => normalized.slice(b.start, b.end)),
    e.map((b) => edited.slice(b.start, b.end)),
  );

  /** Teks asli di antara blok asli `k` dan `k + 1`. */
  const gap = (k: number): string | null => {
    const left = o[k];
    const right = o[k + 1];
    return left && right ? original.slice(left.end, right.start) : null;
  };

  /**
   * Di sekitar blok baru/berubah, pakai pemisah asli di sisi blok yang tidak berubah agar
   * baris kosong tambahan milik penulis tidak hilang. Hanya pemisah dengan baris kosong
   * (selalu aman memisahkan dua blok); selain itu pemisah editor. Setiap celah asli dipakai
   * paling banyak sekali (blok sisipan tidak menggandakan baris kosong).
   */
  const usedGaps = new Set<number>();
  const separator = (before: number | null, current: number | undefined): string | null => {
    const k = before ?? (current !== undefined && current > 0 ? current - 1 : -1);
    const text = k >= 0 && !usedGaps.has(k) ? gap(k) : null;
    if (text === null || !/\n[ \t]*\r?\n/.test(text)) return null;
    usedGaps.add(k);
    return text;
  };

  let out = '';
  let previous: number | null = null; // indeks blok asli dari blok sebelumnya (null = baru)
  let previousEnd = 0;
  e.forEach((block, j) => {
    const i = matches.get(j);
    const source = i === undefined ? undefined : o[i];
    if (j === 0) {
      out += i === 0 ? original.slice(0, first.start) : fix(edited.slice(0, block.start));
    } else if (i !== undefined && previous === i - 1) {
      out += gap(i - 1) ?? '';
    } else {
      out += separator(previous, i) ?? fix(edited.slice(previousEnd, block.start));
    }
    out += source
      ? original.slice(source.start, source.end)
      : fix(edited.slice(block.start, block.end));
    previous = i ?? null;
    previousEnd = block.end;
  });
  out += original.slice(last.end);

  // Jaring pengaman: hasil gabungan harus setara dengan maksud editor. Bila tidak (mis. dua
  // daftar bertetangga melebur), pakai ekspor editor apa adanya: diff lebih besar, isi benar.
  const merged = topBlocks(out, format).map(key);
  const intended = e.map(key);
  if (merged.length !== intended.length || merged.some((k, idx) => k !== intended[idx])) {
    return fallback;
  }
  return out;
}
