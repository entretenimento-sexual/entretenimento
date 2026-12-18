// scripts/quality/check-functions-exports.mjs
// -----------------------------------------------------------------------------
// Verifica o artefato compilado que o Firebase Emulator realmente carrega.
//
// Objetivo:
// - impedir que um barrel TypeScript correto esconda um functions/lib obsoleto;
// - falhar antes de iniciar emuladores ou validar produção;
// - manter diagnóstico explícito para callables críticas de mensageria, compliance
//   e superfícies comunitárias em desenvolvimento.
// -----------------------------------------------------------------------------
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const entryPath = resolve(process.cwd(), 'functions', 'lib', 'index.js');
const temporaryCompatibilityExports = [
  // Cliente publicado antes da paginação administrativa. Remover somente em
  // release pós-estabilização, após telemetria confirmar ausência de chamadas.
  'getCommunityOwnershipCandidates',

  // APIs TOMBSTONE de mídia. São fail-closed, instrumentadas e sem consumidor
  // interno. Data-alvo de retirada: 2026-12-31. Remover quando a telemetria
  // confirmar zero chamadas na janela operacional.
  'unpublishPhoto',
  'unpublishVideo',

  // Migrações idempotentes temporárias de moderação legada.
  'normalizeLegacyVideoModeration',
  'normalizeLegacyPhotoModeration',
];

