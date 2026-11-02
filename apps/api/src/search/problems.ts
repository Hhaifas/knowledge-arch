import { posix } from 'node:path';
import { parseDocument } from 'yaml';
import { z } from 'zod';
import { plainLine } from './extract.ts';

export type ProblemCode =
  | 'mdx_syntax'
  | 'broken_link'
  | 'broken_anchor'
  | 'missing_image'
  | 'invalid_frontmatter'
  | 'invalid_category'
  | 'invalid_site_config';

export interface Problem {
  path: string;
  line: number;
  severity: 'error' | 'warning';
  code: ProblemCode;
  message: string;
  /** Tautan atau gambar yang bermasalah. */
  target?: string;
}

/**
 * Field frontmatter Docusaurus yang dikenal; field lain dibiarkan. Hanya tipe yang dicek, agar
 * kesalahan yang menggagalkan build (mis. `sidebar_position: dua`) tertangkap lebih awal.
 */
const FrontmatterSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    sidebar_label: z.string(),
    sidebar_position: z.number(),
    sidebar_class_name: z.string(),
    description: z.string(),
    slug: z.string(),
    tags: z.array(z.union([z.string(), z.object({ label: z.string() }).loose()])),
    keywords: z.array(z.string()),
    image: z.string(),
    draft: z.boolean(),
    unlisted: z.boolean(),
    hide_title: z.boolean(),
    hide_table_of_contents: z.boolean(),
    pagination_prev: z.string().nullable(),
    pagination_next: z.string().nullable(),
    toc_min_heading_level: z.number().int().min(2).max(6),
    toc_max_heading_level: z.number().int().min(2).max(6),
  })
  .partial()
  .loose();

const CategorySchema = z
  .object({
    label: z.string(),
    position: z.number(),
    collapsible: z.boolean(),
    collapsed: z.boolean(),
    className: z.string(),
    link: z.union([z.null(), z.object({ type: z.enum(['doc', 'generated-index']) }).loose()]),
    customProps: z.record(z.string(), z.unknown()),
  })
  .partial()
  .loose();

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const LINK = /(!?)\[((?:[^\]\\]|\\.)*)\]\(\s*<?([^)\s>]+)>?(?:\s+["'(][^)]*)?\)/g;
const DEFINITION = /^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/;
const HTML_IMG = /<img\b[^>]*\bsrc=["']([^"']+)["']/gi;
const DOC = /\.mdx?$/i;

/** Slug heading ala github-slugger (dipakai Docusaurus untuk ID heading). */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /g, '-');
}

/** ID heading dokumen: `{#id}` eksplisit atau slug teks, dengan sufiks -1, -2 untuk duplikat. */
export function headingIds(content: string): Set<string> {
  const ids = new Set<string>();
  const seen = new Map<string, number>();
  let fence: string | null = null;
  for (const line of content.split(/\r?\n/)) {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker[0] ?? null;
      else if (marker[0] === fence) fence = null;
      continue;
    }
    if (fence) continue;
    const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line)?.[1];
    if (heading === undefined) continue;
    const explicit = /\{#([^}\s]+)\}\s*$/.exec(heading)?.[1];
    if (explicit) {
      ids.add(explicit);
      continue;
    }
    const base = slugify(plainLine(heading));
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    ids.add(count === 0 ? base : `${base}-${count}`);
  }
  return ids;
}

interface Reference {
  kind: 'link' | 'image';
  target: string;
  line: number;
}

