import { isMap, isScalar, isSeq, parseDocument, type Node, type Pair } from 'yaml';
import { z } from 'zod';

/**
 * Frontmatter editor (SPEC 5.4 no. 5): form untuk field umum Docusaurus, sinkron dua arah
 * dengan YAML di dokumen. Aturan round-trip berlaku: mengubah satu field hanya mengganti
 * teks nilai field itu di YAML. Kunci lain, komentar, urutan, dan gaya kutip tidak disentuh.
 */

export const FRONTMATTER_FIELDS = [
  'title',
  'description',
  'sidebar_position',
  'tags',
  'slug',
] as const;
export type FrontmatterField = (typeof FRONTMATTER_FIELDS)[number];

const text = z.string().trim().min(1, 'required').max(300, 'tooLong');

export const frontmatterSchema = z.object({
  title: text.optional(),
  description: z.string().trim().max(500, 'tooLong').optional(),
  sidebar_position: z.number('number').finite('number').optional(),
  tags: z.array(z.string().trim().min(1, 'required').max(60, 'tooLong')).optional(),
  slug: z
    .string()
    .trim()
    .regex(/^[^\s?#]+$/, 'slug')
    .optional(),
});

/** Kunci pesan error yang bisa diterjemahkan; pesan Zod lain menjadi 'invalid'. */
export const FRONTMATTER_ERRORS = ['required', 'tooLong', 'number', 'slug', 'invalid'] as const;
export type FrontmatterError = (typeof FRONTMATTER_ERRORS)[number];

function errorKey(message: string | undefined): FrontmatterError {
  return (FRONTMATTER_ERRORS as readonly string[]).includes(message ?? '')
    ? (message as FrontmatterError)
    : 'invalid';
}

export type FrontmatterValues = Partial<{
  title: string;
  description: string;
  sidebar_position: number;
  tags: string[];
  slug: string;
}>;

export interface FrontmatterBlock {
  /** Offset awal dan akhir teks YAML (di antara pagar `---`) di dalam dokumen. */
  start: number;
  end: number;
  yaml: string;
}

/** Lokasi blok frontmatter di awal dokumen; null bila tidak ada. */
export function findFrontmatter(source: string): FrontmatterBlock | null {
  const open = /^---[ \t]*\r?\n/.exec(source);
  if (!open) return null;
  const start = open[0].length;
  const close = /^---[ \t]*\r?$/gm;
  close.lastIndex = start;
  const match = close.exec(source);
  if (!match) return null;
  return { start, end: match.index, yaml: source.slice(start, match.index) };
}

export type ParsedFrontmatter =
  | {
      ok: true;
      block: FrontmatterBlock | null;
      values: FrontmatterValues;
      /** Kunci lain di frontmatter (tidak diedit lewat form, tetap dipertahankan). */
      otherKeys: string[];
      /** Error validasi per field (kunci pesan). */
      errors: Partial<Record<FrontmatterField, FrontmatterError>>;
    }
  | { ok: false; error: string };

export function parseFrontmatter(source: string): ParsedFrontmatter {
  const block = findFrontmatter(source);
  if (!block) return { ok: true, block: null, values: {}, otherKeys: [], errors: {} };
  const doc = parseDocument(block.yaml);
  if (doc.errors.length > 0) return { ok: false, error: doc.errors[0]?.message ?? 'YAML' };
  const data: unknown = doc.toJS();
  if (data !== null && (typeof data !== 'object' || Array.isArray(data))) {
    return { ok: false, error: 'not_a_map' };
  }
  const record = (data ?? {}) as Record<string, unknown>;
  const values: FrontmatterValues = {};
  const errors: Partial<Record<FrontmatterField, FrontmatterError>> = {};
  for (const field of FRONTMATTER_FIELDS) {
    if (!(field in record)) continue;
    const result = frontmatterSchema.shape[field].safeParse(record[field]);
    if (result.success) Object.assign(values, { [field]: result.data });
    else errors[field] = errorKey(result.error.issues[0]?.message);
  }
  const otherKeys = Object.keys(record).filter(
    (k) => !(FRONTMATTER_FIELDS as readonly string[]).includes(k),
  );
  return { ok: true, block, values, otherKeys, errors };
}

/** Validasi nilai dari form sebelum ditulis; kunci pesan per field. */
export function validateField(
  field: FrontmatterField,
  value: FrontmatterValues[FrontmatterField],
): FrontmatterError | null {
  if (value === undefined) return null;
  const result = frontmatterSchema.shape[field].safeParse(value);
  return result.success ? null : errorKey(result.error.issues[0]?.message);
}

/** Teks YAML untuk satu nilai skalar: polos bila aman, selain itu dikutip JSON. */
function scalarText(value: string | number): string {
  if (typeof value === 'number') return String(value);
  const plain = parseDocument(`k: ${value}`, { prettyErrors: false });
  const safe =
    value === value.trim() &&
    value !== '' &&
    !/[#:{}[\],&*!|>'"%@`]/.test(value) &&
    !/^[-?]/.test(value) &&
    // Boolean YAML 1.1 (masih dipakai sebagian parser).
    !/^(y|yes|n|no|on|off)$/i.test(value) &&
    plain.errors.length === 0 &&
    plain.get('k') === value;
  return safe ? value : JSON.stringify(value);
}

function flowList(values: string[]): string {
  return `[${values.map(scalarText).join(', ')}]`;
}

/**
 * Ubah satu field frontmatter. `undefined` menghapus field. Mengembalikan dokumen baru,
 * atau dokumen yang sama persis bila nilainya tidak berubah. Melempar bila YAML tidak valid
 * (pengguna harus memperbaikinya di mode Source).
 */
export function updateFrontmatter(
  source: string,
  field: FrontmatterField,
  value: FrontmatterValues[FrontmatterField],
): string {
  const block = findFrontmatter(source);
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  if (!block) {
    if (value === undefined) return source;
    return `---${eol}${field}: ${valueText(value)}${eol}---${eol}${eol}${source}`;
  }

  const doc = parseDocument(block.yaml, { keepSourceTokens: true });
  if (doc.errors.length > 0) throw new Error(doc.errors[0]?.message ?? 'YAML tidak valid');
  const root = doc.contents;
  if (root !== null && !isMap(root)) throw new Error('Frontmatter bukan map');
  const pair = root?.items.find((p) => isScalar(p.key) && p.key.value === field) as
    Pair<Node, Node | null> | undefined;
  const yaml = block.yaml;

  let next: string;
  if (!pair) {
    if (value === undefined) return source;
    const sep = yaml === '' || yaml.endsWith('\n') ? '' : eol;
    next = `${yaml}${sep}${field}: ${valueText(value)}${eol}`;
  } else {
    const current: unknown = pair.value ? doc.getIn([field]) : null;
    if (JSON.stringify(current) === JSON.stringify(value ?? null) && value !== undefined) {
      return source;
    }
    const keyRange = pair.key.range;
    if (!keyRange) throw new Error('Rentang YAML tidak diketahui');
    if (value === undefined) {
      // Hapus baris kunci hingga akhir nilainya (termasuk daftar blok di baris berikutnya).
      const lineStart = yaml.lastIndexOf('\n', keyRange[0] - 1) + 1;
      const valueEnd = pair.value?.range?.[2] ?? keyRange[2];
      let lineEnd = yaml.indexOf('\n', Math.max(valueEnd - 1, keyRange[1]));
      lineEnd = lineEnd === -1 ? yaml.length : lineEnd + 1;
      next = yaml.slice(0, lineStart) + yaml.slice(lineEnd);
    } else if (pair.value?.range) {
      const [from, valueEnd] = pair.value.range;
      const blockSeq = isSeq(pair.value) && !pair.value.flow;
      if (blockSeq && Array.isArray(value) && value.length > 0) {
        const lineStart = yaml.lastIndexOf('\n', from - 1) + 1;
        const indent = yaml.slice(lineStart, from);
        const items = value.map((v) => `${indent}- ${scalarText(v)}`).join(eol);
        // Item pertama mewarisi indentasi asli di depannya.
        next = yaml.slice(0, lineStart) + items + yaml.slice(trimTrailingNewline(yaml, valueEnd));
      } else {
        next = yaml.slice(0, from) + valueText(value) + yaml.slice(valueEnd);
      }
    } else {
      // `kunci:` tanpa nilai.
      const at = keyRange[1];
      const colon = yaml.indexOf(':', at);
      next = `${yaml.slice(0, colon + 1)} ${valueText(value)}${yaml.slice(colon + 1)}`;
    }
  }
  return source.slice(0, block.start) + next + source.slice(block.end);
}

function trimTrailingNewline(yaml: string, end: number): number {
  let i = end;
  while (i > 0 && (yaml[i - 1] === '\n' || yaml[i - 1] === '\r')) i--;
  return i;
}

function valueText(value: NonNullable<FrontmatterValues[FrontmatterField]>): string {
  return Array.isArray(value) ? flowList(value) : scalarText(value);
}
