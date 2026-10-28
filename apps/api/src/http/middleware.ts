import { getConnInfo } from '@hono/node-server/conninfo';
import { and, eq } from 'drizzle-orm';
import type { Context, MiddlewareHandler } from 'hono';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth.ts';
import { can, type Permission } from '../auth/rbac.ts';
import type { AppEnv, Services } from '../context.ts';
import { workspaceMember } from '../db/schema.ts';
import type { Author } from '../git/repo.ts';
import { httpError } from './errors.ts';

/** Pasang `c.var.user` dari cookie sesi Better Auth (null bila tidak login). */
export function sessionMiddleware({ auth }: Services): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const result = await auth.api.getSession({ headers: c.req.raw.headers });
    c.set('user', result?.user ?? null);
    await next();
  };
}

export function requireUser(c: Context<AppEnv>): AuthUser {
  const user = c.get('user');
  if (!user) throw httpError(401, 'unauthorized');
  return user;
}

const workspaceIdSchema = z.uuid();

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
    const [membership] = await db
      .select({ role: workspaceMember.role })
      .from(workspaceMember)
      .where(and(eq(workspaceMember.workspaceId, id), eq(workspaceMember.userId, user.id)))
      .limit(1);
    if (!membership) throw httpError(404, 'workspace_not_found');
    if (!can(membership.role, permission)) {
      throw httpError(403, 'forbidden', { required: permission, role: membership.role });
    }
    c.set('access', { workspaceId: id, role: membership.role });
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
