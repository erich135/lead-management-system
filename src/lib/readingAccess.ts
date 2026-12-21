import { hasGrant } from './permissionGrantEditor';

/** Retain the temporary signed-in QR policy except for an explicit individual denial. */
export function canAccessMachineReadingWorkflow(user: unknown): boolean {
  if (!user) return false;
  const actor = user as { deniedPermissions?: string[]; isSuperAdmin?: boolean; isActive?: boolean; role?: { isActive?: boolean } };
  if (actor.isActive === false || actor.role?.isActive === false) return false;
  return !!actor.isSuperAdmin || !hasGrant(actor.deniedPermissions, 'machines.verifyReadings');
}
