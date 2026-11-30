import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  doc,
  deleteDoc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  it,
} from 'vitest';

const PROJECT_ID = 'demo-entretenimento-rules';
const FIRESTORE_HOST = '127.0.0.1';
const FIRESTORE_PORT = 8180;
const VIEWER_UID = 'friend-request-viewer';
const TARGET_UID = 'friend-request-target';

let testEnv: RulesTestEnvironment;

async function seed(): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();

    await Promise.all([
      setDoc(doc(db, 'users', VIEWER_UID), {
        uid: VIEWER_UID,
        accountStatus: 'active',
        profileCompleted: true,
        suspended: false,
        acceptedTerms: {
          accepted: true,
          version: 'v3',
          termsDocumentVersion: '2026-09-29.1',
          privacyNoticeVersion: '2026-09-29.1',
          acknowledgedPrivacyNotice: true,
        },
        initialAdultConsentRequired: false,
        adultConsent: { accepted: true, version: 'v1' },
        ageReverification: { status: 'NONE' },
      }),
      setDoc(doc(db, 'age_eligibility_records', VIEWER_UID), {
        uid: VIEWER_UID,
        status: 'VERIFIED_ADULT',
        policyVersion: 1,
        source: 'AGE_REVERIFICATION',
        method: 'MANUAL_REVIEW',
        verifiedAt: new Date(Date.now() - 1_000),
        expiresAt: null,
      }),
      setDoc(doc(db, 'friendRequests', 'request-1'), {
        requesterUid: TARGET_UID,
        targetUid: VIEWER_UID,
        status: 'pending',
        message: 'Olá',
        createdAt: new Date(),
        updatedAt: new Date(),
      }),
    ]);
  });
}

describe('Firestore Rules / friend request read boundary', () => {
  beforeAll(async () => {
    const rules = readFileSync(
      resolve(process.cwd(), 'firestore.rules'),
      'utf8'
    );

    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        host: FIRESTORE_HOST,
        port: FIRESTORE_PORT,
        rules,
      },
    });
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await seed();
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  it('mantém as revisões privadas e exclusivamente backend-only', async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), 'users', VIEWER_UID), {
        pendingFriendRequestsInboundRevision: 1,
        pendingFriendRequestsOutboundRevision: 2,
      }, { merge: true });
    });
    const owner = testEnv.authenticatedContext(VIEWER_UID).firestore();
    const other = testEnv.authenticatedContext(TARGET_UID).firestore();
    const ref = doc(owner, 'users', VIEWER_UID);
    await assertSucceeds(getDoc(ref));
    await assertFails(getDoc(doc(other, 'users', VIEWER_UID)));
    await assertFails(setDoc(ref, { pendingFriendRequestsInboundRevision: 99 }, { merge: true }));
    await assertFails(setDoc(ref, { pendingFriendRequestsOutboundRevision: 99 }, { merge: true }));
  });

  it('nega leitura e escrita de comprovantes inclusive aos participantes e administradores', async () => {
    await testEnv.withSecurityRulesDisabled(async context => {
      await setDoc(doc(context.firestore(), 'friendship_command_receipts', 'receipt-1'), {
        status: 'pending',
        requestId: 'request-1',
      });
    });
    const contexts = [
      testEnv.authenticatedContext(VIEWER_UID),
      testEnv.authenticatedContext(TARGET_UID),
      testEnv.authenticatedContext('receipt-admin', { admin: true }),
      testEnv.unauthenticatedContext(),
    ];
    for (const context of contexts) {
      const db = context.firestore();
      const ref = doc(db, 'friendship_command_receipts', 'receipt-1');
      await assertFails(getDoc(ref));
      await assertFails(getDocs(collection(db, 'friendship_command_receipts')));
      await assertFails(setDoc(ref, { status: 'accepted' }, { merge: true }));
      await assertFails(setDoc(doc(db, 'friendship_command_receipts', 'new'), { status: 'pending' }));
      await assertFails(deleteDoc(ref));
    }
  });

  it('permite get participante e bloqueia qualquer listagem client-side', async () => {
    const db = testEnv.authenticatedContext(VIEWER_UID).firestore();

    await assertSucceeds(
      getDoc(doc(db, 'friendRequests', 'request-1'))
    );

    await assertFails(
      getDocs(
        query(
          collection(db, 'friendRequests'),
          where('targetUid', '==', VIEWER_UID),
          where('status', '==', 'pending')
        )
      )
    );

    await assertFails(getDocs(collection(db, 'friendRequests')));
  });
});
