import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { audit } from '../audit.ts';
import type { AppEnv, Services } from '../context.ts';
import { DEFAULT_BRANCH } from '../git/storage.ts';
import { authorOf, clientIp, requireUser, requireWorkspace } from '../http/middleware.ts';
import { BuildStatusSchema } from './builds.ts';
import {
  BranchInfoSchema,
  BranchNameParam,
  CreateBranchBody,
  DeleteBranchQuery,
  DiffSchema,
  PublishBody,
  WorkspaceIdParam,
  conflictResponse,
  errorResponses,
} from './schemas.ts';
import { validationHook } from './validation.ts';

const tags = ['Branches'];

export function branchRoutes(services: Services) {
  const { db, storage, builds, env } = services;
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/branches',
      tags,
      summary: 'Daftar branch beserta posisinya terhadap main',
      middleware: [requireWorkspace(services, 'file:read')] as const,
      request: { params: WorkspaceIdParam },
      responses: {
        200: {
          description: 'Branch',
          content: {
            'application/json': { schema: z.object({ branches: z.array(BranchInfoSchema) }) },
          },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const branches = await storage.branches(c.get('access').workspaceId);
      // main dulu, lalu yang terbaru diubah.
      branches.sort((a, b) =>
        a.name === DEFAULT_BRANCH
          ? -1
          : b.name === DEFAULT_BRANCH
            ? 1
            : b.updatedAt.localeCompare(a.updatedAt),
      );
      return c.json({ branches }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/workspaces/{id}/branches',
      tags,
      summary: 'Buat branch draf dari sebuah ref (default main)',
      middleware: [requireWorkspace(services, 'file:write')] as const,
      request: {
        params: WorkspaceIdParam,
        body: { content: { 'application/json': { schema: CreateBranchBody } } },
      },
      responses: {
        201: {
          description: 'Dibuat',
          content: {
            'application/json': { schema: z.object({ name: z.string(), commit: z.string() }) },
          },
        },
        ...errorResponses,
        ...conflictResponse,
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const { workspaceId } = c.get('access');
      const body = c.req.valid('json');
      const branch = await storage.createBranch(workspaceId, body);
      await audit(db, {
        action: 'branch.create',
        userId: user.id,
        workspaceId,
        target: branch.name,
        metadata: { from: body.from, commit: branch.commit },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json(branch, 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/workspaces/{id}/branches/{name}',
      tags,
      summary: 'Hapus branch (bukan main); wajib `expected` = head yang dilihat klien',
      middleware: [requireWorkspace(services, 'file:write')] as const,
      request: { params: BranchNameParam, query: DeleteBranchQuery },
      responses: {
        200: {
          description: 'Dihapus',
          content: { 'application/json': { schema: z.object({ deleted: z.literal(true) }) } },
        },
        ...errorResponses,
        ...conflictResponse,
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const { workspaceId } = c.get('access');
      const { name } = c.req.valid('param');
      const { expected } = c.req.valid('query');
      await storage.deleteBranch(workspaceId, { name, expected });
      await audit(db, {
        action: 'branch.delete',
        userId: user.id,
        workspaceId,
        target: name,
        metadata: { commit: expected },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json({ deleted: true as const }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/workspaces/{id}/branches/{name}/publish',
      tags,
      summary: 'Publish: merge branch ke main, lalu minta build reader',
      description:
        'Konflik merge → 409 `{ error: "merge_conflict", paths }`. Head branch yang berbeda ' +
        'dari `expected` → 409 `conflict` (tinjau ulang diff).',
      middleware: [requireWorkspace(services, 'file:write')] as const,
      request: {
        params: BranchNameParam,
        body: { content: { 'application/json': { schema: PublishBody } } },
      },
      responses: {
        200: {
          description: 'Dipublish',
          content: {
            'application/json': {
              schema: z.object({
                commit: z.string(),
                files: DiffSchema.shape.files,
                branchDeleted: z.boolean(),
                build: BuildStatusSchema,
              }),
            },
          },
        },
        ...errorResponses,
        ...conflictResponse,
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const { workspaceId } = c.get('access');
      const { name } = c.req.valid('param');
      const body = c.req.valid('json');
      const result = await storage.publish(workspaceId, {
        branch: name,
        expected: body.expected,
        message: body.message ?? `docs: publish ${name}`,
        author: authorOf(user),
        deleteBranch: body.deleteBranch,
      });
      await audit(db, {
        action: 'branch.publish',
        userId: user.id,
        workspaceId,
        target: name,
        metadata: {
          commit: result.commit,
          branchCommit: body.expected,
          files: result.files.length,
          branchDeleted: result.branchDeleted,
        },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      // Reader produksi hanya membangun main (SPEC 3): publish memicu build di antrean.
      const build = builds.request(workspaceId);
      return c.json({ ...result, build }, 200);
    },
  );

  return app;
}
