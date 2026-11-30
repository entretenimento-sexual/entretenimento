import { onCall } from 'firebase-functions/v2/https';
import {
  assertPlatformAdministrator,
  assertRecentAuthentication,
} from '../../../account_lifecycle/_shared';
import { FUNCTIONS_REGION } from '../../../config/functions-region';
import { db } from '../../../firebaseApp';
import { assertCallableAppCheck } from '../../../shared/security/callable-app-check';
import { parseDirectChatInitiationChange } from '../domain/direct-chat-initiation-settings.policy';
import {
  projectDirectChatInitiationSettings,
  readDirectChatInitiationSettings,
  stageDirectChatInitiationChange,
} from './direct-chat-initiation-settings.firestore';

export const getAdminDirectChatInitiationSettings = onCall<unknown>(
  { region: FUNCTIONS_REGION },
  async (request) => {
    assertCallableAppCheck(request.app);
    return db.runTransaction(async transaction => {
      await assertPlatformAdministrator(request.auth?.uid, transaction);
      return projectDirectChatInitiationSettings(await readDirectChatInitiationSettings(transaction));
    });
  }
);

export const updateAdminDirectChatInitiationSettings = onCall<unknown>(
  { region: FUNCTIONS_REGION },
  async (request) => {
    assertCallableAppCheck(request.app);
    const change = parseDirectChatInitiationChange(request.data);
    return db.runTransaction(async transaction => {
      const actorUid = await assertPlatformAdministrator(request.auth?.uid, transaction);
      assertRecentAuthentication(request.auth?.token);
      const stored = await readDirectChatInitiationSettings(transaction);
      return stageDirectChatInitiationChange(transaction, stored, change, actorUid);
    });
  }
);
