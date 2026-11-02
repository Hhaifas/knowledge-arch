import { createHash } from 'node:crypto';
import type { Role } from './rbac.ts';

/** Prefiks token API workspace; memudahkan deteksi kebocoran (secret scanning). */
export const TOKEN_PREFIX = 'ka_';

/** Hanya hash SHA-256 token yang disimpan di DB. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

const RANK: Record<Role, number> = { viewer: 0, editor: 1, admin: 2, owner: 3 };

export function roleRank(role: Role): number {
  return RANK[role];
}

/** Peran efektif token: tidak pernah melebihi peran pembuatnya saat ini. */
export function effectiveRole(tokenRole: Role, memberRole: Role): Role {
  return RANK[tokenRole] <= RANK[memberRole] ? tokenRole : memberRole;
}
