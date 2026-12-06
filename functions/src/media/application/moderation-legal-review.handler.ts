import * as logger from 'firebase-functions/logger';
import { onDocumentUpdated } from 'firebase-functions/v2/firestore';

import { FUNCTIONS_REGION } from '../../config/functions-region';
import { db, FieldValue } from '../../firebaseApp';
import {
  shouldPreserveMediaEvidence,
  type MediaReportSafetyReason,
} from './media-report-safety';

export const MODERATION_LEGAL_REVIEW_COLLECTION =
  'moderation_legal_review_cases';

function cleanId(value: unknown): string {
  const normalized = String(value ?? '').trim();
  return /^[A-Za-z0-9_-]{1,180}$/.test(normalized) ? normalized : '';
}

// The shared evidence policy is also the allowlist for this review boundary.
// Unknown reasons cannot pass Set membership; no second reason catalog.
export function resolveModerationLegalReviewReason(value: unknown): MediaReportSafetyReason | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase() as MediaReportSafetyReason;
  return shouldPreserveMediaEvidence(normalized) ? normalized : null;
}

function isSupportedTargetType(value: unknown): boolean {
  return ['photo', 'video', 'video_comment'].includes(
    String(value ?? '').trim().toLowerCase()
  );
}

// A case and its report marker are initialized together, once. Any existing
// review marker is protected, including legacy or unknown states.
export function resolveModerationLegalReviewCandidate(
  report: Record<string, unknown> | undefined,
  caseExists: boolean,
  isCurrentEvent: boolean
): { targetType: string; reason: MediaReportSafetyReason } | null {
  if (!report || caseExists || !isCurrentEvent ||
      String(report.legalReviewStatus ?? '').trim()) return null;

  const status = String(report.status ?? '').trim().toLowerCase();
  const moderationAction = String(report.moderationAction ?? '').trim().toUpperCase();
  const targetType = String(report.targetType ?? '').trim().toLowerCase();
  const reason = resolveModerationLegalReviewReason(report.reviewSafetyReason ?? report.reason);

  if (status !== 'resolved' || moderationAction !== 'REMOVE' ||
      !isSupportedTargetType(targetType) || !reason) return null;

  return { targetType, reason };
}

/**
 * Abre uma etapa jurídico/compliance somente depois de a moderação confirmar
 * REMOVE em categoria de alto risco.
 *
 * IMPORTANTE:
 * - uma denúncia de usuário, sozinha, nunca dispara comunicação a autoridade;
 * - este caso não conclui que houve crime;
 * - evidence/content não é exposto ao cliente;
 * - eventual encaminhamento deve ocorrer por fluxo legal específico, auditado
 *   e compatível com a base jurídica/procedimento aplicável.
 */
export const queueHighRiskModerationLegalReview = onDocumentUpdated(
  {
    document: 'moderation_reports/{reportId}',
    region: FUNCTIONS_REGION,
    retry: true,
  },
  async (event): Promise<void> => {
    const reportId = cleanId(event.params.reportId);
    const after = event.data?.after.data();
    const eventUpdateTime = event.data?.after.updateTime;

    if (!reportId || !eventUpdateTime ||
        !resolveModerationLegalReviewCandidate(after, false, true)) return;

    const caseRef = db.collection(MODERATION_LEGAL_REVIEW_COLLECTION).doc(reportId);
    const reportRef = db.collection('moderation_reports').doc(reportId);

    try {
      await db.runTransaction(async transaction => {
        // Read both authoritative documents before writing. Firestore retries
        // the transaction on concurrent modifications, including case creation.
        const reportSnap = await transaction.get(reportRef);
        if (!reportSnap.exists ||
            !reportSnap.updateTime?.isEqual(eventUpdateTime)) return;
        const report = reportSnap.data();
        const caseSnap = await transaction.get(caseRef);
        const candidate = resolveModerationLegalReviewCandidate(report, caseSnap.exists, true);
        if (!report || !candidate) return;

        const { targetType, reason } = candidate;
        const timestamp = FieldValue.serverTimestamp();
        transaction.create(caseRef, {
          reportId,
          targetType,
          targetId: cleanId(report.targetId),
          parentTargetId: cleanId(report.parentTargetId) || null,
          targetOwnerUid: cleanId(report.targetOwnerUid),
          reason,
          moderationDecision: 'REMOVE',
          moderationResolution: String(report.resolution ?? '').trim().slice(0, 900) || null,
          evidencePreservationStatus: String(report.evidencePreservationStatus ?? 'PENDING')
            .trim().toUpperCase(),
          contentQuarantined: report.contentQuarantined === true,
          status: 'PENDING_LEGAL_REVIEW',
          legalReviewReason: 'HIGH_RISK_CONFIRMED_MODERATION',
          authorityDisclosureStatus: 'NOT_EVALUATED',
          automaticDisclosure: false,
          accessPolicy: 'BACKEND_ONLY',
          createdAt: timestamp,
          updatedAt: timestamp,
        });
        transaction.update(reportRef, {
          legalReviewStatus: 'PENDING_LEGAL_REVIEW',
          legalReviewUpdatedAt: timestamp,
        });
      });
    } catch (error) {
      logger.error('[queueHighRiskModerationLegalReview] Falha ao inicializar revisão.', {
        reportId,
        error: error instanceof Error
          ? error.message.slice(0, 500)
          : String(error ?? '').slice(0, 500),
      });
      throw error;
    }
  }
);
