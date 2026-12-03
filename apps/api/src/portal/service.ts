import { and, count, desc, gte, inArray, sql } from 'drizzle-orm';
import { dayRange } from '../analytics/service.ts';
import type { Database } from '../db/client.ts';
import { pageView, workspace } from '../db/schema.ts';
import { DEFAULT_BRANCH, type WorkspaceStorage } from '../git/storage.ts';
import type { PublicDocument, SearchService } from '../search/service.ts';
import { siteBuiltAt } from '../sites/static.ts';

/**
 * Data portal publik di listener situs (D-061). "Publik" = workspace yang situsnya sudah
 * dibangun: isinya memang sudah bisa dibaca siapa saja di `/sites/<id>/`. Tidak pernah
 * mengembalikan nama/email penulis, IP, atau workspace yang belum terbit.
 */

export interface PortalDeps {
  db: Database;
  storage: WorkspaceStorage;
  search: SearchService;
  sitesDir: string;
  now?: () => number;
}

export interface PublishedWorkspace {
  id: string;
  name: string;
  documents: number;
  /** Waktu commit terakhir di main (tanpa penulis). */
  updatedAt: string | null;
  builtAt: string;
}

export interface PortalDocument extends PublicDocument {
  updatedAt: string | null;
}

export interface TopDocument {
  workspaceId: string;
  workspaceName: string;
  path: string;
  source: string | null;
  views: number;
}

const day = sql<string>`to_char(${pageView.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
const MAX_SEARCH_HITS = 30;

export class PortalService {
  constructor(private readonly deps: PortalDeps) {}

  #now() {
    return this.deps.now?.() ?? Date.now();
  }

  /** Workspace terbit, terbaru dibangun dulu. */
  async publishedWorkspaces(): Promise<PublishedWorkspace[]> {
    const rows = await this.deps.db
      .select({ id: workspace.id, name: workspace.name })
      .from(workspace);
    const result: PublishedWorkspace[] = [];
    for (const row of rows) {
      const builtAt = await siteBuiltAt(this.deps.sitesDir, row.id);
      if (!builtAt || !this.deps.storage.exists(row.id)) continue;
      const [{ documents }, history] = await Promise.all([
        this.deps.search.documents(row.id, DEFAULT_BRANCH),
        this.deps.storage.history(row.id, { ref: DEFAULT_BRANCH, limit: 1 }),
      ]);
      result.push({
        id: row.id,
        name: row.name,
        documents: documents.filter((d) => d.readerPath !== null).length,
        updatedAt: history.entries[0]?.date ?? null,
        builtAt,
      });
    }
    return result.sort((a, b) => b.builtAt.localeCompare(a.builtAt));
  }

  /** Ringkasan lintas workspace terbit: kunjungan per hari dan dokumen terpopuler. */
  async overview(days: number) {
    const published = await this.publishedWorkspaces();
    const ids = published.map((w) => w.id);
    const range = dayRange(days, this.#now());
    const views = ids.length === 0 ? { daily: [], top: [] } : await this.#views(ids, range.since);
    const perDay = new Map(views.daily.map((d) => [d.day, d.views]));
    const names = new Map(published.map((w) => [w.id, w.name]));
    return {
      days,
      workspaces: published,
      totals: {
        workspaces: published.length,
        documents: published.reduce((sum, w) => sum + w.documents, 0),
        views: views.daily.reduce((sum, d) => sum + d.views, 0),
      },
      daily: range.days.map((d) => ({ day: d, views: perDay.get(d) ?? 0 })),
      topDocuments: views.top.map((t): TopDocument => ({
        ...t,
        workspaceName: names.get(t.workspaceId) ?? '',
      })),
    };
  }

  /** Detail satu workspace terbit; null bila tidak ada atau belum terbit. */
  async workspaceDetail(id: string, days: number) {
    const published = (await this.publishedWorkspaces()).find((w) => w.id === id);
    if (!published) return null;
    const range = dayRange(days, this.#now());
    const [{ documents }, updated, views] = await Promise.all([
      this.deps.search.documents(id, DEFAULT_BRANCH),
      this.deps.storage.fileUpdatedAt(id, DEFAULT_BRANCH),
      this.#views([id], range.since),
    ]);
    const perDay = new Map(views.daily.map((d) => [d.day, d.views]));
    return {
      workspace: published,
      days,
      documents: documents
        .filter((d) => d.readerPath !== null)
        .map((d): PortalDocument => ({ ...d, updatedAt: updated.get(d.path) ?? null })),
      totals: { views: views.daily.reduce((sum, d) => sum + d.views, 0) },
      daily: range.days.map((d) => ({ day: d, views: perDay.get(d) ?? 0 })),
      topDocuments: views.top.map((t): TopDocument => ({ ...t, workspaceName: published.name })),
    };
  }

  /** Pencarian lintas workspace terbit, skor tertinggi dulu. */
  async search(q: string) {
    const query = q.trim();
    if (!query) return [];
    const published = await this.publishedWorkspaces();
    const perWorkspace = await Promise.all(
      published.map(async (w) =>
        (await this.deps.search.publicSearch(w.id, DEFAULT_BRANCH, query, 10))
          .filter((hit) => hit.readerPath !== null)
          .map((hit) => ({ ...hit, workspaceId: w.id, workspaceName: w.name })),
      ),
    );
    return perWorkspace
      .flat()
      .sort((a, b) => b.score - a.score)
      .slice(0, MAX_SEARCH_HITS);
  }

  async #views(ids: string[], since: Date) {
    const where = and(inArray(pageView.workspaceId, ids), gte(pageView.createdAt, since));
    const [daily, top] = await Promise.all([
      this.deps.db.select({ day, views: count() }).from(pageView).where(where).groupBy(day),
      this.deps.db
        .select({
          workspaceId: pageView.workspaceId,
          path: pageView.path,
          source: sql<string | null>`max(${pageView.source})`,
          views: count(),
        })
        .from(pageView)
        .where(where)
        .groupBy(pageView.workspaceId, pageView.path)
        .orderBy(desc(count()), pageView.path)
        .limit(10),
    ]);
    return { daily, top };
  }
}
