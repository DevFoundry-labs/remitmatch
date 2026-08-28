/**
 * Role-based access control. Authorization is enforced in the backend (not merely by hiding
 * UI controls): every protected route checks a permission against the caller's membership
 * role for the target organization. Negative and cross-tenant tests cover this.
 */
export const ROLES = ['admin', 'accountant', 'reviewer', 'auditor'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'org:manage',
  'data:read',
  'data:import',
  'allocation:edit',
  'exception:manage',
  'exception:resolve',
  'allocation:approve',
  'export:create',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const MATRIX: Record<Role, Permission[]> = {
  admin: ['org:manage', 'data:read', 'data:import'],
  accountant: [
    'data:read',
    'data:import',
    'allocation:edit',
    'exception:manage',
    'exception:resolve',
    'allocation:approve',
    'export:create',
  ],
  reviewer: ['data:read', 'allocation:edit', 'exception:manage'],
  auditor: ['data:read'],
};

export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}

export function can(role: Role, permission: Permission): boolean {
  return MATRIX[role].includes(permission);
}
