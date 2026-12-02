import { and, count, countDistinct, desc, eq, gte, isNotNull, lt, sql } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { auditLog, pageView, user } from '../db/schema.ts';
import type { WorkspaceStorage } from '../git/storage.ts';
import type { SearchService } from '../search/service.ts';

/**
 * Agregasi dashboard analitik (D-058). Semua rentang dihitung per hari UTC; hari tanpa data
 * diisi nol agar grafik klien tidak perlu menebak.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_DAYS = 90;
const day = (column: typeof pageView.createdAt | typeof auditLog.createdAt) =>
  sql<string>`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD')`;

/** Awal rentang (00:00 UTC, `days` hari termasuk hari ini) dan daftar harinya. */
export function dayRange(days: number, now = Date.now()): { since: Date; days: string[] } {
  const today = Date.UTC(
    new Date(now).getUTCFullYear(),
    new Date(now).getUTCMonth(),
    new Date(now).getUTCDate(),
  );
  const since = new Date(today - (days - 1) * DAY_MS);
  const list = Array.from({ length: days }, (_, i) =>
    new Date(since.getTime() + i * DAY_MS).toISOString().slice(0, 10),
  );
  return { since, days: list };
}

function fill<T extends object>(days: string[], rows: Map<string, T>, empty: T) {
  return days.map((d) => ({ day: d, ...(rows.get(d) ?? empty) }));
}

export async function readerStats(db: Database, workspaceId: string, days: number, now?: number) {
  const range = dayRange(days, now);
  const where = and(eq(pageView.workspaceId, workspaceId), gte(pageView.createdAt, range.since));

  const [daily, [totals], topPages, referrers] = await Promise.all([
    db
      .select({
        day: day(pageView.createdAt),
        views: count(),
        visitors: countDistinct(pageView.visitor),
      })
      .from(pageView)
      .where(where)
      .groupBy(day(pageView.createdAt)),
    db
      .select({ views: count(), visitors: countDistinct(pageView.visitor) })
      .from(pageView)
      .where(where),
    db
      .select({
        path: pageView.path,
        source: sql<string | null>`max(${pageView.source})`,
        views: count(),
      })
      .from(pageView)
      .where(where)
      .groupBy(pageView.path)
      .orderBy(desc(count()), pageView.path)
      .limit(10),
    db
      .select({ host: sql<string>`${pageView.referrerHost}`, views: count() })
      .from(pageView)
      .where(and(where, isNotNull(pageView.referrerHost)))
      .groupBy(pageView.referrerHost)
      .orderBy(desc(count()))
      .limit(10),
  ]);

  return {
    days,
    totals: { views: totals?.views ?? 0, visitors: totals?.visitors ?? 0 },
    daily: fill(
      range.days,
      new Map(daily.map((r) => [r.day, { views: r.views, visitors: r.visitors }])),
      { views: 0, visitors: 0 },
    ),
    topPages,
    referrers,
  };
}

const EDIT_ACTIONS = ['file.write', 'file.delete', 'file.move', 'file.copy', 'file.restore'];
const UPLOAD_ACTIONS = ['file.upload', 'asset.upload'];

/** Kategori grafik aktivitas untuk sebuah aksi audit. */
export function activityKind(action: string): 'edits' | 'uploads' | 'publishes' | 'builds' | null {
  if (EDIT_ACTIONS.includes(action)) return 'edits';
  if (UPLOAD_ACTIONS.includes(action)) return 'uploads';
  if (action === 'branch.publish') return 'publishes';
  if (action === 'build.request') return 'builds';
  return null;
}

