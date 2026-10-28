import { randomUUID } from 'node:crypto';
import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { and, eq } from 'drizzle-orm';
import { audit } from '../audit.ts';
import type { AppEnv, Services } from '../context.ts';
import { workspace, workspaceMember } from '../db/schema.ts';
import { httpError } from '../http/errors.ts';
import { authorOf, clientIp, requireUser, requireWorkspace } from '../http/middleware.ts';
import { validationHook } from './validation.ts';
import {
  CreateWorkspaceBody,
  RefQuery,
  TreeSchema,
  UpdateWorkspaceBody,
  WorkspaceIdParam,
  WorkspaceSchema,
  conflictResponse,
  errorResponses,
} from './schemas.ts';

const tags = ['Workspaces'];

function initialFiles(name: string): Record<string, string> {
  return {
    'docs/intro.md': `---\ntitle: ${JSON.stringify(name)}\nslug: /\nsidebar_position: 1\n---\n\n# ${name}\n\nMulai menulis dokumentasi di sini.\n`,
  };
}

function slugify(name: string): string {
  const base = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  return base || 'workspace';
}

function serialize(
  row: typeof workspace.$inferSelect,
  role: z.infer<typeof WorkspaceSchema>['role'],
) {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    role,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function workspaceRoutes(services: Services) {
  const { db, storage, env } = services;
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces',
      tags,
      summary: 'Daftar workspace milik user',
      responses: {
        200: {
          description: 'Workspace tempat user menjadi member',
          content: {
            'application/json': { schema: z.object({ workspaces: z.array(WorkspaceSchema) }) },
          },
        },
        401: errorResponses[401],
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const rows = await db
        .select({ workspace, role: workspaceMember.role })
        .from(workspaceMember)
        .innerJoin(workspace, eq(workspace.id, workspaceMember.workspaceId))
        .where(eq(workspaceMember.userId, user.id))
        .orderBy(workspace.name);
      return c.json({ workspaces: rows.map((r) => serialize(r.workspace, r.role)) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/workspaces',
      tags,
      summary: 'Buat workspace (repo Git baru); pembuat menjadi owner',
      request: { body: { content: { 'application/json': { schema: CreateWorkspaceBody } } } },
      responses: {
        201: {
          description: 'Dibuat',
          content: { 'application/json': { schema: WorkspaceSchema } },
        },
        400: errorResponses[400],
        401: errorResponses[401],
        ...conflictResponse,
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const body = c.req.valid('json');
      const id = randomUUID();
      const slug = body.slug ?? `${slugify(body.name)}-${id.slice(0, 6)}`;

      const [existing] = await db
        .select({ id: workspace.id })
        .from(workspace)
        .where(eq(workspace.slug, slug))
        .limit(1);
      if (existing) throw httpError(409, 'slug_taken', { slug });

      // Repo dibuat di dalam transaksi: bila gagal, baris DB ikut dibatalkan.
      const row = await db.transaction(async (tx) => {
        const [created] = await tx
          .insert(workspace)
          .values({ id, name: body.name, slug, createdBy: user.id })
          .returning();
        await tx
          .insert(workspaceMember)
          .values({ workspaceId: id, userId: user.id, role: 'owner' });
        await storage.create(id, { author: authorOf(user), files: initialFiles(body.name) });
        return created;
      });
      if (!row) throw new Error('Insert workspace tidak mengembalikan baris');

      await audit(db, {
        action: 'workspace.create',
        userId: user.id,
        workspaceId: id,
        target: slug,
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json(serialize(row, 'owner'), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}',
      tags,
      summary: 'Detail workspace',
      middleware: [requireWorkspace(services, 'workspace:read')] as const,
      request: { params: WorkspaceIdParam },
      responses: {
        200: {
          description: 'Workspace',
          content: { 'application/json': { schema: WorkspaceSchema } },
        },
        401: errorResponses[401],
        404: errorResponses[404],
      },
    }),
    async (c) => {
      const { workspaceId, role } = c.get('access');
      const [row] = await db.select().from(workspace).where(eq(workspace.id, workspaceId)).limit(1);
      if (!row) throw httpError(404, 'workspace_not_found');
      return c.json(serialize(row, role), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/workspaces/{id}',
      tags,
      summary: 'Ubah nama workspace (admin/owner)',
      middleware: [requireWorkspace(services, 'workspace:update')] as const,
      request: {
        params: WorkspaceIdParam,
        body: { content: { 'application/json': { schema: UpdateWorkspaceBody } } },
      },
      responses: {
        200: {
          description: 'Diperbarui',
          content: { 'application/json': { schema: WorkspaceSchema } },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const { workspaceId, role } = c.get('access');
      const body = c.req.valid('json');
      const [row] = await db
        .update(workspace)
        .set({ name: body.name, updatedAt: new Date() })
        .where(eq(workspace.id, workspaceId))
        .returning();
      if (!row) throw httpError(404, 'workspace_not_found');
      await audit(db, {
        action: 'workspace.update',
        userId: user.id,
        workspaceId,
        metadata: { name: body.name },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json(serialize(row, role), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/workspaces/{id}',
      tags,
      summary: 'Hapus workspace (owner). Repo dipindah ke data/trash, tidak dihapus permanen',
      middleware: [requireWorkspace(services, 'workspace:delete')] as const,
      request: { params: WorkspaceIdParam },
      responses: {
        200: {
          description: 'Dihapus',
          content: { 'application/json': { schema: z.object({ deleted: z.literal(true) }) } },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const { workspaceId } = c.get('access');
      await storage.archive(workspaceId);
      await db.delete(workspace).where(and(eq(workspace.id, workspaceId)));
      await audit(db, {
        action: 'workspace.delete',
        userId: user.id,
        workspaceId,
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json({ deleted: true as const }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/tree',
      tags: ['Files'],
      summary: 'Tree file dan folder pada sebuah ref',
      middleware: [requireWorkspace(services, 'file:read')] as const,
      request: { params: WorkspaceIdParam, query: RefQuery },
      responses: {
        200: { description: 'Tree', content: { 'application/json': { schema: TreeSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const { ref } = c.req.valid('query');
      const { commit, entries } = await storage.tree(workspaceId, ref);
      return c.json(
        {
          ref,
          commit,
          entries: entries.map(({ path, type, sha, size }) => ({ path, type, sha, size })),
        },
        200,
      );
    },
  );

  return app;
}
