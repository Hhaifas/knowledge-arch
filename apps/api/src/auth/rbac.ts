import { workspaceRoles } from '../db/schema.ts';

export type Role = (typeof workspaceRoles)[number];

export const permissions = [
  'workspace:read',
  'workspace:update',
  'workspace:delete',
  'file:read',
  'file:write',
  'member:manage',
  /** Berkomentar (termasuk Viewer), mengubah/menghapus komentar sendiri. */
  'comment:write',
  /** Menandai selesai thread milik orang lain. */
  'comment:moderate',
] as const;

export type Permission = (typeof permissions)[number];

/**
 * Matriks RBAC (SPEC 1, 8). Viewer hanya membaca; Editor menulis konten;
 * Admin mengelola workspace dan member; Owner satu-satunya yang boleh menghapus.
 */
const grants: Record<Role, readonly Permission[]> = {
  viewer: ['workspace:read', 'file:read', 'comment:write'],
  editor: ['workspace:read', 'file:read', 'file:write', 'comment:write', 'comment:moderate'],
  admin: [
    'workspace:read',
    'file:read',
    'file:write',
    'workspace:update',
    'member:manage',
    'comment:write',
    'comment:moderate',
  ],
  owner: permissions,
};

export function can(role: Role, permission: Permission): boolean {
  return grants[role].includes(permission);
}

export function isRole(value: string): value is Role {
  return (workspaceRoles as readonly string[]).includes(value);
}
