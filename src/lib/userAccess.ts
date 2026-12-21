import type { Branch, Role, User } from './api';
import type { FrontendUser } from '../contexts/AuthContext';
import { hasGrant } from './permissionGrantEditor';

export type Choice = 'Inherit' | 'Allow' | 'Deny';
export type Actor = Pick<FrontendUser, 'id' | 'permissions' | 'isSuperAdmin' | 'branches' | 'isActive' | 'deniedPermissions' | 'role'>;

const norm = (name: string) => name.trim().toLowerCase();
export const superRole = (name: string) => /^super[ _]?admin$/i.test(name.trim());
const protectedKey = (name: string) => /^(imports\.|bouwa\.|machines\.ownership_correct$)/.test(norm(name));
const sensitive = (name: string) => /^(users\.|roles\.|permissions\.|machines\.verifyreadings$)/.test(norm(name));
const managesAccess = (name: string) => protectedKey(name) ||
  /^(users|roles|permissions)\.(create|update|delete|manage_permissions)$/.test(norm(name));

export function holds(actor: Actor | null, permission: string) {
  return !!actor?.isActive && actor.role?.isActive === true && (actor.isSuperAdmin ||
    (!hasGrant(actor.deniedPermissions, permission) && hasGrant(actor.permissions, permission)));
}

export function canOpenAccess(actor: Actor | null) {
  return !!actor?.id && actor.role?.isActive === true && Array.isArray(actor.branches) &&
    validIds(actor.branches.map(b => b?.id)) &&
    ['users.manage_permissions', 'users.read', 'permissions.read'].every(key => holds(actor, key));
}

/** A fallback may permit reading when the role lacks a grant, never across a user denial. */
export function salesReadDenied(actor: Actor | null) {
  return !actor?.isSuperAdmin && hasGrant(actor?.deniedPermissions, 'sales_requests.read');
}

export const branchIds = (u: User) => Array.isArray(u.branches) ? u.branches.map(b => typeof b === 'string' ? b : b?._id) : [];
const validIds = (ids: string[]) => names(ids) && new Set(ids).size === ids.length;
export const sameIds = (a: string[], b: string[]) => validIds(a) && validIds(b) && a.length === b.length && a.every(id => b.includes(id));
const names = (value: unknown) => Array.isArray(value) && value.every(key => typeof key === 'string' && key.trim());

export function sourcesKnown(u: User, allowRecovery = false) {
  const scopeValid = u.scopeMissing === true
    ? allowRecovery && u.branches === undefined
    : Array.isArray(u.branches) && validIds(branchIds(u));
  return !!u._id && !!u.grantRevision && !!u.role?._id && !!u.role.name && names(u.directPermissions) && names(u.deniedPermissions)
    && names(u.rolePermissions) && names(u.permissions) && scopeValid
    && !u.directPermissions.some(key => hasGrant(u.deniedPermissions, key));
}

export function lockReason(actor: Actor | null, u: User): string {
  if (!actor || !canOpenAccess(actor)) return 'Your account cannot change these settings.';
  if (actor.id === u._id) return 'You cannot change your own access.';
  if (u.isSuperAdmin || superRole(u.role?.name || '')) return 'Super Admin access is protected.';
  if (u.scopeMissing && !actor.isSuperAdmin) return 'A Super Admin must verify and assign branches for this account first.';
  if (!sourcesKnown(u, actor.isSuperAdmin)) return 'Access details are incomplete or inconsistent. Reload the user and check the API version.';
  if (!actor.isSuperAdmin) {
    if ([...u.permissions, ...u.directPermissions, ...u.rolePermissions].some(managesAccess))
      return 'Only a Super Admin can change access for this account.';
    if (!actor.branches || (actor.branches.length && (!branchIds(u).length ||
      branchIds(u).some(id => !actor.branches.some(b => b.id === id))))) return 'This account is outside your branch access.';
  }
  return '';
}

export function keyLock(actor: Actor, key: string) {
  if (protectedKey(key)) return 'Managed separately';
  if (!actor?.isSuperAdmin && sensitive(key)) return 'Super Admin only';
  if (!holds(actor, key)) return 'Outside your permissions';
  return '';
}

