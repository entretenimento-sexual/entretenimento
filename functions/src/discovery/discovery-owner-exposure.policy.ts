import { evaluateCanonicalOwnerLifecycle } from '../account_lifecycle/public-owner-exposure.policy';

/**
 * Discovery-only restriction, independent of staff privileges.
 * accountPurpose is private and backend-managed. Legacy/social accounts retain
 * existing lifecycle decisions. Never infer purpose from nickname or roles.
 */
export function isDiscoveryOwnerExposable(
  owner: Record<string, unknown> | null | undefined
): boolean {
  return !!owner && owner['accountPurpose'] !== 'technical'
    && evaluateCanonicalOwnerLifecycle(owner).allowed;
}
