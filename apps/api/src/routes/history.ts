import { OpenAPIHono, createRoute } from '@hono/zod-openapi';
import { audit } from '../audit.ts';
import type { AppEnv, Services } from '../context.ts';
import { authorOf, clientIp, requireUser, requireWorkspace } from '../http/middleware.ts';
import {
  BlameQuery,
  BlameSchema,
  DiffQuery,
  DiffSchema,
  HistoryQuery,
  HistorySchema,
  RestoreBody,
  WorkspaceIdParam,
  WriteResultSchema,
  conflictResponse,
  errorResponses,
} from './schemas.ts';
import { validationHook } from './validation.ts';

const tags = ['History'];

export function historyRoutes(services: Services) {
  const { db, storage, env } = services;
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/history',
      tags,
      summary: 'Riwayat commit sebuah ref; dengan `path`: hanya commit yang mengubah file itu',
      description: 'Untuk file, rename diikuti dan `path` tiap entri = path file pada commit itu.',
      middleware: [requireWorkspace(services, 'file:read')] as const,
      request: { params: WorkspaceIdParam, query: HistoryQuery },
      responses: {
        200: { description: 'Riwayat', content: { 'application/json': { schema: HistorySchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const { ref, path, limit, skip } = c.req.valid('query');
      const { commit, entries } = await storage.history(workspaceId, {
        ref,
        ...(path !== undefined && { path }),
        limit,
        skip,
      });
      return c.json({ ref, commit, entries }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/diff',
      tags,
      summary: 'Daftar file yang berbeda antara dua ref (isi `from` dibanding `to`)',
      middleware: [requireWorkspace(services, 'file:read')] as const,
      request: { params: WorkspaceIdParam, query: DiffQuery },
      responses: {
        200: { description: 'Diff', content: { 'application/json': { schema: DiffSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const { from, to, path } = c.req.valid('query');
      return c.json(
        await storage.diff(workspaceId, { from, to, ...(path !== undefined && { path }) }),
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/blame',
      tags,
      summary: 'Atribusi per baris (commit dan author terakhir yang mengubah tiap baris)',
      middleware: [requireWorkspace(services, 'file:read')] as const,
      request: { params: WorkspaceIdParam, query: BlameQuery },
      responses: {
        200: { description: 'Blame', content: { 'application/json': { schema: BlameSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const { ref, path } = c.req.valid('query');
      const blame = await storage.blame(workspaceId, ref, path);
      return c.json(
        {
          ref,
          commit: blame.commit,
          path: blame.path,
          ranges: blame.ranges,
          commits: [...blame.commits.values()],
        },
        200,
      );
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/workspaces/{id}/files:restore',
      tags,
      summary: 'Pulihkan file ke versinya pada sebuah commit (sebagai commit baru)',
      middleware: [requireWorkspace(services, 'file:write')] as const,
      request: {
        params: WorkspaceIdParam,
        body: { content: { 'application/json': { schema: RestoreBody } } },
      },
      responses: {
        200: {
          description: 'Dipulihkan',
          content: { 'application/json': { schema: WriteResultSchema } },
        },
        ...errorResponses,
        ...conflictResponse,
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const { workspaceId } = c.get('access');
      const body = c.req.valid('json');
      const result = await storage.restoreFile(workspaceId, {
        branch: body.branch,
        path: body.path,
        from: body.from,
        ...(body.sourcePath !== undefined && { sourcePath: body.sourcePath }),
        baseSha: body.baseSha,
        message: body.message ?? `docs: pulihkan ${body.path} ke ${body.from.slice(0, 7)}`,
        author: authorOf(user),
      });
      if (result.changed) {
        await audit(db, {
          action: 'file.restore',
          userId: user.id,
          workspaceId,
          target: result.path,
          metadata: { branch: body.branch, from: body.from, commit: result.commit },
          ip: clientIp(c, env.TRUST_PROXY),
        });
      }
      const { commit, changed, sha } = result;
      return c.json({ commit, changed, path: result.path, sha }, 200);
    },
  );

  return app;
}