export function canAssign(actor: Actor, role: Role, target: User) {
  if (!holds(actor, 'users.update') || !role.isActive || superRole(role.name) ||
      !Array.isArray(role.permissions) || !Array.isArray(target.rolePermissions)) return false;
  const before = target.rolePermissions.filter(protectedKey).map(norm);
  const after = role.permissions.filter(protectedKey).map(norm);
  if (!sameIds(before, after)) return false;
  if (actor.isSuperAdmin) return true;
  if (['admin', 'manager'].includes(norm(role.name)) && norm(role.name) !== norm(actor.role.name)) return false;
  return role.permissions.every(p => !keyLock(actor, p));
}

export function scopeOptions(actor: Actor, branches: Branch[]) {
  return branches.filter(b => b.isActive !== false && (actor?.isSuperAdmin ||
    (actor?.branches && (!actor.branches.length || actor.branches.some(a => a.id === b._id)))));
}

export function choice(u: User, name: string): Choice {
  if (hasGrant(u.deniedPermissions, name)) return 'Deny';
  if (hasGrant(u.directPermissions, name)) return 'Allow';
  return 'Inherit';
}

export function explain(u: User, name: string): string {
  if (!u.isActive) return 'Inactive account';
  if (u.role?.isActive === false) return 'Inactive role';
  if (u.isSuperAdmin || superRole(u.role?.name || '')) return 'Super Admin';
  if (!sourcesKnown(u)) return 'Access unknown';
  const role = hasGrant(u.rolePermissions, name);
  const source = choice(u, name);
  if (source === 'Deny') return role ? 'Denied despite role grant' : 'Denied individually';
  if (hasGrant(u.permissions, name)) {
    if (source === 'Allow') return role ? 'Individual and role grants' : 'Individual grant';
    return role ? 'Role grant' : 'Server policy grant';
  }
  if (norm(name) === 'machines.verifyreadings') return 'Temporary QR policy applies';
  if (norm(name) === 'sales_requests.read' && ['create','update','submit','view_all','review']
      .some(action => hasGrant(u.permissions, 'sales_requests.' + action))) return 'List access via another sales request permission';
  if (source === 'Allow' || role) return 'Grant currently ineffective';
  return 'No grant';
}

export type Changes = Map<string, Choice>;
export function accessBody(u: User, edits: Changes, role: string, branches: string[], reason: string) {
  if (u.scopeMissing && (!sourcesKnown(u, true) || edits.size || role !== u.role._id || !branches.length || !validIds(branches)))
    throw new Error('Only a verified branch assignment can be saved while branch access is missing.');
  const changes = Array.from(edits).filter(([name, value]) => choice(u, name) !== value);
  const changed = new Set(changes.map(([name]) => norm(name)));
  const list = (values: string[], state: Choice) => [
    ...values.filter(key => !changed.has(norm(key))),
    ...changes.filter(([, value]) => value === state).map(([key]) => key),
  ];
  return {
    permissions: list(u.directPermissions, 'Allow'),
    deniedPermissions: list(u.deniedPermissions, 'Deny'),
    grantRevision: u.grantRevision,
    reason: reason.trim(),
    ...(u.role._id === role ? {} : { role }),
    ...(sameIds(branchIds(u), branches) ? {} : { branches }),
  };
}

export function verifySaved(u: User, saved: User, body: ReturnType<typeof accessBody>) {
  if (!saved || saved._id !== u._id || !sourcesKnown(saved) || saved.grantRevision === body.grantRevision ||
    saved.role._id !== (body.role ?? u.role._id) || !sameIds(branchIds(saved), body.branches ?? branchIds(u)) ||
    JSON.stringify(saved.directPermissions) !== JSON.stringify(body.permissions) ||
    JSON.stringify(saved.deniedPermissions) !== JSON.stringify(body.deniedPermissions)) {
    throw new Error('The server response did not confirm the requested access.');
  }
}

export function listAllowed(actor: Actor, key: 'jobs.read' | 'machines.read') {
  return !!actor?.isActive && actor.role?.isActive === true &&
    (actor.isSuperAdmin || !hasGrant(actor.deniedPermissions, key));
}
