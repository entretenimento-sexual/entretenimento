// functions/src/account_lifecycle/account-age-review-lifecycle.policy.ts
// -----------------------------------------------------------------------------
// ACCOUNT LIFECYCLE / AGE REVIEW CONSEQUENCES
// -----------------------------------------------------------------------------
// Compliance decide evidência e resultado da revalidação.
// Account Lifecycle define como essa decisão restringe/restaura/suspende a conta.
// Media, Discovery e demais superfícies apenas consomem o lifecycle resultante.
// -----------------------------------------------------------------------------

import { createHash } from 'node:crypto';
import { Timestamp } from 'firebase-admin/firestore';

// Historical proof of the security state when the case was opened, not a
// second authorization source. All inputs are existing lifecycle fields.
// Ordinary profile, billing, and projection writes are deliberately excluded.
const PROVIDER_CONFLICT_SECURITY_FIELDS = [
  'accountStatus', 'profileCompleted', 'publicVisibility', 'interactionBlocked',
  'accountLocked', 'loginAllowed', 'suspended', 'suspensionSource',
  'suspensionReason', 'suspensionEndsAt', 'suspendedAt', 'suspendedAtMs',
  'suspendedBy', 'unsuspendedAtMs', 'unsuspendedBy',
  'ageReverification', 'ageReverificationRestrictedAt',
  'ageReverificationSuspensionCaseId', 'moderationAutomationHold',
  'deletionRequestedAt', 'deletionRequestedBy', 'deletionUndoUntil', 'purgeAfter',
  'deletedAt', 'deletionRestoreStatus', 'deletionRestoreSuspended',
  'deletionRestoreSuspensionReason', 'deletionRestoreSuspensionSource',
  'deletionRestoreSuspensionEndsAt', 'purgeStartedAt', 'purgeAttemptCount',
  'purgeLastAttemptAt', 'statusUpdatedAt', 'statusUpdatedBy',
  'moderatedAt', 'moderatedBy', 'lastStatusChangeAt',
] as const;

function encodeSecurityValue(value: unknown): unknown {
  if (value === undefined) return ['absent'];
  if (value === null) return ['null'];
  if (typeof value === 'boolean' || typeof value === 'string') {
    return [typeof value, value];
  }
  if (typeof value === 'number' && Number.isFinite(value)) return ['number', value];
  if (value instanceof Timestamp) return ['timestamp', value.seconds, value.nanoseconds];
  if (Array.isArray(value)) return ['array', value.map(encodeSecurityValue)];
  if (typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const fields = value as Record<string, unknown>;
    return ['map', Object.keys(fields).sort().map(key => [key, encodeSecurityValue(fields[key])])];
  }
  throw new Error('Unsupported lifecycle evidence value');
}

/**
 * Return a versioned digest of the existing lifecycle security fields only.
 * Unsupported historical shapes fail closed. Do not store the underlying
 * fields, identity data or moderation details in the review report.
 */
export function buildProviderAgeConflictSecurityProof(account: object): string | null {
  try {
    const fields = account as Record<string, unknown>;
    const encoded = PROVIDER_CONFLICT_SECURITY_FIELDS.map(key =>
      [key, encodeSecurityValue(fields[key])]);
    return 'v1:' + createHash('sha256').update(JSON.stringify(encoded)).digest('hex');
  } catch {
    return null;
  }
}

export function matchesProviderAgeConflictSecurityProof(
  proof: unknown,
  account: object
): boolean {
  return typeof proof === 'string' &&
    /^v1:[a-f0-9]{64}$/.test(proof) &&
    buildProviderAgeConflictSecurityProof(account) === proof;
}

export function buildAgeReviewRestrictionPatch(input: {
  restrictedAt: number;
}): Readonly<Record<string, unknown>> {
  return Object.freeze({
    publicVisibility: 'hidden',
    interactionBlocked: true,
    ageReverificationRestrictedAt: input.restrictedAt,
  });
}

/**
 * Conflicting provider evidence must restrict product access without resetting
 * existing suspension, lock, login or deletion state. Preserve an existing
 * restriction's timestamp rather than changing its ownership.
 */
export function buildProviderAgeConflictRestrictionPatch(input: {
  restrictedAt: number;
  previousRestrictedAt: unknown;
}): Readonly<Record<string, unknown>> {
  const previous = input.previousRestrictedAt;
  return buildAgeReviewRestrictionPatch({
    restrictedAt: typeof previous === 'number' && Number.isFinite(previous) && previous > 0
      ? previous
      : input.restrictedAt,
  });
}

/**
 * The provider may own a new restriction only on a previously unrestricted
 * completed account. Review must also prove the lifecycle security state
 * remains owned by this case; identical access flags alone are insufficient.
 */
