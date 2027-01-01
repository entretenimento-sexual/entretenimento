// functions/src/index.ts
import { ROUTING_DEMO_PROJECT, routingEmulatorCommands } from './payments/application/manage-routing.emulator';
import { db } from './firebaseApp';
import { creditEmulatorTriggers } from './scoring/profile/author-credit-queue';
import { onUserCreate } from './auth/onUserCreate';
import { recoverRegistrationSeed } from './auth/recoverRegistrationSeed';
import {
  registerPushDevice,
  unregisterPushDevice,
} from './notifications/push-device-registry';
import { sendNotification } from './notifications/sendNotification';
import {
  markAllNotificationsRead,
  markNotificationRead,
} from './notifications/read-status';
import { clearStalePresence } from './presence/clearStalePresence';
import { onUserCreateIndexNickname } from './public_index/onUserCreateIndexNickname';

export {
  onUserCreate,
  recoverRegistrationSeed,
  sendNotification,
  registerPushDevice,
  unregisterPushDevice,
  markNotificationRead,
  markAllNotificationsRead,
  onUserCreateIndexNickname,
  clearStalePresence,
};
export {
  getCommunityOwnershipCandidatesPage,
} from './community/get-community-ownership-candidates-page.handler';
export {
  reconcileCommunityMemberCounts,
} from './community/reconcile-community-member-counts.handler';
export * from './payments';
export * from './business-official';
export * from './community-boost';
export * from './promotion-boost';
export * from './account_lifecycle';
export * from './chat';
export * from './community';
export {
  issueEventAuthority,
  revokeEventAuthority,
} from './authority/event-authority.handler';
export * from './compliance';
export * from './discovery';
export * from './friendship';
export * from './media';
export * from './subscriber-experiences';

export {
  getMyProfileIdentityChange,
  requestProfileIdentityChange,
  reviewProfileIdentityChange,
} from './identity/profile-identity-change.handler';

export { getProfileIdentityReviewQueue } from './identity/get-profile-identity-review-queue.handler';
export {
  reserveRegistrationNickname,
  completeRegistrationProfile,
  updateProfileOrientation,
} from './registration/registration-profile-authority.handler';
export { blockDirectAuthRegistration } from './registration/registration-auth-admission.handler';
export { getRegistrationNicknameAvailability } from './registration/get-registration-nickname-availability.handler';
export { sweepIncompleteRegistrations } from './registration/registration-abandonment.schedule';
export { onRegistrationEmailVerificationChanged } from './registration/registration-auth-progress.handler';
export {
  inspectEmailLinkRegistration,
  prepareEmailLinkRegistration,
  stageEmailLinkRegistration,
  getEmailLinkRegistrationState,
} from './registration/email-link-preview.handler';

export { getAdminUsersPage } from './admin-users/get-admin-users-page.handler';
export { getAdminUserOverview } from './admin-users/get-admin-user-overview.handler';
export { getAdminUserDetail } from './admin-users/get-admin-user-detail.handler';

// R1.6.16. Register only when discovering the local media demo project.
if (process.env.GCLOUD_PROJECT === 'demo-entretenimento-media-e2e') {
  Object.assign(exports, creditEmulatorTriggers(db));
}

// Discovery only for the isolated demo. Runtime checks also require local Auth and Firestore.
if (process.env.GCLOUD_PROJECT === ROUTING_DEMO_PROJECT) {
  Object.assign(exports, routingEmulatorCommands());
}
