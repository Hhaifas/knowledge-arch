import { describe, expect, it } from 'vitest';
import { can, permissions, type Permission, type Role } from './rbac.ts';

const expected: Record<Role, Permission[]> = {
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
  owner: [...permissions],
};

describe('matriks RBAC', () => {
  for (const [role, allowed] of Object.entries(expected) as [Role, Permission[]][]) {
    it.each(permissions)(`${role} → %s`, (permission) => {
      expect(can(role, permission)).toBe(allowed.includes(permission));
    });
  }

  it('hanya owner yang boleh menghapus workspace', () => {
    const roles: Role[] = ['viewer', 'editor', 'admin', 'owner'];
    expect(roles.filter((r) => can(r, 'workspace:delete'))).toEqual(['owner']);
  });

  it('viewer tidak pernah boleh menulis', () => {
    expect(can('viewer', 'file:write')).toBe(false);
  });
});
