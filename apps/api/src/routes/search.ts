import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import type { AppEnv, Services } from '../context.ts';
import { isBranchName } from '../git/refs.ts';
import { requireWorkspace } from '../http/middleware.ts';
import { WorkspaceIdParam, errorResponses } from './schemas.ts';
import { validationHook } from './validation.ts';

const SearchQuerySchema = z.object({
  q: z
    .string()
    .max(200)
    .default('')
    .openapi({ param: { name: 'q', in: 'query' } }),
  ref: z
    .string()
    .refine(isBranchName, 'Nama branch tidak valid')
    .default('main')
    .openapi({ param: { name: 'ref', in: 'query' } }),
  folder: z
    .string()
    .max(1024)
    .optional()
    .openapi({ param: { name: 'folder', in: 'query' } }),
  tag: z
    .string()
    .max(200)
    .optional()
    .openapi({ param: { name: 'tag', in: 'query' } }),
  author: z
    .string()
    .max(200)
    .optional()
    .openapi({ param: { name: 'author', in: 'query' } }),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(20)
    .openapi({ param: { name: 'limit', in: 'query' } }),
});

const SearchResultSchema = z
  .object({
    commit: z.string(),
    hits: z.array(
      z.object({
        path: z.string(),
        title: z.string(),
        tags: z.array(z.string()),
        lastAuthor: z.string().nullable(),
        score: z.number(),
        snippet: z
          .object({
            text: z.string(),
            line: z.number(),
            highlights: z.array(z.tuple([z.number(), z.number()])),
          })
          .nullable(),
      }),
    ),
    facets: z.object({
      tags: z.array(z.string()),
      authors: z.array(z.string()),
      folders: z.array(z.string()),
    }),
  })
  .openapi('SearchResult');

const ProblemsSchema = z
  .object({
    commit: z.string(),
    problems: z.array(
      z.object({
        path: z.string(),
        line: z.number(),
        severity: z.enum(['error', 'warning']),
        code: z.enum([
          'mdx_syntax',
          'broken_link',
          'broken_anchor',
          'missing_image',
          'invalid_frontmatter',
          'invalid_category',
          'invalid_site_config',
        ]),
        message: z.string(),
        target: z.string().optional(),
      }),
    ),
  })
  .openapi('Problems');

const ProblemsQuery = z.object({
  ref: SearchQuerySchema.shape.ref,
});

export function searchRoutes(services: Services) {
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/search',
      tags: ['Search'],
      summary: 'Cari dokumen (full-text) dengan filter folder, tag, dan author',
      middleware: [requireWorkspace(services, 'file:read')] as const,
      request: { params: WorkspaceIdParam, query: SearchQuerySchema },
      responses: {
        200: {
          description: 'Hasil, paling relevan dulu',
          content: { 'application/json': { schema: SearchResultSchema } },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const { ref, ...query } = c.req.valid('query');
      return c.json(await services.search.search(workspaceId, ref, query), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/problems',
      tags: ['Search'],
      summary: 'Link checker dan lint seluruh branch (panel Problems), dari versi tersimpan',
      middleware: [requireWorkspace(services, 'file:read')] as const,
      request: { params: WorkspaceIdParam, query: ProblemsQuery },
      responses: {
        200: {
          description: 'Masalah per file dan baris',
          content: { 'application/json': { schema: ProblemsSchema } },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const { ref } = c.req.valid('query');
      return c.json(await services.search.problems(workspaceId, ref), 200);
    },
  );

  return app;
}
