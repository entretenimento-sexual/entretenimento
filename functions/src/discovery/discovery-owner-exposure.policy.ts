/**
 * Discovery-only purpose restriction, independent of staff privileges.
 * accountPurpose is private and backend-managed. Legacy/social accounts retain
 * existing lifecycle decisions. Never infer purpose from nickname or roles.
 *
 * Callers must also evaluate the canonical owner lifecycle explicitly.
 */
export function isDiscoveryOwnerPurposeAllowed(
  owner: Record<string, unknown> | null | undefined
): boolean {
  return !!owner && owner['accountPurpose'] !== 'technical';
}
