import { OpenAPIHono, createRoute, z } from '@hono/zod-openapi';
import { and, eq, sql } from 'drizzle-orm';
import { audit } from '../audit.ts';
import type { Role } from '../auth/rbac.ts';
import type { AppEnv, Services } from '../context.ts';
import { user as userTable, workspaceMember } from '../db/schema.ts';
import { httpError } from '../http/errors.ts';
import { clientIp, requireSession, requireWorkspace } from '../http/middleware.ts';
import { RoleSchema, WorkspaceIdParam, conflictResponse, errorResponses } from './schemas.ts';
import { validationHook } from './validation.ts';

const tags = ['Members'];

export const MemberSchema = z
  .object({
    userId: z.string(),
    name: z.string(),
    email: z.string(),
    role: RoleSchema,
    createdAt: z.string(),
  })
  .openapi('Member');

const MemberParam = WorkspaceIdParam.extend({
  userId: z
    .string()
    .min(1)
    .max(200)
    .openapi({ param: { name: 'userId', in: 'path' } }),
});

const AddMemberBody = z
  .object({ email: z.email().max(320), role: RoleSchema })
  .openapi('AddMember');
const UpdateMemberBody = z.object({ role: RoleSchema }).openapi('UpdateMember');

/**
 * Member workspace (SPEC 5.4 no. 14). Aturan peran: hanya Owner yang boleh memberi atau
 * mencabut peran Owner, dan workspace selalu punya minimal satu Owner. Setiap member boleh
 * keluar sendiri (kecuali Owner terakhir).
 */