const expectedDeploymentExports = [
  'acceptAdultSelfDeclaration',
  'acceptCommunityInvite',
  'acceptFriendRequest',
  'acceptPlatformTerms',
  'acceptRoomInvite',
  'appealProfileAgeReverification',
  'archiveCommunity',
  'auditUserPrivilegeChanges',
  'backfillExistingOfficialMediaContexts',
  'backfillPublicProfileDiscovery',
  'blockUser',
  'cancelAccountDeletion',
  'cancelFriendRequest',
  'cancelPlatformSubscriptionDowngrade',
  'cancelPlatformSubscriptionRenewal',
  'cleanupCancelledVideoProcessing',
  'cleanupExpiredFeedPhotoUploads',
  'cleanupExpiredPhotoUploadReservations',
  'cleanupExpiredVideoUploadReservations',
  'cleanupFailedVideoUploads',
  'cleanupPendingPhotoDeletions',
  'cleanupPendingPhotoInteractionTrees',
  'cleanupPendingPrivateVideoUploadAssets',
  'cleanupPendingPublishedPhotoAssets',
  'cleanupPendingPublishedVideoAssets',
  'cleanupPendingVideoDeletions',
  'cleanupRetriedVideoProcessingOutputs',
  'cleanupUnpublishedPhotoInteractions',
  'cleanupUnpublishedVideoInteractions',
  'cleanupVideoRotationInput',
  // Profile Visits: preview callables reject outside Functions Emulator before
  // quota/storage access; the scheduled retention handler is backend maintenance.
  // Deployment metadata is intentional; allowlisting does not activate rollout.
  'getPrivateVisitHistory',
  'recordPrivateProfileVisit',
  'clearPrivateVisitHistory',
  'expirePrivateVisitHistories',
  'clearStalePresence',
  'closePrivateRoom',
  'configureCommunityRankingMode',
  // Cadastro canônico server-only: novas APIs validadas pela superfície de exports.
  'completeRegistrationProfile',
  // Titular autenticado e App Check. A escolha e a projeção são gravadas juntas.
  'updateProfileOrientation',
  'createCommunity',
  'createCommunityFeedComment',
  'createCommunityFeedCommentReply',
  'createCommunityFeedPost',
  'createOfficialCommunity',
  'createPhotoComment',
  'createPlatformCheckoutSession',
  'createPrivateRoom',
  'createVenueCommunity',
  'createVideoComment',
  'declineCommunityInvite',
  'declineFriendRequest',
  'declineRoomInvite',
  'deleteDirectMessage',
  'deleteProfilePhoto',
  'deleteProfileVideo',
  'distributeApprovedMediaNotifications',
  'discardFailedVideoUpload',
  'endFriendship',
  'ensureCurrentLegalNotice',
  'ensureDirectChat',
  // App Check, participação, conexão bilateral e consentimento mútuo de ritmo.
  'getDirectConversationStarter',
  // CHAT-R1.5: authenticated owner-only discovery, App Check, quota, lifecycle
  // and bilateral block checks; identifiers only, no direct read grant.
  'listDirectChatCandidates',
  // Backend lifecycle trigger; opaque owner-only discovery invalidation.
  'syncDirectChatDiscoveryLifecycle',
  'reconcileDirectChatAccess',
  // Callable de reconciliação bilateral, autenticada, com rate limit e resposta
  // neutra; a autoridade continua nos bloqueios canônicos do Firestore.
  'reconcilePublicMediaAccess',
  'replacePublishedPhoto',
  'updatePublishedPhotoDisplayDate',
  'expireAgeEligibilityAtBoundary',
  'expireAgeEligibilityRecords',
  'finalizeProfileAvatar',
  'findCommunityInviteCandidate',
  'getAccountDeletionOperations',
  'getAdminUserDetail',
  'getAdminUserOverview',
  'getAdminUsersPage',
  'getAuthorizedPhotoOwnerPage',
  // Consulta contextual, autenticada, protegida por App Check e amizade recíproca.
  // A descoberta global permanece restrita a PUBLIC.
  'getAuthorizedVideoOwnerPage',
  'getCommunityAdminTimeline',
  'getCommunityBoostCampaignDashboard',
  'getCommunityBoostPlacement',
  'getCommunityCreationCapability',
  'getCommunityDiscoveryPage',
  'getCommunityExploreContent',
  'getCommunityFeedCommentRepliesPage',
  'getCommunityFeedCommentsPage',
  'getCommunityFeedItems',
  'getCommunityFeedPage',
  'getCommunityHighlight',
  'getCommunityInvites',
  'getCommunityMemberRosterPage',
  'getCommunityMembersForManagement',
  'getCommunityMembershipContext',
  'getCommunityMembershipProfileVisibility',
  'getCommunityMembershipRequests',
  'getCommunityOfficialClaimCapability',
  'getCommunityOfficialClaimReviewQueue',
  'getCommunityOwnershipCandidates',
  'getCommunityOwnershipCandidatesPage',
  'getCommunityPreview',
  'getCommunitySentInvites',
  'getCommunityTagCatalog',
  'getMyAccountPrivilegeHistory',
  'getMyProfileIdentityChange',
  'getProfileAvatar',
  'getProfileIdentityReviewQueue',
  'getRegistrationNicknameAvailability',
  'getMyBillingSnapshot',
  'getMyCommunitiesPage',
  'getMyCommunityActivityCards',
  'getMyCommunityOfficialClaim',
  'getMyComplianceCases',
  'getMyExclusiveConnectionsPage',
  'getMyPlatformSubscriptionHistory',
  'getOfficialCommunitiesForTarget',
  'getPendingFriendRequests',
  'getPlatformPlanByKey',
  'getPlatformPlans',
  'getPrivateVideoAccessUrls',
  'getProfileOfficialCommunities',
  'getProfilePublicCommunities',
  'getPublicMediaDiscovery',
  'getPublicPhotoAccessUrls',
  'getPhotoPromotionCampaignDashboard',
  'getPhotoPromotionPlacement',
  'getPublicProfilesPage',
  'getPublicVideoAccessUrls',
  'registerPrivatePhotoUpload',
  'getRecentPublicMediaViews',
  'getUserIntentStatuses',
  'getVideoProcessingOperationalStatus',
  'hideUserIntentStatus',
  'inspectCommunityPurgeReadiness',
  'inspectCommunityRankingReadiness',
  'issueEventAuthority',
  'issueSuspectedViolationNotice',
  'leaveCommunityMembership',
  'listVideoProcessingRecoveryJobs',
  'listVideoTerminalTemporaryCleanupReviews',
  'manageBusinessOfficialEntitlement',
  'manageCommunityBoostAdvertiserAccount',
  'manageCommunityBoostBillingConfig',
  'manageCommunityBoostCampaign',
  'manageCommunityHighlight',
  'manageCommunityMember',
  'managePhotoPromotionCampaign',
  'maintainAuthorRatingObservations',
  'markAllNotificationsRead',
  'markNotificationRead',
  'moderateCommunityFeedComment',
  'moderateCommunityFeedCommentReply',
  'moderateCommunityFeedPost',
  'moderatePhotoComment',
  'moderateScheduleDeletion',
  'moderateSuspendAccount',
  'moderateUnsuspendAccount',
  'moderateVideoComment',
  'normalizeLegacyVideoModeration',
  'normalizeLegacyPhotoModeration',
  'onRegistrationEmailVerificationChanged',
  'onUserCreate',
  'onUserCreateIndexNickname',
  'paymentWebhook',
  'processAgeVerificationProviderAssertion',
  'processBillingReturn',
  'processProviderWebhookEventTrigger',
  'publishPhoto',
  'publishUserIntentStatus',
  'publishVideo',
  'publishVideoWhenReady',
  'purgeDeletedAccounts',
  'sweepIncompleteRegistrations',
  'queueHighRiskModerationLegalReview',
  'queuePrivateVideoProcessing',
  'ratePhoto',
  'rateVideo',
  'reactivateSelfSuspension',
  'reconcileAccountLifecycleBilling',
  'reconcileCommunityMemberCounts',
  'reconcileCommunityMembershipNotificationsTrigger',
  'reconcileModerationSuspensions',
  'reconcilePlatformSubscriptions',
  'reconcileProviderWebhookEvents',
  'reconcileRecurringProviderCancellations',
  'reconcileRecurringProviderPlanChanges',
  'reconcileVideoProcessing',
  'reserveRegistrationNickname',
  'recordCommunityBoostEvent',
  'recordCommunityDiscoveryExposure',
  'recordCommunityDistributionEvents',
  'recordPhotoPromotionEvent',
  'recordPhotoView',
  'recordVideoRetention',
  'recordVideoView',
  'recoverRegistrationSeed',
  'recoverVideoProcessingJob',
  'recheckVideoTerminalTemporaryCleanup',
  'reservePhotoUpload',
  'reserveVideoUpload',
  'refreshMyAgeEligibility',
  'registerPrivatePhotoUpload',
  'registerPrivateVideoUpload',
  'registerPushDevice',
  'reportCommunityFeedComment',
  'reportCommunityFeedCommentReply',
  'reportCommunityFeedPost',
  'reportPhotoContent',
  'reportProfileMinorSafety',
  'reportVideoContent',
  'requestAccountDeletion',
  'requestCommunityMembership',
  'requestInitialAgeVerificationReview',
  'requestProfileAgeReverification',
  'requestProfileIdentityChange',
  'requestSelfSuspension',
  'retryPendingModerationEvidencePreservation',
  'reviewCommunityFeedCommentReplyReport',
  'reviewCommunityFeedCommentReport',
  'reviewCommunityFeedPostReport',
  'reviewCommunityMembership',
  'reviewCommunityOfficialClaim',
  'reviewInitialAgeVerification',
  'reviewMediaModerationContest',
  'reviewPhotoContentReport',
  'reviewProfileAgeReverification',
  'reviewProfileIdentityChange',
  'reviewProfileMinorSafetyReport',
  'reviewVideoContentReport',
  'revokeCommunityInvite',
  'revokeEventAuthority',
  'runCommunityBoostLifecycle',
  'runCommunityDiscoveryExposureRetention',
  'runCommunityExploreContentRetention',
  'runCommunityLifecycle',
  'runCommunityOfficialAssociationLifecycle',
  'runCommunityPurge',
  'runCommunityRanking',
  'runPromotionBoostLifecycle',
  'scheduleAgeEligibilityExpirationTask',
  'schedulePlatformSubscriptionDowngrade',
  'searchCommunityMembersPage',
  'sendCommunityInvite',
  'sendDirectMessage',
  'sendDirectVideoReference',
  'sendFriendRequest',
  'sendNotification',
  'sendRoomInvite',
  'setCoverPhoto',
  'startPublicVideoPlaybackSession',
  'submitMediaModerationContest',
  'submitCommunityOfficialClaim',
  'submitComplianceCaseResponse',
  'submitProfileAgeReverification',
  'submitQueuedVideoProcessing',
  'syncAccountLifecycleSubscriptionProjection',
  'syncCommunityAdminTimelineFeedAudit',
  'syncCommunityAdminTimelineHighlightAudit',
  'syncCommunityAdminTimelineLifecycleAudit',
  'syncCommunityAdminTimelineMembershipAudit',
  'syncCommunityAdminTimelineOfficialAssociationAudit',
  'syncCommunityAdminTimelineOfficialClaimAudit',
  'syncCommunityAdminTimelineSettingsAudit',
  'syncCommunityArchiveProjections',
  'syncCommunityCapacityRegularization',
  'syncCommunityFeedActivity',
  'syncCommunityFeedRealtimeTrigger',
  'syncCommunityHighlightCommunityTrigger',
  'syncCommunityHighlightTarget',
  'syncCommunityMemberManagementIndex',
  'syncCommunityMemberManagementIndexFromUser',
  'syncCommunityMemberSearchIndex',
  'syncCommunityMemberSearchIndexFromPublicProfile',
  'syncCommunityMembershipActivity',
  'syncCommunityNotificationSummaryTrigger',
  'syncCommunityOfficialAssociation',
  'syncCommunityOfficialAssociationLifecycle',
  'syncCommunityProfileMembershipIndexTrigger',
  'syncCommunityRankingFromCommunity',
  'syncCommunityRankingFromDiscovery',
  'syncCommunityUserIndex',
  'syncPlatformSubscriptionEntitlement',
  'syncPublicPreferenceProjectionTrigger',
  'syncPublicProfileDiscovery',
  'syncOfficialMediaContextFromAssociation',
  'syncOfficialMediaContextFromCommercialAuthority',
  'syncOfficialMediaContextFromEventAuthority',
  'syncOfficialMediaContextFromIdentity',
  'syncOfficialMediaContextFromOrganization',
  'syncOfficialMediaContextFromOrganizationKyb',
  'syncOfficialMediaContextFromOrganizationRepresentation',
  'syncOfficialMediaContextFromPhoto',
  'syncOfficialMediaContextFromProfileKyc',
  'syncOfficialMediaContextFromVenue',
  'syncOfficialMediaContextFromVideo',
  'syncPhotoPromotionFromAdvertiserAccount',
  'syncPhotoPromotionFromUserLifecycle',
  'syncPhotoPromotionFromPublication',
  'syncPublishedPhotoOnPrivateUpdate',
  'syncPublishedVideoSettings',
  'syncVenuePublicLocation',
  'toggleCommunityFeedReaction',
  'togglePhotoReaction',
  'toggleVideoReaction',
  'transferCommunityOwnership',
  'unblockUser',
  'unpublishPhoto',
  'unpublishVideo',
  'unregisterPushDevice',
  'updateCommunityMembershipDisclosurePolicy',
  'updateCommunityMembershipProfileVisibility',
  'updateCommunityNotificationPreference',
  'updateCommunitySettings',
  'updateVideoPublicationSettings',
];

