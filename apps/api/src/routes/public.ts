import path from 'node:path';
import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import type { AppEnv, Services } from '../context.ts';
import { clientIp } from '../http/middleware.ts';
import { rateLimit } from '../lib/rate-limit.ts';
import { PortalService } from '../portal/service.ts';
import { validationHook } from './validation.ts';

const tags = ['Public'];

const OverviewQuery = z.object({
  // Sama dengan dashboard analitik. Bukan `.catch()`: generator OpenAPI tidak mengenalnya.
  days: z
    .enum(['7', '30', '90'])
    .default('30')
    .transform(Number)
    .openapi({ param: { name: 'days', in: 'query' }, example: '30' }),
});

const day = z.string().openapi({ example: '2026-12-02' });

const PublicOverviewSchema = z
  .object({
    days: z.number(),
    workspaces: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        documents: z.number(),
        updatedAt: z.string().nullable(),
        builtAt: z.string(),
      }),
    ),
    totals: z.object({ workspaces: z.number(), documents: z.number(), views: z.number() }),
    daily: z.array(z.object({ day, views: z.number() })),
    topDocuments: z.array(
      z.object({
        workspaceId: z.string(),
        workspaceName: z.string(),
        path: z.string(),
        views: z.number(),
      }),
    ),
  })
  .openapi('PublicOverview');

/**
 * Statistik publik untuk landing studio (D-065): workspace yang situsnya sudah dibangun,
 * kunjungan harian, dan dokumen terpopuler. Tanpa login dan tanpa data penulis (D-061).
 */
export function publicRoutes(services: Services) {
  const { env } = services;
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });
  const portal = new PortalService({
    db: services.db,
    storage: services.storage,
    search: services.search,
    sitesDir: path.join(env.DATA_DIR, 'sites'),
  });
  const trustProxy = env.TRUST_PROXY || env.ANALYTICS_TRUST_PROXY;
  app.use(
    '/public/*',
    rateLimit({ windowMs: 60_000, limit: 120, key: (c) => `public:${clientIp(c, trustProxy)}` }),
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/public/overview',
      tags,
      summary: 'Ringkasan dokumentasi terbit dan kunjungannya (publik)',
      request: { query: OverviewQuery },
      responses: {
        200: {
          description: 'Ringkasan publik',
          content: { 'application/json': { schema: PublicOverviewSchema } },
        },
      },
    }),
    async (c) => {
      const { days } = c.req.valid('query');
      return c.json(await portal.overview(days), 200);
    },
  );

  return app;
}