export function memberRoutes(services: Services) {
  const { db, env } = services;
  const app = new OpenAPIHono<AppEnv>({ defaultHook: validationHook });

  const list = (workspaceId: string) =>
    db
      .select({
        userId: workspaceMember.userId,
        role: workspaceMember.role,
        createdAt: workspaceMember.createdAt,
        name: userTable.name,
        email: userTable.email,
      })
      .from(workspaceMember)
      .innerJoin(userTable, eq(userTable.id, workspaceMember.userId))
      .where(eq(workspaceMember.workspaceId, workspaceId))
      .orderBy(userTable.name);

  const serialize = (row: Awaited<ReturnType<typeof list>>[number]) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
  });

  async function memberOf(workspaceId: string, userId: string) {
    const row = (await list(workspaceId)).find((r) => r.userId === userId);
    if (!row) throw httpError(404, 'member_not_found');
    return serialize(row);
  }

  async function ownerCount(workspaceId: string): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(workspaceMember)
      .where(and(eq(workspaceMember.workspaceId, workspaceId), eq(workspaceMember.role, 'owner')));
    return row?.count ?? 0;
  }

  async function findMember(workspaceId: string, userId: string) {
    const [row] = await db
      .select({ role: workspaceMember.role })
      .from(workspaceMember)
      .where(and(eq(workspaceMember.workspaceId, workspaceId), eq(workspaceMember.userId, userId)))
      .limit(1);
    if (!row) throw httpError(404, 'member_not_found');
    return row;
  }

  /** Owner diberi/dicabut hanya oleh Owner. */
  function assertCanAssign(actor: Role, from: Role | null, to: Role | null) {
    if ((from === 'owner' || to === 'owner') && actor !== 'owner') {
      throw httpError(403, 'forbidden', { reason: 'owner_only' });
    }
  }

  app.openapi(
    createRoute({
      method: 'get',
      path: '/workspaces/{id}/members',
      tags,
      summary: 'Daftar member (dipakai juga untuk mention @user)',
      middleware: [requireWorkspace(services, 'workspace:read')] as const,
      request: { params: WorkspaceIdParam },
      responses: {
        200: {
          description: 'Member',
          content: {
            'application/json': { schema: z.object({ members: z.array(MemberSchema) }) },
          },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const rows = await list(c.get('access').workspaceId);
      return c.json({ members: rows.map(serialize) }, 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'post',
      path: '/workspaces/{id}/members',
      tags,
      summary: 'Tambah member berdasarkan email user yang sudah terdaftar',
      middleware: [requireWorkspace(services, 'member:manage')] as const,
      request: {
        params: WorkspaceIdParam,
        body: { content: { 'application/json': { schema: AddMemberBody } } },
      },
      responses: {
        201: {
          description: 'Ditambahkan',
          content: { 'application/json': { schema: MemberSchema } },
        },
        ...errorResponses,
        ...conflictResponse,
      },
    }),
    async (c) => {
      const actor = requireSession(c);
      const { workspaceId, role: actorRole } = c.get('access');
      const body = c.req.valid('json');
      assertCanAssign(actorRole, null, body.role);
      const [target] = await db
        .select({ id: userTable.id })
        .from(userTable)
        .where(eq(sql`lower(${userTable.email})`, body.email.toLowerCase()))
        .limit(1);
      // Pesan yang jelas untuk Admin (satu-satunya pemanggil); user harus mendaftar lebih dulu.
      if (!target) throw httpError(404, 'user_not_found');
      const inserted = await db
        .insert(workspaceMember)
        .values({ workspaceId, userId: target.id, role: body.role })
        .onConflictDoNothing()
        .returning({ userId: workspaceMember.userId });
      if (inserted.length === 0) throw httpError(409, 'member_exists');
      await audit(db, {
        action: 'member.add',
        userId: actor.id,
        workspaceId,
        target: target.id,
        metadata: { role: body.role },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json(await memberOf(workspaceId, target.id), 201);
    },
  );

  app.openapi(
    createRoute({
      method: 'patch',
      path: '/workspaces/{id}/members/{userId}',
      tags,
      summary: 'Ubah peran member',
      middleware: [requireWorkspace(services, 'member:manage')] as const,
      request: {
        params: MemberParam,
        body: { content: { 'application/json': { schema: UpdateMemberBody } } },
      },
      responses: {
        200: { description: 'Diubah', content: { 'application/json': { schema: MemberSchema } } },
        ...errorResponses,
      },
    }),
    async (c) => {
      const actor = requireSession(c);
      const { workspaceId, role: actorRole } = c.get('access');
      const { userId } = c.req.valid('param');
      const { role } = c.req.valid('json');
      const current = await findMember(workspaceId, userId);
      assertCanAssign(actorRole, current.role, role);
      if (current.role === 'owner' && role !== 'owner' && (await ownerCount(workspaceId)) <= 1) {
        throw httpError(400, 'last_owner');
      }
      await db
        .update(workspaceMember)
        .set({ role })
        .where(
          and(eq(workspaceMember.workspaceId, workspaceId), eq(workspaceMember.userId, userId)),
        );
      await audit(db, {
        action: 'member.update',
        userId: actor.id,
        workspaceId,
        target: userId,
        metadata: { from: current.role, to: role },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json(await memberOf(workspaceId, userId), 200);
    },
  );

  app.openapi(
    createRoute({
      method: 'delete',
      path: '/workspaces/{id}/members/{userId}',
      tags,
      summary: 'Keluarkan member (atau keluar sendiri)',
      middleware: [requireWorkspace(services, 'workspace:read')] as const,
      request: { params: MemberParam },
      responses: {
        200: {
          description: 'Dikeluarkan',
          content: { 'application/json': { schema: z.object({ removed: z.literal(true) }) } },
        },
        ...errorResponses,
      },
    }),
    async (c) => {
      const actor = requireSession(c);
      const { workspaceId, role: actorRole } = c.get('access');
      const { userId } = c.req.valid('param');
      const self = userId === actor.id;
      if (!self && actorRole !== 'admin' && actorRole !== 'owner') {
        throw httpError(403, 'forbidden', { required: 'member:manage', role: actorRole });
      }
      const current = await findMember(workspaceId, userId);
      if (!self) assertCanAssign(actorRole, current.role, null);
      if (current.role === 'owner' && (await ownerCount(workspaceId)) <= 1) {
        throw httpError(400, 'last_owner');
      }
      await db
        .delete(workspaceMember)
        .where(
          and(eq(workspaceMember.workspaceId, workspaceId), eq(workspaceMember.userId, userId)),
        );
      await audit(db, {
        action: 'member.remove',
        userId: actor.id,
        workspaceId,
        target: userId,
        metadata: { role: current.role, self },
        ip: clientIp(c, env.TRUST_PROXY),
      });
      return c.json({ removed: true as const }, 200);
    },
  );

  return app;
}
