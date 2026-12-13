import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc,
  setDoc,
  updateDoc,
  deleteField,
  getDoc,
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
const USER_UID = 'compliance-user';

let testEnv: RulesTestEnvironment;

function authenticatedDb() {
  return testEnv.authenticatedContext(USER_UID, {
    email: 'compliance@example.test',
    email_verified: true,
  }).firestore();
}

function validUserSeed(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    uid: USER_UID,
    email: 'compliance@example.test',
    role: 'free',
    tier: 'free',
    emailVerified: true,
    isSubscriber: false,
    subscriptionStatus: 'inactive',
    accountStatus: 'active',
    profileCompleted: false,
    registrationFlowVersion: 'v2',
    registrationCompletedAt: null,
    acceptedTerms: {
      accepted: false,
      date: null,
    },
    roles: ['user'],
    permissions: [],
    entitlements: [],
    suspended: false,
    accountLocked: false,
    publicVisibility: 'visible',
    interactionBlocked: false,
    loginAllowed: true,
    ...overrides,
  };
}

async function seedUserAsAdmin(): Promise<void> {
  await testEnv.withSecurityRulesDisabled(async (context) => {
    await setDoc(
      doc(context.firestore(), 'users', USER_UID),
      validUserSeed({
        // Conta preexistente: dados históricos são legíveis e imutáveis.
        initialAdultConsentRequired: true,
        adultConsent: { accepted: false, version: 'v1' },
      })
    );
  });
}