const requiredExports = [
  'syncAccountLifecycleSubscriptionProjection',
  'reconcileAccountLifecycleBilling',
  'reconcileModerationSuspensions',
  'reconcileRecurringProviderCancellations',
  'reconcileRecurringProviderPlanChanges',
  'reconcileProviderWebhookEvents',
  'processProviderWebhookEventTrigger',
  'cancelPlatformSubscriptionRenewal',
  'schedulePlatformSubscriptionDowngrade',
  'cancelPlatformSubscriptionDowngrade',
  'paymentWebhook',
  'createPrivateRoom',
  'closePrivateRoom',
  'sendRoomInvite',
  'acceptRoomInvite',
  'declineRoomInvite',
  'ensureDirectChat',
  'listDirectChatCandidates',
  'syncDirectChatDiscoveryLifecycle',
  'sendDirectMessage',
  'deleteDirectMessage',
  'acceptPlatformTerms',
  'acceptAdultSelfDeclaration',
  'completeRegistrationProfile',
  'reserveRegistrationNickname',
  'refreshMyAgeEligibility',
  'requestInitialAgeVerificationReview',
  'requestProfileIdentityChange',
  'reviewInitialAgeVerification',
  'reviewProfileIdentityChange',
  'ensureCurrentLegalNotice',
  'issueSuspectedViolationNotice',
  'getMyComplianceCases',
  'getProfileAvatar',
  'getProfileIdentityReviewQueue',
  'getMyProfileIdentityChange',
  'submitComplianceCaseResponse',
  'getMyBillingSnapshot',
  'getPlatformPlans',
  'getPublicVideoAccessUrls',
  'reconcilePublicMediaAccess',
  'getRecentPublicMediaViews',
  'listVideoTerminalTemporaryCleanupReviews',
  'recheckVideoTerminalTemporaryCleanup',
  'createCommunity',
  'getCommunityCreationCapability',
  'getCommunityTagCatalog',
  'createCommunityFeedPost',
  'getCommunityFeedItems',
  'createCommunityFeedComment',
  'createCommunityFeedCommentReply',
  'getCommunityFeedCommentsPage',
  'getCommunityFeedCommentRepliesPage',
  'moderateCommunityFeedComment',
  'moderateCommunityFeedCommentReply',
  'toggleCommunityFeedReaction',
  'moderateCommunityFeedPost',
  'reportCommunityFeedPost',
  'reportCommunityFeedComment',
  'reportCommunityFeedCommentReply',
  'reviewCommunityFeedPostReport',
  'reviewCommunityFeedCommentReport',
  'reviewCommunityFeedCommentReplyReport',
  'getCommunityMembersForManagement',
  'getCommunityOwnershipCandidatesPage',
  ...temporaryCompatibilityExports,
  'manageCommunityMember',
  'syncCommunityMemberManagementIndex',
  'syncCommunityMemberManagementIndexFromUser',
  'syncCommunityArchiveProjections',
  'syncCommunityFeedRealtimeTrigger',
  'reconcileCommunityMembershipNotificationsTrigger',
  'syncCommunityProfileMembershipIndexTrigger',
  'syncCommunityHighlightCommunityTrigger',
  'syncPublicPreferenceProjectionTrigger',
  'syncCommunityNotificationSummaryTrigger',
];

