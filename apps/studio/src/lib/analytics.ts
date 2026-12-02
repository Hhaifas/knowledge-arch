import type { ActivityStats } from './api';
import { readerPathFor, readerSiteUrl } from './reader-url';

/** Kategori aktivitas studio, urutan tetap (warna mengikuti kategori, bukan peringkat). */
export const ACTIVITY_KINDS = ['edits', 'uploads', 'publishes', 'builds'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** Batas atas sumbu y yang "rapi" (1, 2, 5 × 10^n), minimal 1. */
export function niceMax(value: number): number {
  if (value <= 1) return 1;
  const exp = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 5, 10]) if (value <= step * exp) return step * exp;
  return 10 * exp;
}

export function activityTotal(day: Pick<ActivityStats['daily'][number], ActivityKind>): number {
  return ACTIVITY_KINDS.reduce((sum, kind) => sum + day[kind], 0);
}

/**
 * URL panel Reader untuk path yang tercatat di kunjungan. Path kunjungan adalah `pathname`
 * lengkap di origin situs (sudah termasuk baseUrl), jadi digabung dengan origin saja.
 */
export function readerUrlForVisit(origin: string | null, path: string): string | null {
  if (!origin || !path.startsWith('/') || path.startsWith('//')) return null;
  return `${origin}${path}`;
}

/** URL panel Reader untuk file dokumen (perkiraan: tanpa membaca `slug` frontmatter). */
export function readerUrlForSource(
  template: string,
  workspaceId: string,
  source: string,
): string | null {
  const page = readerPathFor(source, '');
  return page ? readerSiteUrl(template, workspaceId, page) : null;
}

/** Tautan editor studio untuk sebuah file. */
export function editorHref(workspaceId: string, source: string): string {
  return `/w/${workspaceId}?${new URLSearchParams({ path: source }).toString()}`;
}

/** Path SVG untuk batang dengan dua sudut atas membulat (ujung data), alas tetap rata. */
export function roundedTopBar(x: number, y: number, w: number, h: number, r: number): string {
  const radius = Math.max(0, Math.min(r, w / 2, h));
  return [
    `M${x},${y + h}`,
    `V${y + radius}`,
    `Q${x},${y} ${x + radius},${y}`,
    `H${x + w - radius}`,
    `Q${x + w},${y} ${x + w},${y + radius}`,
    `V${y + h}`,
    'Z',
  ].join(' ');
}