/** Tautan dan gambar di luar code block dan inline code. */
export function references(content: string): Reference[] {
  const found: Reference[] = [];
  let fence: string | null = null;
  content.split(/\r?\n/).forEach((raw, i) => {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(raw)?.[1];
    if (marker) {
      if (!fence) fence = marker[0] ?? null;
      else if (marker[0] === fence) fence = null;
      return;
    }
    if (fence) return;
    const line = raw.replace(/`[^`]*`/g, (m) => ' '.repeat(m.length));
    for (const m of line.matchAll(LINK)) {
      if (m[3]) found.push({ kind: m[1] ? 'image' : 'link', target: m[3], line: i + 1 });
    }
    const definition = DEFINITION.exec(line)?.[1];
    if (definition) found.push({ kind: 'link', target: definition, line: i + 1 });
    for (const m of line.matchAll(HTML_IMG)) {
      if (m[1]) found.push({ kind: 'image', target: m[1], line: i + 1 });
    }
  });
  return found;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Path tujuan di workspace untuk target relatif/absolut; null bila keluar dari workspace. */
function resolveTarget(from: string, target: string, absoluteRoot: string): string | null {
  const clean = safeDecode(target);
  const joined = clean.startsWith('/')
    ? posix.join(absoluteRoot, clean)
    : posix.join(posix.dirname(from), clean);
  const normalized = posix.normalize(joined);
  return normalized.startsWith('../') || normalized === '..' ? null : normalized;
}

function lineOfOffset(content: string, offset: number): number {
  return content.slice(0, offset).split('\n').length;
}

export interface CheckInput {
  /** Dokumen `.md`/`.mdx` (isi teks) per path. */
  docs: ReadonlyMap<string, string>;
  /** Semua file di tree (termasuk aset). */
  files: ReadonlySet<string>;
  /** Isi `_category_.json` per path. */
  categories: ReadonlyMap<string, string>;
}

/** Problem frontmatter (YAML rusak atau tipe field salah). */
export function frontmatterProblems(path: string, content: string): Problem[] {
  const fm = FRONTMATTER.exec(content);
  if (!fm) return [];
  const doc = parseDocument(fm[1] ?? '');
  if (doc.errors.length > 0) {
    const error = doc.errors[0];
    const line = (error?.linePos?.[0]?.line ?? 1) + 1; // +1 untuk baris `---`
    return [
      {
        path,
        line,
        severity: 'error',
        code: 'invalid_frontmatter',
        message: `YAML tidak valid: ${error?.message.split('\n')[0] ?? ''}`,
      },
    ];
  }
  const data: unknown = doc.toJS();
  if (data === null || data === undefined) return [];
  if (typeof data !== 'object' || Array.isArray(data)) {
    return [
      {
        path,
        line: 1,
        severity: 'error',
        code: 'invalid_frontmatter',
        message: 'Frontmatter harus berupa pasangan kunci: nilai',
      },
    ];
  }
  const parsed = FrontmatterSchema.safeParse(data);
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => {
    const key = String(issue.path[0] ?? '');
    const at = (fm[1] ?? '').search(new RegExp(`^${key}\\s*:`, 'm'));
    return {
      path,
      line: at === -1 ? 1 : lineOfOffset(fm[1] ?? '', at) + 1,
      severity: 'error' as const,
      code: 'invalid_frontmatter' as const,
      message: `Field "${issue.path.join('.')}": ${issue.message}`,
    };
  });
}

/** Tautan ke dokumen yang tidak ada, anchor yang tidak ada, dan gambar yang hilang. */
export function linkProblems(path: string, content: string, input: CheckInput): Problem[] {
  const problems: Problem[] = [];
  const anchors = new Map<string, Set<string>>();
  const idsOf = (docPath: string) => {
    let ids = anchors.get(docPath);
    if (!ids) {
      ids = headingIds(input.docs.get(docPath) ?? '');
      anchors.set(docPath, ids);
    }
    return ids;
  };
  for (const ref of references(content)) {
    const { target } = ref;
    if (SCHEME.test(target) || target.startsWith('//')) continue;
    const [beforeHash = '', hash] = target.split('#', 2);
    const filePart = beforeHash.split('?', 1)[0] ?? '';
    if (ref.kind === 'image') {
      if (!filePart) continue;
      // Gambar absolut `/img/x.png` disajikan dari folder static/.
      const resolved = resolveTarget(path, filePart, 'static');
      if (!resolved || !input.files.has(resolved)) {
        problems.push({
          path,
          line: ref.line,
          severity: 'error',
          code: 'missing_image',
          message: `Gambar tidak ditemukan: ${filePart}`,
          target,
        });
      }
      continue;
    }
    if (!filePart) {
      if (hash && !idsOf(path).has(safeDecode(hash))) {
        problems.push({
          path,
          line: ref.line,
          severity: 'warning',
          code: 'broken_anchor',
          message: `Heading #${hash} tidak ada di dokumen ini`,
          target,
        });
      }
      continue;
    }
    // Tautan tanpa ekstensi adalah URL route Docusaurus; tidak bisa dicek tanpa build.
    if (!DOC.test(filePart)) continue;
    const resolved = resolveTarget(path, filePart, 'docs');
    if (!resolved || !input.docs.has(resolved)) {
      problems.push({
        path,
        line: ref.line,
        severity: 'error',
        code: 'broken_link',
        message: `Dokumen tidak ditemukan: ${filePart}`,
        target,
      });
      continue;
    }
    if (hash && !idsOf(resolved).has(safeDecode(hash))) {
      problems.push({
        path,
        line: ref.line,
        severity: 'warning',
        code: 'broken_anchor',
        message: `Heading #${hash} tidak ada di ${resolved}`,
        target,
      });
    }
  }
  return problems;
}

export function categoryProblems(path: string, content: string): Problem[] {
  let data: unknown;
  try {
    data = JSON.parse(content);
  } catch (error) {
    return [
      {
        path,
        line: 1,
        severity: 'error',
        code: 'invalid_category',
        message: `JSON tidak valid: ${(error as Error).message}`,
      },
    ];
  }
  const parsed = CategorySchema.safeParse(data);
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => ({
    path,
    line: 1,
    severity: 'error' as const,
    code: 'invalid_category' as const,
    message: `Field "${issue.path.join('.')}": ${issue.message}`,
  }));
}