if (!existsSync(entryPath)) {
  console.error(
    '[functions:exports] functions/lib/index.js não existe. Execute npm run functions:build.'
  );
  process.exit(1);
}

const require = createRequire(import.meta.url);
let compiledFunctions;

try {
  compiledFunctions = require(entryPath);
} catch (error) {
  console.error(
    `[functions:exports] Não foi possível carregar ${pathToFileURL(entryPath).href}.`
  );
  console.error(error);
  process.exit(1);
}

const forbiddenLegacyTriggerExports = [
  'syncCommunityFeedRealtime',
  'reconcileCommunityMembershipNotifications',
  'syncCommunityProfileMembershipIndex',
  'syncCommunityHighlightCommunity',
  'syncPublicPreferenceProjection',
  'syncCommunityNotificationSummary',
];

const missingExports = requiredExports.filter(
  (exportName) => typeof compiledFunctions?.[exportName] !== 'function'
);

const leakedLegacyTriggerExports = forbiddenLegacyTriggerExports.filter(
  (exportName) => typeof compiledFunctions?.[exportName] === 'function'
);

function isFirebaseDeploymentExport(value) {
  if (typeof value !== 'function') {
    return false;
  }

  // Não leia __endpoint/__trigger aqui. Em Functions v1 alguns desses campos
  // são getters que materializam metadata e exigem GCLOUD_PROJECT. O auditor
  // só precisa saber se a marca de deployment existe; o operador "in" verifica
  // a propriedade sem executar o getter, mantendo o check independente do
  // ambiente local/CI.
  return '__endpoint' in value || '__trigger' in value;
}

