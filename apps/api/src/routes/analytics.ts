import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { activityStats, contentStats, readerStats } from '../analytics/service.ts';
import type { AppEnv, Services } from '../context.ts';
import { requireWorkspace } from '../http/middleware.ts';
import { WorkspaceIdParam, errorResponses } from './schemas.ts';
import { validationHook } from './validation.ts';

const tags = ['Analytics'];

const DaysQuery = z.object({
  days: z
    .enum(['7', '30', '90'])
    .default('30')
    .transform(Number)
    .openapi({ param: { name: 'days', in: 'query' }, example: '30' }),
});

const day = z.string().openapi({ example: '2026-12-02' });

const ReaderStatsSchema = z
  .object({
    days: z.number(),
    totals: z.object({ views: z.number(), visitors: z.number() }),
    daily: z.array(z.object({ day, views: z.number(), visitors: z.number() })),
    topPages: z.array(
      z.object({ path: z.string(), source: z.string().nullable(), views: z.number() }),
    ),
    referrers: z.array(z.object({ host: z.string(), views: z.number() })),
  })
  .openapi('ReaderStats');

const ActivityStatsSchema = z
  .object({
    days: z.number(),
    daily: z.array(
      z.object({
        day,
        edits: z.number(),
        uploads: z.number(),
        publishes: z.number(),
        builds: z.number(),
      }),
    ),
    byUser: z.array(
      z.object({ userId: z.string(), name: z.string().nullable(), count: z.number() }),
    ),
    recent: z.array(
      z.object({
        action: z.string(),
        target: z.string().nullable(),
        userName: z.string().nullable(),
        createdAt: z.string(),
      }),
    ),
  })
  .openapi('ActivityStats');

const ContentStatsSchema = z
  .object({
    commit: z.string(),
    documents: z.number(),
    byKind: z.object({
      md: z.number(),
      mdx: z.number(),
      images: z.number(),
      other: z.number(),
    }),
    staleDays: z.number(),
    stale: z.array(z.object({ path: z.string(), updatedAt: z.string() })),
    problems: z.object({
      total: z.number(),
      errors: z.number(),
      warnings: z.number(),
      byCode: z.record(z.string(), z.number()),
    }),
  })
  .openapi('ContentStats');

const ok = <T extends z.ZodType>(schema: T, description: string) => ({
  200: { description, content: { 'application/json': { schema } } },
  ...errorResponses,
});

/** Dashboard analitik (D-058): baca saja, untuk semua anggota workspace. */
export function analyticsRoutes(services: Services) {
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/analytics/reader',
      tags,
      summary: 'Kunjungan situs reader per hari, halaman terpopuler, dan referrer',
      description:
        '`visitors` = pengunjung unik per hari UTC; total rentang menjumlahkan hash harian ' +
        '(hash pengunjung berganti setiap hari, D-057).',
      middleware: [requireWorkspace(services, 'workspace:read')] as const,
      request: { params: WorkspaceIdParam, query: DaysQuery },
      responses: ok(ReaderStatsSchema, 'Statistik kunjungan'),
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const { days } = c.req.valid('query');
      return c.json(await readerStats(services.db, workspaceId, days), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/analytics/activity',
      tags,
      summary: 'Aktivitas studio dari audit log (tanpa IP)',
      middleware: [requireWorkspace(services, 'workspace:read')] as const,
      request: { params: WorkspaceIdParam, query: DaysQuery },
      responses: ok(ActivityStatsSchema, 'Statistik aktivitas'),
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const { days } = c.req.valid('query');
      return c.json(await activityStats(services.db, workspaceId, days), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/analytics/content',
      tags,
      summary: 'Kesehatan konten branch main: jumlah dokumen, dokumen lama, dan masalah',
      middleware: [requireWorkspace(services, 'workspace:read')] as const,
      request: { params: WorkspaceIdParam },
      responses: ok(ContentStatsSchema, 'Statistik konten'),
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      return c.json(await contentStats(services, workspaceId), 200);
    },
  );

  return app;
}
