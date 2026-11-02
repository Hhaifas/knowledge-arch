import { can } from '../auth/rbac.ts';
import type { Services } from '../context.ts';
import { memberRole } from '../http/middleware.ts';
import type { CollabAuthorization } from './hub.ts';

/** Sesi Better Auth dari cookie + RBAC yang sama dengan REST (D-022): baca = Viewer. */
export function collabAuthorizer({ auth, db }: Pick<Services, 'auth' | 'db'>) {
  return async (headers: Headers, workspaceId: string): Promise<CollabAuthorization> => {
    const session = await auth.api.getSession({ headers });
    if (!session) return { status: 'unauthorized' };
    const role = await memberRole(db, workspaceId, session.user.id);
    if (!role || !can(role, 'file:read')) return { status: 'not_found' };
    const { id, name, email } = session.user;
    return {
      status: 'ok',
      user: { id, name: name || email.split('@')[0] || 'pengguna' },
      canWrite: can(role, 'file:write'),
    };
  };
}
