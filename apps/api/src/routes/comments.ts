import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { audit } from '../audit.ts';
import { can } from '../auth/rbac.ts';
import type { AppEnv, Services } from '../context.ts';
import { comment, user as userTable, workspace, workspaceMember } from '../db/schema.ts';
import { isBranchName } from '../git/refs.ts';
import { httpError } from '../http/errors.ts';
import { clientIp, requireUser, requireWorkspace } from '../http/middleware.ts';
import { normalizeWorkspacePath } from '../lib/path-safety.ts';
import { WorkspaceIdParam, errorResponses } from './schemas.ts';
import { validationHook } from './validation.ts';

const tags = ['Comments'];
const MAX_BODY = 5000;

/** Token mention di isi komentar: `@[Nama](user:ID)`; studio menampilkannya sebagai `@Nama`. */
const MENTION = /@\[([^\]\n]{1,100})\]\(user:([A-Za-z0-9_-]{1,200})\)/g;

export function mentionIds(body: string): string[] {
  return [...new Set([...body.matchAll(MENTION)].flatMap((m) => (m[2] ? [m[2]] : [])))];
}

const AnchorSchema = z
  .object({
    quote: z.string().min(1).max(1000),
    prefix: z.string().max(200),
    suffix: z.string().max(200),
    line: z.number().int().min(1),
  })
  .openapi('CommentAnchor');