const deploymentExports = Object.entries(compiledFunctions ?? {})
  .filter(([, value]) => isFirebaseDeploymentExport(value))
  .map(([exportName]) => exportName)
  .sort();

const expectedDeploymentExportSet = new Set(
  expectedDeploymentExports
);
const missingDeploymentExports = expectedDeploymentExports.filter(
  (exportName) => !deploymentExports.includes(exportName)
);
const unexpectedDeploymentExports = deploymentExports.filter(
  (exportName) => !expectedDeploymentExportSet.has(exportName)
);

if (leakedLegacyTriggerExports.length > 0) {
  console.error(
    '[functions:exports] Exports legados de trigger não podem voltar ao root:'
  );
  for (const exportName of leakedLegacyTriggerExports) {
    console.error(`- ${exportName}`);
  }
  process.exit(1);
}

if (
  missingDeploymentExports.length > 0
  || unexpectedDeploymentExports.length > 0
) {
  if (missingDeploymentExports.length > 0) {
    console.error(
      '[functions:exports] Deployment exports esperados ausentes:'
    );
    for (const exportName of missingDeploymentExports) {
      console.error(`- ${exportName}`);
    }
  }

  if (unexpectedDeploymentExports.length > 0) {
    console.error(
      '[functions:exports] Deployment exports inesperados fora da allowlist:'
    );
    for (const exportName of unexpectedDeploymentExports) {
      console.error(`- ${exportName}`);
    }
  }

  console.error(
    '[functions:exports] Atualize a allowlist somente após classificar explicitamente a mudança de superfície pública.'
  );
  process.exit(1);
}

if (missingExports.length > 0) {
  console.error('[functions:exports] Exports públicos ausentes no artefato compilado:');
  for (const exportName of missingExports) {
    console.error(`- ${exportName}`);
  }
  console.error(
    '[functions:exports] O emulador não deve iniciar com Functions desatualizadas.'
  );
  process.exit(1);
}

console.log(
  `[functions:exports] OK: ${requiredExports.join(', ')}`
);
console.log(
  `[functions:exports] Compatibilidade temporária preservada: ${temporaryCompatibilityExports.join(', ')}`
);
console.log(
  '[functions:exports] Tombstones unpublishPhoto/unpublishVideo: alvo de retirada 2026-12-31, condicionado a zero chamadas observadas.'
);

console.log(
  `[functions:exports] Deployment exports detectados: ${deploymentExports.join(', ')}`
);
console.log(
  `[functions:exports] Superfície implantável exata validada: ${deploymentExports.length} export(s).`
);