export function canOwnProviderAgeConflictRestriction(account: {
  accountStatus?: unknown;
  profileCompleted?: unknown;
  publicVisibility?: unknown;
  interactionBlocked?: unknown;
  suspended?: unknown;
  accountLocked?: unknown;
  loginAllowed?: unknown;
  ageReverificationRestrictedAt?: unknown;
  ageReverificationSuspensionCaseId?: unknown;
  deletionRequestedAt?: unknown;
  deletedAt?: unknown;
  moderationAutomationHold?: { active?: unknown } | null;
}): boolean {
  return account.accountStatus === 'active' &&
    account.profileCompleted === true &&
    account.publicVisibility === 'visible' &&
    account.interactionBlocked === false &&
    account.suspended !== true &&
    account.accountLocked !== true &&
    account.loginAllowed === true &&
    account.ageReverificationRestrictedAt == null &&
    account.ageReverificationSuspensionCaseId == null &&
    account.deletionRequestedAt == null &&
    account.deletedAt == null &&
    account.moderationAutomationHold?.active !== true;
}

export function canRestoreProviderAgeConflictRestriction(input: {
  ownsInitialRestriction: unknown;
  unchangedSinceRestriction: boolean;
  restrictedAt: unknown;
  currentRestrictedAt: unknown;
}): boolean {
  return input.ownsInitialRestriction === true &&
    input.unchangedSinceRestriction &&
    typeof input.restrictedAt === 'number' &&
    Number.isSafeInteger(input.restrictedAt) &&
    input.restrictedAt > 0 &&
    input.currentRestrictedAt === input.restrictedAt;
}

/**
 * Restore only a restriction demonstrably owned by this age-review case.
 * Independent lifecycle locks and active automation holds take precedence.
 * Historical records without the ownership marker remain restricted.
 */
export function resolveAgeReviewRestoration(input: {
  caseId: string;
  account: {
    accountStatus?: unknown;
    suspended?: unknown;
    suspensionSource?: unknown;
    ageReverificationSuspensionCaseId?: unknown;
    ageReverificationRestrictedAt?: unknown;
    accountLocked?: unknown;
    loginAllowed?: unknown;
    interactionBlocked?: unknown;
    publicVisibility?: unknown;
    moderationAutomationHold?: { active?: unknown } | null;
  };
}): { canRestore: boolean; ownsSuspension: boolean } {
  const user = input.account;
  const ownsSuspension = !!input.caseId &&
    user.ageReverificationSuspensionCaseId === input.caseId;
  const restrictedAt = Number(user.ageReverificationRestrictedAt);
  const hasAgeRestriction = Number.isFinite(restrictedAt) && restrictedAt > 0 &&
    user.interactionBlocked === true &&
    user.publicVisibility === 'hidden';
  const independentlyRestricted = user.accountLocked === true ||
    user.loginAllowed === false ||
    user.moderationAutomationHold?.active === true;
  const status = String(user.accountStatus ?? 'active').trim().toLowerCase();
  const correctSuspension = ownsSuspension
    ? status === 'moderation_suspended' && user.suspended === true &&
      user.suspensionSource === 'moderator'
    : status === 'active' && user.suspended !== true;

  return {
    canRestore: hasAgeRestriction && !independentlyRestricted && correctSuspension,
    ownsSuspension,
  };
}

export function buildAgeReviewRestorePatch(input: {
  reviewedAt: number;
  reviewedBy: string;
  ownsSuspension: boolean;
}): Readonly<Record<string, unknown>> {
  return Object.freeze({
    publicVisibility: 'visible',
    interactionBlocked: false,
    ageReverificationRestrictedAt: null,
    ...(input.ownsSuspension
      ? {
        accountStatus: 'active',
        suspended: false,
        suspensionReason: null,
        suspensionSource: null,
        suspensionEndsAt: null,
        suspendedAtMs: null,
        suspendedBy: null,
        statusUpdatedAt: input.reviewedAt,
        statusUpdatedBy: input.reviewedBy,
        ageReverificationSuspensionCaseId: null,
      }
      : {}),
  });
}

export function buildConfirmedUnderageSuspensionPatch(input: {
  reviewedAt: number;
  reviewedBy: string;
  reason: string;
  caseId: string;
}): Readonly<Record<string, unknown>> {
  return Object.freeze({
    accountStatus: 'moderation_suspended',
    publicVisibility: 'hidden',
    interactionBlocked: true,
    loginAllowed: true,
    suspended: true,
    suspensionReason: input.reason,
    suspensionSource: 'moderator',
    suspendedAtMs: input.reviewedAt,
    suspendedBy: input.reviewedBy,
    ageReverificationSuspensionCaseId: input.caseId,
    statusUpdatedAt: input.reviewedAt,
    statusUpdatedBy: input.reviewedBy,
  });
}