export const CommentSchema = z
  .object({
    id: z.uuid(),
    path: z.string(),
    branch: z.string(),
    parentId: z.uuid().nullable(),
    author: z.object({ id: z.string(), name: z.string() }).nullable(),
    body: z.string(),
    anchor: AnchorSchema.nullable(),
    mentions: z.array(z.string()),
    resolvedAt: z.string().nullable(),
    resolvedBy: z.string().nullable(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi('Comment');

const pathField = z.string().min(1).max(1024);
const ListQuery = z.object({
  path: pathField.openapi({ param: { name: 'path', in: 'query' } }),
});
const CreateBody = z
  .object({
    path: pathField,
    branch: z.string().refine(isBranchName, 'Nama branch tidak valid').default('main'),
    body: z.string().trim().min(1).max(MAX_BODY),
    anchor: AnchorSchema.optional(),
    parentId: z.uuid().optional(),
  })
  .openapi('CreateComment');
const UpdateBody = z
  .object({
    body: z.string().trim().min(1).max(MAX_BODY).optional(),
    resolved: z.boolean().optional(),
  })
  .refine((b) => b.body !== undefined || b.resolved !== undefined, 'Tidak ada perubahan')
  .openapi('UpdateComment');
const CommentParam = WorkspaceIdParam.extend({
  commentId: z.uuid().openapi({ param: { name: 'commentId', in: 'path' } }),
});

const MentionSchema = z
  .object({
    workspaceId: z.uuid(),
    workspaceName: z.string(),
    comment: CommentSchema,
  })
  .openapi('Mention');

type Row = typeof comment.$inferSelect & { authorName: string | null };

function serialize(row: Row): z.infer<typeof CommentSchema> {
  return {
    id: row.id,
    path: row.path,
    branch: row.branch,
    parentId: row.parentId,
    author: row.authorId ? { id: row.authorId, name: row.authorName ?? '' } : null,
    body: row.body,
    anchor: row.anchor ?? null,
    mentions: row.mentions,
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolvedBy: row.resolvedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/**
 * Komentar inline dan mention (SPEC 5.4 no. 10). Komentar disimpan di DB dan dijangkarkan ke
 * kutipan teks, sehingga tidak pernah mengubah isi file. Viewer boleh berkomentar.
 */
export function commentRoutes(services: Services) {
  const { db, env } = services;
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

  const select = () =>
    db
      .select({ comment, authorName: userTable.name })
      .from(comment)
      .leftJoin(userTable, eq(userTable.id, comment.authorId));
  const flatten = (rows: { comment: typeof comment.$inferSelect; authorName: string | null }[]) =>
    rows.map((r) => serialize({ ...r.comment, authorName: r.authorName }));

  async function load(workspaceId: string, id: string) {
    const [row] = await select()
      .where(and(eq(comment.workspaceId, workspaceId), eq(comment.id, id)))
      .limit(1);
    if (!row) throw httpError(404, 'comment_not_found');
    return { ...row.comment, authorName: row.authorName };
  }

  /** Hanya mention ke member workspace yang disimpan. */
  async function validMentions(workspaceId: string, body: string): Promise<string[]> {
    const ids = mentionIds(body);
    if (ids.length === 0) return [];
    const rows = await db
      .select({ userId: workspaceMember.userId })
      .from(workspaceMember)
      .where(
        and(eq(workspaceMember.workspaceId, workspaceId), inArray(workspaceMember.userId, ids)),
      );
    const members = new Set(rows.map((r) => r.userId));
    return ids.filter((id) => members.has(id));
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/comments',
      tags,
      summary: 'Komentar sebuah file (thread + balasan, lintas branch)',
      middleware: [requireWorkspace(services, 'file:read')] as const,
      request: { params: WorkspaceIdParam, query: ListQuery },
      responses: {
        200: {
          description: 'Komentar, terlama dulu',
          content: {
            'application/json': { schema: z.object({ comments: z.array(CommentSchema) }) },
          },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const { workspaceId } = c.get('access');
      const path = normalizeWorkspacePath(c.req.valid('query').path);
      const rows = await select()
        .where(and(eq(comment.workspaceId, workspaceId), eq(comment.path, path)))
        .orderBy(asc(comment.createdAt));
      return c.json({ comments: flatten(rows) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/workspaces/{id}/comments',
      tags,
      summary: 'Buat komentar (thread baru dengan jangkar, atau balasan)',
      middleware: [requireWorkspace(services, 'comment:write')] as const,
      request: {
        params: WorkspaceIdParam,
        body: { content: { 'application/json': { schema: CreateBody } } },
      },
      responses: {
        201: { description: 'Dibuat', content: { 'application/json': { schema: CommentSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const { workspaceId } = c.get('access');
      const body = c.req.valid('json');
      const path = normalizeWorkspacePath(body.path);
      if (body.parentId) {
        const parent = await load(workspaceId, body.parentId);
        if (parent.parentId !== null || parent.path !== path) {
          throw httpError(400, 'invalid_parent');
        }
        if (body.anchor) throw httpError(400, 'reply_has_anchor');
      }
      const [row] = await db
        .insert(comment)
        .values({
          workspaceId,
          branch: body.branch,
          path,
          parentId: body.parentId ?? null,
          authorId: user.id,
          body: body.body,
          anchor: body.anchor ?? null,
          mentions: await validMentions(workspaceId, body.body),
        })
        .returning();
      if (!row) throw new Error('Insert komentar tidak mengembalikan baris');
      return c.json(serialize({ ...row, authorName: user.name }), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/workspaces/{id}/comments/{commentId}',
      tags,
      summary: 'Ubah isi komentar sendiri, atau tandai thread selesai/buka lagi',
      middleware: [requireWorkspace(services, 'comment:write')] as const,
      request: {
        params: CommentParam,
        body: { content: { 'application/json': { schema: UpdateBody } } },
      },
      responses: {
        200: { description: 'Diubah', content: { 'application/json': { schema: CommentSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const { workspaceId, role } = c.get('access');
      const { commentId } = c.req.valid('param');
      const input = c.req.valid('json');
      const current = await load(workspaceId, commentId);
      const patch: Partial<typeof comment.$inferInsert> = { updatedAt: new Date() };
      if (input.body !== undefined) {
        if (current.authorId !== user.id)
          throw httpError(403, 'forbidden', { reason: 'not_author' });
        patch.body = input.body;
        patch.mentions = await validMentions(workspaceId, input.body);
      }
      if (input.resolved !== undefined) {
        if (current.parentId !== null) throw httpError(400, 'not_a_thread');
        if (current.authorId !== user.id && !can(role, 'comment:moderate')) {
          throw httpError(403, 'forbidden', { required: 'comment:moderate', role });
        }
        patch.resolvedAt = input.resolved ? new Date() : null;
        patch.resolvedBy = input.resolved ? user.id : null;
      }
      await db.update(comment).set(patch).where(eq(comment.id, commentId));
      return c.json(serialize(await load(workspaceId, commentId)), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/workspaces/{id}/comments/{commentId}',
      tags,
      summary: 'Hapus komentar (penulisnya, atau Admin); menghapus thread menghapus balasannya',
      middleware: [requireWorkspace(services, 'comment:write')] as const,
      request: { params: CommentParam },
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
      const { workspaceId, role } = c.get('access');
      const { commentId } = c.req.valid('param');
      const current = await load(workspaceId, commentId);
      if (current.authorId !== user.id && !can(role, 'member:manage')) {
        throw httpError(403, 'forbidden', { required: 'member:manage', role });
      }
      await db.delete(comment).where(eq(comment.id, commentId));
      await audit(db, {
        action: 'comment.delete',
        userId: user.id,
        workspaceId,
        target: current.path,
        metadata: { commentId, authorId: current.authorId },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json({ deleted: true as const }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'get',
      path: '/me/mentions',
      tags,
      summary: 'Komentar yang me-mention user ini di thread yang belum selesai',
      responses: {
        200: {
          description: 'Mention terbaru dulu (maks. 30)',
          content: {
            'application/json': { schema: z.object({ mentions: z.array(MentionSchema) }) },
          },
        },
        401: errorResponses[401],
      },
    }),
    async (c) => {
      const user = requireUser(c);
      const root = db
        .select({ id: comment.id, resolvedAt: comment.resolvedAt })
        .from(comment)
        .as('root');
      const rows = await db
        .select({
          comment,
          authorName: userTable.name,
          workspaceName: workspace.name,
        })
        .from(comment)
        .innerJoin(
          workspaceMember,
          and(
            eq(workspaceMember.workspaceId, comment.workspaceId),
            eq(workspaceMember.userId, user.id),
          ),
        )
        .innerJoin(workspace, eq(workspace.id, comment.workspaceId))
        .leftJoin(userTable, eq(userTable.id, comment.authorId))
        .leftJoin(root, sql`${root.id} = coalesce(${comment.parentId}, ${comment.id})`)
        .where(
          and(
            sql`${comment.mentions} @> ${JSON.stringify([user.id])}::jsonb`,
            isNull(root.resolvedAt),
          ),
        )
        .orderBy(desc(comment.createdAt))
        .limit(30);
      return c.json(
        {
          mentions: rows.map((r) => ({
            workspaceId: r.comment.workspaceId,
            workspaceName: r.workspaceName,
            comment: serialize({ ...r.comment, authorName: r.authorName }),
          })),
        },
        200,
      );
    },
  );

  return app;
}
