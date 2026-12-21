import type { User } from './api';

export const fixedPolicy = (key: string) => /(?:\.delete$|^features\.(?:manage|toggle)$|^analytics\.export$|^location_tracking\.manage$)/.test(key.trim().toLowerCase());

/** Compare keys without rewriting untouched stored grants. */
export function hasGrant(grants: readonly string[] | undefined, permission: string): boolean {
  const key = permission.trim().toLowerCase();
  return Boolean(grants?.some(grant => grant.trim().toLowerCase() === key));
}

/** These actions have separate owner gates and are excluded from bulk editing. */
export function editableDirectPermission(permission: string): boolean {
  const key = permission.trim().toLowerCase();
  return !fixedPolicy(key) && !key.startsWith('imports.') && !key.startsWith('bouwa.') && key !== 'machines.ownership_correct';
}

export function updateDirectGrants(current: readonly string[], names: readonly string[], checked: boolean): string[] {
  const editable = names.filter(editableDirectPermission);
  if (!checked) return current.filter(grant => !editable.some(name => hasGrant([grant], name)));
  const next = [...current];
  for (const name of editable) if (!hasGrant(next, name)) next.push(name);
  return next;
}


/** Permission responses do not replace the profile or its linked technician data. */
export function mergeGrantFields(current: User | null, saved: User): User | null {
  if (!current || current._id !== saved._id) return current;
  return {
    ...current,
    permissions: saved.permissions,
    directPermissions: saved.directPermissions,
    deniedPermissions: saved.deniedPermissions,
    rolePermissions: saved.rolePermissions,
    grantRevision: saved.grantRevision,
  };
}

/** Do not resubmit stale phone, role, or other fields for unrelated edits. */
export function changedProfileFields(original: User, edited: User) {
  if (original._id !== edited._id) throw new Error('Reopen the user before saving.');
  const changes: Record<string, unknown> = {};
  for (const key of ['firstName', 'lastName', 'email', 'isActive', 'locationTrackingEnabled'] as const) {
    if (edited[key] !== original[key]) changes[key] = edited[key];
  }
  if (edited.role._id !== original.role._id) throw new Error('Use Individual access to change roles.');
  const code = (u: User) => typeof u.adminCode === 'object' ? u.adminCode?._id || null : u.adminCode || null;
  if (code(original) !== code(edited)) changes.adminCodeId = code(edited);
  if ((edited.cellPhone || '') !== (original.cellPhone || '')) changes.cellPhone = edited.cellPhone || '';
  return changes;
}