describe('Firestore Rules / users compliance', () => {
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
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  it('nega a criação de conta pelo cliente mesmo sem marcador de consentimento legado', async () => {
    const db = authenticatedDb();

    await assertFails(
      setDoc(doc(db, 'users', USER_UID), validUserSeed())
    );
  });

  it.each([true, false])(
    'nega criação de conta nova com marcador adulto legado igual a %s',
    async (legacyValue) => {
      const db = authenticatedDb();
      await assertFails(setDoc(doc(db, 'users', USER_UID), validUserSeed({
        initialAdultConsentRequired: legacyValue,
      })));
    }
  );

  it('nega criação com projeção ageEligibility controlada pelo cliente', async () => {
    const db = authenticatedDb();

    await assertFails(
      setDoc(
        doc(db, 'users', USER_UID),
        validUserSeed({
          ageEligibility: {
            status: 'VERIFIED_ADULT',
            policyVersion: 1,
          },
        })
      )
    );
  });

  it('nega criação com ageVerification legado controlado pelo cliente', async () => {
    const db = authenticatedDb();

    await assertFails(
      setDoc(
        doc(db, 'users', USER_UID),
        validUserSeed({
          ageVerification: {
            declaredBirthDate: '1990-01-01',
            declaredAdult: true,
            status: 'verified-adult',
            checkedAt: Date.now(),
          },
        })
      )
    );
  });

  it('nega criação com estado de revalidação controlado pelo cliente', async () => {
    const db = authenticatedDb();

    await assertFails(
      setDoc(
        doc(db, 'users', USER_UID),
        validUserSeed({
          ageReverification: {
            status: 'VERIFIED',
          },
        })
      )
    );
  });

  it('nega aceite jurídico direto pelo titular, inclusive atualização parcial e remoção', async () => {
    await seedUserAsAdmin();
    const ref = doc(authenticatedDb(), 'users', USER_UID);
    await assertFails(updateDoc(ref, { acceptedTerms: {
      accepted: true, version: 'v3', termsDocumentVersion: '2026-09-29.1',
      privacyNoticeVersion: '2026-09-29.1', acknowledgedPrivacyNotice: true,
      date: Date.now(),
    } }));
    await assertFails(updateDoc(ref, { 'acceptedTerms.accepted': true }));
    await assertFails(updateDoc(ref, { acceptedTerms: deleteField() }));
  });

  it('nega alteração cliente-side do legado, marcador e revalidação', async () => {
    await seedUserAsAdmin();
    const db = authenticatedDb();

    await assertFails(
      updateDoc(doc(db, 'users', USER_UID), {
        ageEligibility: {
          status: 'VERIFIED_ADULT',
          policyVersion: 1,
        },
      })
    );

    await assertFails(
      updateDoc(doc(db, 'users', USER_UID), {
        ageVerification: {
          declaredBirthDate: '1990-01-01',
          declaredAdult: true,
          status: 'verified-adult',
          checkedAt: Date.now(),
        },
      })
    );

    await assertFails(
      updateDoc(doc(db, 'users', USER_UID), {
        initialAdultConsentRequired: false,
      })
    );

    await assertFails(
      updateDoc(doc(db, 'users', USER_UID), {
        adultConsent: { accepted: true, version: 'v1' },
      })
    );

    await assertFails(
      updateDoc(doc(db, 'users', USER_UID), {
        ageReverification: {
          status: 'VERIFIED',
        },
      })
    );
  });

  it('permite editar um campo comum na conta nova sem o marcador', async () => {
    const db = authenticatedDb();
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), 'users', USER_UID), validUserSeed({
        registrationFlowVersion: 'v3-private-by-default',
        publicVisibility: 'hidden',
        interactionBlocked: true,
      }));
    });
    await assertSucceeds(updateDoc(doc(db, 'users', USER_UID), {
      descricao: 'Descrição permitida após bootstrap privado.',
    }));
  });

  it('protege a finalidade privada da conta contra criação, alteração e exclusão pelo cliente', async () => {
    await seedUserAsAdmin();
    const own = doc(authenticatedDb(), 'users', USER_UID);
    await assertFails(updateDoc(own, { accountPurpose: 'technical' }));
    await testEnv.withSecurityRulesDisabled(async context => {
      await updateDoc(doc(context.firestore(), 'users', USER_UID), { accountPurpose: 'technical' });
    });
    await assertFails(updateDoc(own, { accountPurpose: 'social' }));
    await assertFails(updateDoc(own, { accountPurpose: deleteField() }));
    await assertSucceeds(updateDoc(own, { descricao: 'Descrição permitida' }));
  });

  it('protege a revisão privada de amizades contra criação, alteração e exclusão pelo cliente', async () => {
    await seedUserAsAdmin();
    const own = doc(authenticatedDb(), 'users', USER_UID);
    await assertFails(updateDoc(own, { friendshipMembershipRevision: 1 }));
    await testEnv.withSecurityRulesDisabled(async context => {
      await updateDoc(doc(context.firestore(), 'users', USER_UID), { friendshipMembershipRevision: 2 });
    });
    await assertSucceeds(getDoc(own));
    await assertFails(updateDoc(own, { friendshipMembershipRevision: 3 }));
    await assertFails(updateDoc(own, { friendshipMembershipRevision: deleteField() }));
    const stranger = testEnv.authenticatedContext('stranger', { email_verified: true }).firestore();
    await assertFails(getDoc(doc(stranger, 'users', USER_UID)));
  });

  it('protege a propriedade de suspensão etária contra alterações do titular', async () => {
    await seedUserAsAdmin();
    const own = doc(authenticatedDb(), 'users', USER_UID);
    await assertFails(updateDoc(own, { ageReverificationSuspensionCaseId: 'fake-case' }));
    await testEnv.withSecurityRulesDisabled(async context => {
      await updateDoc(doc(context.firestore(), 'users', USER_UID), {
        ageReverificationSuspensionCaseId: 'backend-case',
      });
    });
    await assertFails(updateDoc(own, { ageReverificationSuspensionCaseId: 'another-case' }));
    await assertFails(updateDoc(own, { ageReverificationSuspensionCaseId: deleteField() }));
    await assertSucceeds(updateDoc(own, { descricao: 'Atualização ordinária' }));
  });

  it('preserva atualização de campo comum do próprio perfil', async () => {
    await seedUserAsAdmin();
    const db = authenticatedDb();

    await assertSucceeds(
      updateDoc(doc(db, 'users', USER_UID), {
        descricao: 'Descrição atualizada pelo usuário.',
      })
    );
  });
});
