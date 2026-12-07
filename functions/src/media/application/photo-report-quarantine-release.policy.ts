export const PHOTO_REPORT_QUARANTINE_REASON =
  'Conteúdo temporariamente indisponível durante análise de segurança.';

interface PhotoQuarantineDocument {
  ownerUid?: unknown;
  id?: unknown;
  photoId?: unknown;
  isPublished?: unknown;
  visibility?: unknown;
  moderationStatus?: unknown;
  moderationReason?: unknown;
  preventiveReviewReportId?: unknown;
  activePhotoQuarantineReportId?: unknown;
  assetVersion?: unknown;
  publishedAt?: unknown;
}

interface PhotoQuarantineReport {
  reason?: unknown;
  contentQuarantined?: unknown;
  quarantinedAssetVersion?: unknown;
}

function currentVersion(document: PhotoQuarantineDocument): number | null {
  const value = document.assetVersion ?? document.publishedAt;
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
    ? value : null;
}

export function resolvePhotoQuarantinedAssetVersion(
  photo: PhotoQuarantineDocument,
  publication: PhotoQuarantineDocument
): number | null {
  const version = currentVersion(photo);
  return version !== null && version === currentVersion(publication)
    ? version : null;
}

/** A KEEP may release only the restriction installed by the reviewed report. */
export function canReleasePhotoReportQuarantine(input: {
  reportId: string;
  ownerUid: string;
  photoId: string;
  report: PhotoQuarantineReport;
  photo: PhotoQuarantineDocument | null;
  publication: PhotoQuarantineDocument | null;
}): boolean {
  const { reportId, ownerUid, photoId, report, photo, publication } = input;
  if (!reportId || !ownerUid || !photoId || report.contentQuarantined !== true ||
      !photo || !publication || photo.ownerUid !== ownerUid || photo.id !== photoId ||
      publication.ownerUid !== ownerUid || publication.photoId !== photoId ||
      publication.isPublished !== true ||
      (photo.visibility !== 'PUBLIC' && photo.visibility !== 'FRIENDS') ||
      publication.visibility !== photo.visibility) {
    return false;
  }

  const preventive = String(report.reason ?? '').trim().toLowerCase() ===
    'preventive_media_review';
  const hasVersion = Object.prototype.hasOwnProperty.call(report, 'quarantinedAssetVersion');
  if (hasVersion) {
    const current = resolvePhotoQuarantinedAssetVersion(photo, publication);
    if (current === null || report.quarantinedAssetVersion !== current) return false;
  } else if (!preventive) {
    // Conventional legacy reports have no proof of the current binary.
    return false;
  }

  if (preventive) {
    return photo.preventiveReviewReportId === reportId &&
      publication.preventiveReviewReportId === reportId &&
      !photo.activePhotoQuarantineReportId && !publication.activePhotoQuarantineReportId &&
      photo.moderationStatus === 'PENDING_REVIEW' &&
      publication.moderationStatus === 'PENDING_REVIEW' &&
      !photo.moderationReason && !publication.moderationReason;
  }

  return photo.activePhotoQuarantineReportId === reportId &&
    publication.activePhotoQuarantineReportId === reportId &&
    !photo.preventiveReviewReportId && !publication.preventiveReviewReportId &&
    photo.moderationStatus === 'HIDDEN' && publication.moderationStatus === 'FLAGGED' &&
    photo.moderationReason === PHOTO_REPORT_QUARANTINE_REASON &&
    publication.moderationReason === PHOTO_REPORT_QUARANTINE_REASON;
}
