import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  canReleasePhotoReportQuarantine,
  PHOTO_REPORT_QUARANTINE_REASON,
  resolvePhotoQuarantinedAssetVersion,
} from './photo-report-quarantine-release.policy';

const reportId = 'report-1';
const ownerUid = 'owner-1';
const photoId = 'photo-1';
const version = 1700000000000;

function input(visibility: 'PUBLIC' | 'FRIENDS' = 'PUBLIC') {
  const common = {
    ownerUid, visibility, assetVersion: version,
    moderationReason: PHOTO_REPORT_QUARANTINE_REASON,
    activePhotoQuarantineReportId: reportId,
  };
  return {
    reportId, ownerUid, photoId,
    report: { contentQuarantined: true, reason: 'privacy', quarantinedAssetVersion: version },
    photo: { ...common, id: photoId, moderationStatus: 'HIDDEN' },
    publication: { ...common, photoId, isPublished: true, moderationStatus: 'FLAGGED' },
  };
}

describe('causal photo quarantine release', () => {
  it('preserva PUBLIC e FRIENDS e exige ambas as representações', () => {
    for (const visibility of ['PUBLIC', 'FRIENDS'] as const) {
      const current = input(visibility);
      assert.equal(canReleasePhotoReportQuarantine(current), true);
      assert.equal(canReleasePhotoReportQuarantine({ ...current, publication: null }), false);
      assert.equal(canReleasePhotoReportQuarantine({ ...current, photo: null }), false);
      assert.equal(canReleasePhotoReportQuarantine({
        ...current, publication: { ...current.publication, visibility: 'PRIVATE' },
      }), false);
    }
  });

  it('não libera denúncia obsoleta, restrição independente ou ativo substituído', () => {
    const current = input();
    for (const photo of [
      { ...current.photo, activePhotoQuarantineReportId: 'other' },
      { ...current.photo, moderationReason: 'Outra restrição' },
      { ...current.photo, moderationStatus: 'REJECTED' },
      { ...current.photo, assetVersion: version + 1 },
      { ...current.photo, preventiveReviewReportId: 'preventive' },
    ]) {
      assert.equal(canReleasePhotoReportQuarantine({ ...current, photo }), false);
    }
    assert.equal(canReleasePhotoReportQuarantine({
      ...current, publication: { ...current.publication, isPublished: false },
    }), false);
    assert.equal(canReleasePhotoReportQuarantine({
      ...current, publication: { ...current.publication, assetVersion: version + 1 },
    }), false);
    assert.equal(canReleasePhotoReportQuarantine({ ...current, reportId: 'old' }), false);
  });

  it('aceita fallback legado estável mas não inventa prova da versão', () => {
    const current = input();
    const photo = { ...current.photo, assetVersion: undefined, publishedAt: version };
    assert.equal(resolvePhotoQuarantinedAssetVersion(photo, current.publication), version);
    assert.equal(canReleasePhotoReportQuarantine({ ...current, photo }), true);
    assert.equal(canReleasePhotoReportQuarantine({
      ...current, report: { reason: 'privacy', contentQuarantined: true },
    }), false);
    assert.equal(resolvePhotoQuarantinedAssetVersion(
      { ...photo, assetVersion: 0 }, current.publication
    ), null);
  });

  it('revisão preventiva legada exige vínculo bilateral e não sobrepõe outra quarentena', () => {
    const current = input();
    const photo = {
      ...current.photo, activePhotoQuarantineReportId: undefined,
      preventiveReviewReportId: reportId, moderationStatus: 'PENDING_REVIEW',
      moderationReason: null,
    };
    const publication = {
      ...current.publication, activePhotoQuarantineReportId: undefined,
      preventiveReviewReportId: reportId, moderationStatus: 'PENDING_REVIEW',
      moderationReason: null,
    };
    const report = { reason: 'preventive_media_review', contentQuarantined: true };
    const legacy = { ...current, report, photo, publication };
    assert.equal(canReleasePhotoReportQuarantine(legacy), true);
    assert.equal(canReleasePhotoReportQuarantine({
      ...legacy, photo: { ...photo, activePhotoQuarantineReportId: 'other' },
    }), false);
    assert.equal(canReleasePhotoReportQuarantine({
      ...legacy, publication: { ...publication, preventiveReviewReportId: 'other' },
    }), false);
  });
});