export async function activityStats(db: Database, workspaceId: string, days: number, now?: number) {
  const range = dayRange(days, now);
  const where = and(eq(auditLog.workspaceId, workspaceId), gte(auditLog.createdAt, range.since));

  const [perAction, byUser, recent] = await Promise.all([
    db
      .select({ day: day(auditLog.createdAt), action: auditLog.action, count: count() })
      .from(auditLog)
      .where(where)
      .groupBy(day(auditLog.createdAt), auditLog.action),
    db
      .select({ userId: auditLog.userId, name: user.name, count: count() })
      .from(auditLog)
      .leftJoin(user, eq(user.id, auditLog.userId))
      .where(and(where, isNotNull(auditLog.userId)))
      .groupBy(auditLog.userId, user.name)
      .orderBy(desc(count()))
      .limit(10),
    // Tanpa IP dan metadata: hanya yang perlu ditampilkan ke semua anggota.
    db
      .select({
        action: auditLog.action,
        target: auditLog.target,
        userName: user.name,
        createdAt: auditLog.createdAt,
      })
      .from(auditLog)
      .leftJoin(user, eq(user.id, auditLog.userId))
      .where(where)
      .orderBy(desc(auditLog.createdAt))
      .limit(20),
  ]);

  const empty = { edits: 0, uploads: 0, publishes: 0, builds: 0 };
  const perDay = new Map<string, typeof empty>();
  for (const row of perAction) {
    const kind = activityKind(row.action);
    if (!kind) continue;
    const bucket = perDay.get(row.day) ?? { ...empty };
    bucket[kind] += row.count;
    perDay.set(row.day, bucket);
  }

  return {
    days,
    daily: fill(range.days, perDay, empty),
    byUser: byUser.map((r) => ({ userId: r.userId ?? '', name: r.name ?? null, count: r.count })),
    recent: recent.map((r) => ({
      action: r.action,
      target: r.target,
      userName: r.userName ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

const DOCUMENT = /\.mdx?$/i;
const IMAGE = /\.(png|jpe?g|gif|webp|avif|svg|ico)$/i;

export async function contentStats(
  services: { storage: WorkspaceStorage; search: SearchService },
  workspaceId: string,
  now = Date.now(),
) {
  const [tree, updated, problems] = await Promise.all([
    services.storage.tree(workspaceId, 'main'),
    services.storage.fileUpdatedAt(workspaceId, 'main'),
    services.search.problems(workspaceId, 'main'),
  ]);
  const files = tree.entries.filter((e) => e.type === 'file');
  const docs = files.filter((f) => f.path.startsWith('docs/') && DOCUMENT.test(f.path));
  const cutoff = now - STALE_DAYS * DAY_MS;
  const stale = docs
    .map((d) => ({ path: d.path, updatedAt: updated.get(d.path) ?? null }))
    .filter((d): d is { path: string; updatedAt: string } => d.updatedAt !== null)
    .filter((d) => Date.parse(d.updatedAt) < cutoff)
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
    .slice(0, 20);

  const byCode: Record<string, number> = {};
  let errors = 0;
  for (const p of problems.problems) {
    byCode[p.code] = (byCode[p.code] ?? 0) + 1;
    if (p.severity === 'error') errors++;
  }

  return {
    commit: tree.commit,
    documents: docs.length,
    byKind: {
      md: docs.filter((d) => /\.md$/i.test(d.path)).length,
      mdx: docs.filter((d) => /\.mdx$/i.test(d.path)).length,
      images: files.filter((f) => IMAGE.test(f.path)).length,
      other: files.length - docs.length - files.filter((f) => IMAGE.test(f.path)).length,
    },
    staleDays: STALE_DAYS,
    stale,
    problems: {
      total: problems.problems.length,
      errors,
      warnings: problems.problems.length - errors,
      byCode,
    },
  };
}

/** Hapus kunjungan lebih tua dari `retentionDays` (D-057); mengembalikan jumlah baris terhapus. */
export async function prunePageViews(db: Database, retentionDays: number, now = Date.now()) {
  const deleted = await db
    .delete(pageView)
    .where(lt(pageView.createdAt, new Date(now - retentionDays * DAY_MS)))
    .returning({ id: pageView.id });
  return deleted.length;
}
