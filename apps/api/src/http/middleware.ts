import { getConnInfo } from '@hono/node-server/conninfo';
import { and, eq, lt, or, isNull } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.ts';
import { can, type Permission, type Role } from '../auth/rbac.ts';
import { TOKEN_PREFIX, effectiveRole, hashToken } from '../auth/tokens.ts';
import type { AppEnv, Services } from '../context.ts';
import { apiToken, user as userTable, workspaceMember } from '../db/schema.ts';
import type { Author } from '../git/types.ts';
import { httpError } from './errors.ts';

/**
 * Pasang `c.var.user` dari cookie sesi Better Auth (null bila tidak login), atau dari token API
 * (`Authorization: Bearer ka_...`). Token hanya berlaku untuk route workspace-nya sendiri dan
 * bertindak atas nama pembuatnya, dengan peran dibatasi (lihat requireWorkspace).
 */
export function sessionMiddleware({ auth, db }: Services): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const header = c.req.header('authorization');
    if (header?.toLowerCase().startsWith('bearer ')) {
      const token = header.slice(7).trim();
      if (!token.startsWith(TOKEN_PREFIX)) throw httpError(401, 'invalid_token');
      const [row] = await db
        .select({ token: apiToken, user: userTable })
        .from(apiToken)
        .innerJoin(userTable, eq(userTable.id, apiToken.userId))
        .where(eq(apiToken.tokenHash, hashToken(token)))
        .limit(1);
      if (!row || (row.token.expiresAt && row.token.expiresAt.getTime() <= Date.now())) {
        throw httpError(401, 'invalid_token');
      }
      const scope = `/workspaces/${row.token.workspaceId}`;
      if (c.req.path !== scope && !c.req.path.startsWith(`${scope}/`)) {
        throw httpError(403, 'forbidden', { reason: 'token_scope' });
      }
      // Baris tabel user Better Auth sama bentuknya dengan user sesi.
      c.set('user', row.user as AuthUser);
      c.set('token', {
        id: row.token.id,
        workspaceId: row.token.workspaceId,
        role: row.token.role,
      });
      // Catat pemakaian paling sering sekali per menit (bukan setiap request).
      void db
        .update(apiToken)
        .set({ lastUsedAt: new Date() })
        .where(
          and(
            eq(apiToken.id, row.token.id),
            or(isNull(apiToken.lastUsedAt), lt(apiToken.lastUsedAt, new Date(Date.now() - 60_000))),
          ),
        )
        .catch(() => undefined);
      await next();
      return;
    }
    const result = await auth.api.getSession({ headers: c.req.raw.headers });
    c.set('user', result?.user ?? null);
    c.set('token', null);
    await next();
  };
}

/** Aksi yang tidak boleh dilakukan lewat token API (kelola token dan member). */
export function requireSession(c: Context<AppEnv>): AuthUser {
  if (c.get('token')) throw httpError(403, 'forbidden', { reason: 'session_required' });
  return requireUser(c);
}

export function requireUser(c: Context<AppEnv>): AuthUser {
  const user = c.get('user');
  if (!user) throw httpError(401, 'unauthorized');
  return user;
}

const workspaceIdSchema = z.uuid();

/** Peran user di workspace, atau null bila bukan member. */
export async function memberRole(
  db: Services['db'],
  workspaceId: string,
  userId: string,
): Promise<Role | null> {
  const [membership] = await db
    .select({ role: workspaceMember.role })
    .from(workspaceMember)
    .where(and(eq(workspaceMember.workspaceId, workspaceId), eq(workspaceMember.userId, userId)))
    .limit(1);
  return membership?.role ?? null;
}

/**
 * RBAC per endpoint: user harus login, menjadi member workspace `:id`, dan perannya
 * memberi `permission`. Bukan member → 404 (tidak membocorkan keberadaan workspace).
 */
export function requireWorkspace(
  { db }: Services,
  permission: Permission,
): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const user = requireUser(c);
    const id = c.req.param('id');
    if (!id || !workspaceIdSchema.safeParse(id).success) {
      throw httpError(404, 'workspace_not_found');
    }
    const member = await memberRole(db, id, user.id);
    if (!member) throw httpError(404, 'workspace_not_found');
    const token = c.get('token');
    const role = token ? effectiveRole(token.role, member) : member;
    if (!can(role, permission)) {
      throw httpError(403, 'forbidden', { required: permission, role });
    }
    c.set('access', { workspaceId: id, role });
    await next();
  };
}

/** IP klien untuk rate limit dan audit. X-Forwarded-For hanya dipercaya bila TRUST_PROXY. */
export function clientIp(c: Context, trustProxy: boolean): string {
  if (trustProxy) {
    const forwarded = c.req.header('x-forwarded-for')?.split(',')[0]?.trim();
    if (forwarded) return forwarded;
  }
  try {
    return getConnInfo(c).remote.address ?? 'unknown';
  } catch {
    return 'unknown'; // mis. app.request() di test, tanpa socket
  }
}

/** Identitas commit Git dari user login; buang karakter yang ditolak git (`<`, `>`, kontrol). */
export function authorOf(user: AuthUser): Author {
  // eslint-disable-next-line no-control-regex -- sengaja membuang karakter kontrol
  const clean = (value: string) => value.replace(/[<>\u0000-\u001f\u007f]/g, '').trim();
  const email = clean(user.email);
  return { name: clean(user.name) || email.split('@')[0] || 'pengguna', email };
}
