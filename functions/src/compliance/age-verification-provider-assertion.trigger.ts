// functions/src/compliance/age-verification-provider-assertion.trigger.ts
import { logger } from 'firebase-functions';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';

import {
  buildConfirmedUnderageSuspensionPatch,
  buildProviderAgeConflictRestrictionPatch,
  canOwnProviderAgeConflictRestriction,
  buildProviderAgeConflictSecurityProof,
} from '../account_lifecycle/account-age-review-lifecycle.policy';
import { FUNCTIONS_REGION } from '../config/functions-region';
import { db, FieldValue } from '../firebaseApp';
import {
  safeNotifyInitialAgeEligibilityOutcome,
} from '../moderation/moderation-safety-notification.service';
import {
  evaluateCanonicalAgeEligibility,
} from './age-eligibility.policy';
import {
  writeCanonicalAgeEligibilityInTransaction,
} from './age-eligibility.service';
import {
  normalizeProviderAgeAssertion,
  isCurrentProviderAdultAssertion,
  resolveProviderAssertionCanonicalStatus,
} from './age-verification-provider-assertion.policy';

export const processAgeVerificationProviderAssertion = onDocumentCreated(
  {
    document: 'age_verification_provider_assertions/{assertionId}',
    region: FUNCTIONS_REGION,
    retry: true,
  },
  async (event) => {
    const snapshot = event.data;
    if (!snapshot) return;

    const assertionId = String(event.params['assertionId'] ?? '').trim();
    const assertion = normalizeProviderAgeAssertion({
      assertionId,
      raw: snapshot.data(),
    });

    if (!assertion) {
      await snapshot.ref.set({
        processingStatus: 'REJECTED_INVALID',
        processedAt: FieldValue.serverTimestamp(),
      }, { merge: true });

      logger.error('age_provider_assertion_rejected_invalid', {
        assertionId,
      });
      return;
    }

    // Reserve a backend-generated report ID once per invocation; transaction
    // retries reuse it and processed assertions never open a second case.
    const conflictReportRef = db.collection('moderation_reports').doc();
    const processedStatus = await db.runTransaction(async (transaction) => {
      const userRef = db.collection('users').doc(assertion.uid);
      const recordRef = db
        .collection('age_eligibility_records')
        .doc(assertion.uid);
      const [assertionSnapshot, userSnapshot, recordSnapshot] =
        await Promise.all([
          transaction.get(snapshot.ref),
          transaction.get(userRef),
          transaction.get(recordRef),
        ]);

      const processingStatus = String(
        assertionSnapshot.data()?.['processingStatus'] ?? ''
      ).trim().toUpperCase();
      const existingCanonicalStatus = String(
        assertionSnapshot.data()?.['canonicalStatus'] ?? ''
      ).trim().toUpperCase();

      if (
        processingStatus === 'PROCESSED' ||
        processingStatus === 'REVIEW_REQUIRED'
      ) {
        if (
          existingCanonicalStatus === 'VERIFIED_ADULT' ||
          existingCanonicalStatus === 'DENIED_UNDERAGE' ||
          existingCanonicalStatus === 'REVIEW_REQUIRED'
        ) {
          return existingCanonicalStatus;
        }
      }

      if (
        processingStatus === 'USER_NOT_FOUND' ||
        processingStatus === 'REJECTED_STALE' ||
        processingStatus === 'REVIEW_ALREADY_PENDING'
      ) {
        return processingStatus;
      }

      if (!userSnapshot.exists) {
        transaction.set(snapshot.ref, {
          processingStatus: 'USER_NOT_FOUND',
          processedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return 'USER_NOT_FOUND' as const;
      }

      const decidedAtMs = Date.now();
      // The idempotency checks above precede freshness checks: a retry must
      // never relabel an already processed assertion as expired.
      if (!isCurrentProviderAdultAssertion(assertion, decidedAtMs)) {
        transaction.set(snapshot.ref, {
          processingStatus: 'REJECTED_STALE',
          processedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return 'REJECTED_STALE' as const;
      }

      const current = evaluateCanonicalAgeEligibility({
        uid: assertion.uid,
        rawRecord: recordSnapshot.exists ? recordSnapshot.data() : null,
        nowMs: decidedAtMs,
      });
      // An automated result cannot replace the case already awaiting review.
      // Preserve the existing canonical record and all lifecycle restrictions.
      if (current.status === 'REVIEW_REQUIRED') {
        transaction.set(snapshot.ref, {
          processingStatus: 'REVIEW_ALREADY_PENDING',
          canonicalStatus: 'REVIEW_REQUIRED',
          processedAt: FieldValue.serverTimestamp(),
        }, { merge: true });
        return 'REVIEW_ALREADY_PENDING' as const;
      }
      const nextStatus = resolveProviderAssertionCanonicalStatus({
        currentStatus: current.status,
        assertionResult: assertion.result,
      });
      const user = userSnapshot.data() ?? {};
      const isConflict = nextStatus === 'REVIEW_REQUIRED';
      const caseId = isConflict ? conflictReportRef.id : assertion.assertionId;
      const projection = writeCanonicalAgeEligibilityInTransaction(
        transaction,
        {
          uid: assertion.uid,
          status: nextStatus,
          source: 'INITIAL_VERIFICATION',
          method: 'EXTERNAL_PROVIDER',
          caseId,
          verifiedAtMs:
            nextStatus === 'VERIFIED_ADULT'
              ? assertion.verifiedAtMs
              : null,
          decidedAtMs,
          expiresAtMs:
            nextStatus === 'VERIFIED_ADULT'
              ? assertion.expiresAtMs
              : null,
        }
      );

      const lifecyclePatch =
        nextStatus === 'DENIED_UNDERAGE'
          ? buildConfirmedUnderageSuspensionPatch({
            reviewedAt: decidedAtMs,
            reason: 'Fonte confiável indicou menoridade.',
            reviewedBy: `provider:${assertion.provider}`,
            caseId: assertion.assertionId,
          })
          : nextStatus === 'REVIEW_REQUIRED'
            ? buildProviderAgeConflictRestrictionPatch({
              restrictedAt: decidedAtMs,
              previousRestrictedAt: userSnapshot.data()?.['ageReverificationRestrictedAt'],
            })
            : {};

      if (isConflict) {
        const timestamp = FieldValue.serverTimestamp();
        transaction.create(conflictReportRef, {
          reporterUid: assertion.uid,
          targetType: 'profile',
          targetId: assertion.uid,
          targetOwnerUid: assertion.uid,
          targetAuthorUid: assertion.uid,
          reason: 'age_verification_request',
          details: 'Evidências de maioridade conflitantes; revisão confiável obrigatória.',
          route: '/adulto/verificar-idade',
          status: 'open',
          moderationAction: null,
          source: 'system',
          createdAt: timestamp,
          updatedAt: timestamp,
          requestedAtMs: decidedAtMs,
          providerConflict: {
            assertionId: assertion.assertionId,
            restrictedAt: decidedAtMs,
            ownsInitialRestriction: canOwnProviderAgeConflictRestriction(user),
            securityProof: buildProviderAgeConflictSecurityProof({ ...user, ...lifecyclePatch }),
          },
        });
      }

      transaction.set(userRef, {
        ageEligibility: projection,
        ...lifecyclePatch,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });

      transaction.set(snapshot.ref, {
        processingStatus:
          nextStatus === 'REVIEW_REQUIRED'
            ? 'REVIEW_REQUIRED'
            : 'PROCESSED',
        canonicalStatus: nextStatus,
        ...(isConflict ? { reviewReportId: caseId } : {}),
        processedAt: FieldValue.serverTimestamp(),
      }, { merge: true });

      const auditRef = db
        .collection('compliance_audit')
        .doc(`age_provider_${assertion.assertionId}`);

      transaction.set(auditRef, {
        uid: assertion.uid,
        type: 'age_eligibility.provider_assertion_processed',
        source: 'provider',
        provider: assertion.provider,
        assuranceLevel: assertion.assuranceLevel,
        assertionId: assertion.assertionId,
        canonicalStatus: nextStatus,
        ...(isConflict ? { reviewReportId: caseId } : {}),
        providerReferenceHash: assertion.providerReferenceHash,
        createdAt: FieldValue.serverTimestamp(),
        createdAtMs: decidedAtMs,
      }, { merge: false });

      return nextStatus;
    });

    if (
      processedStatus === 'VERIFIED_ADULT' ||
      processedStatus === 'DENIED_UNDERAGE' ||
      processedStatus === 'REVIEW_REQUIRED'
    ) {
      await safeNotifyInitialAgeEligibilityOutcome({
        assertionId: assertion.assertionId,
        uid: assertion.uid,
        status: processedStatus,
      });
    }
  }
);
