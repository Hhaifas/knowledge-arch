import type { Comment, CommentAnchor } from './api';

const CONTEXT = 32;
const MAX_QUOTE = 1000;

/** Jangkar dari seleksi `[from, to)` pada teks dokumen; null bila seleksi kosong. */
export function makeAnchor(text: string, from: number, to: number): CommentAnchor | null {
  const start = Math.min(from, to);
  const end = Math.min(Math.max(from, to), start + MAX_QUOTE);
  const quote = text.slice(start, end);
  if (!quote.trim()) return null;
  return {
    quote,
    prefix: text.slice(Math.max(0, start - CONTEXT), start),
    suffix: text.slice(end, end + CONTEXT),
    line: text.slice(0, start).split('\n').length,
  };
}

function lineStart(text: string, line: number): number {
  let pos = 0;
  for (let i = 1; i < line; i++) {
    const next = text.indexOf('\n', pos);
    if (next === -1) return text.length;
    pos = next + 1;
  }
  return pos;
}

function commonSuffix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

function commonPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/**
 * Cari posisi kutipan di teks terkini. Bila muncul beberapa kali, pilih yang konteksnya paling
 * cocok, lalu yang paling dekat dengan baris semula. null bila kutipan sudah tidak ada (teks
 * diedit); pemakai lalu menampilkan komentar sebagai "terlepas".
 */
export function locateAnchor(
  text: string,
  anchor: CommentAnchor,
): { from: number; to: number } | null {
  const origin = lineStart(text, anchor.line);
  let best: { from: number; score: number; distance: number } | null = null;
  for (let at = text.indexOf(anchor.quote); at !== -1; at = text.indexOf(anchor.quote, at + 1)) {
    const score =
      commonSuffix(text.slice(Math.max(0, at - anchor.prefix.length), at), anchor.prefix) +
      commonPrefix(text.slice(at + anchor.quote.length), anchor.suffix);
    const distance = Math.abs(at - origin);
    if (!best || score > best.score || (score === best.score && distance < best.distance)) {
      best = { from: at, score, distance };
    }
  }
  return best ? { from: best.from, to: best.from + anchor.quote.length } : null;
}

export function lineOf(text: string, pos: number): number {
  return text.slice(0, pos).split('\n').length;
}

export interface Thread {
  root: Comment;
  replies: Comment[];
}

/** Kelompokkan daftar datar (terlama dulu) menjadi thread. */
export function toThreads(comments: Comment[]): Thread[] {
  const threads = new Map<string, Thread>();
  for (const c of comments) if (!c.parentId) threads.set(c.id, { root: c, replies: [] });
  for (const c of comments) if (c.parentId) threads.get(c.parentId)?.replies.push(c);
  return [...threads.values()];
}

// ---------------------------------------------------------------------------
// Mention: disimpan sebagai `@[Nama](user:ID)`, ditulis dan ditampilkan sebagai `@Nama`.
// ---------------------------------------------------------------------------

const TOKEN = /@\[([^\]\n]{1,100})\]\(user:([A-Za-z0-9_-]{1,200})\)/g;

export type BodySegment =
  { kind: 'text'; text: string } | { kind: 'mention'; name: string; id: string };

export function parseBody(body: string): BodySegment[] {
  const segments: BodySegment[] = [];
  let last = 0;
  for (const match of body.matchAll(TOKEN)) {
    if (match.index > last) segments.push({ kind: 'text', text: body.slice(last, match.index) });
    segments.push({ kind: 'mention', name: match[1] ?? '', id: match[2] ?? '' });
    last = match.index + match[0].length;
  }
  if (last < body.length) segments.push({ kind: 'text', text: body.slice(last) });
  return segments;
}

/** Ganti `@Nama` yang dipilih dari daftar member menjadi token (nama terpanjang dulu). */
export function encodeMentions(text: string, picked: ReadonlyMap<string, string>): string {
  const names = [...picked.keys()].sort((a, b) => b.length - a.length);
  if (names.length === 0) return text;
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const pattern = new RegExp(`@(${escaped.join('|')})(?![\\p{L}\\p{N}_])`, 'gu');
  return text.replace(pattern, (match, name: string) => {
    const id = picked.get(name);
    return id ? `@[${name.replace(/[[\]\n]/g, '')}](user:${id})` : match;
  });
}

/** Kata `@kueri` yang sedang diketik tepat sebelum kursor, untuk autocomplete mention. */
export function mentionQuery(
  text: string,
  cursor: number,
): { start: number; query: string } | null {
  const match = /(^|\s)@([\p{L}\p{N}_ .-]{0,40})$/u.exec(text.slice(0, cursor));
  const query = match?.[2];
  if (query === undefined) return null;
  return { start: cursor - query.length - 1, query };
}
