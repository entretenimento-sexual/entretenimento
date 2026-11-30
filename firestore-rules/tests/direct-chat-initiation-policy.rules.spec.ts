import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { assertFails, assertSucceeds, initializeTestEnvironment, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const policyPath = 'platform_chat_settings/direct_chat_initiation';
const projectionPath = 'platform_chat_policy_projection/direct_chat_initiation';
const auditPath = 'platform_chat_initiation_audit/1';
const publicData = { schemaVersion: 1, revision: 1, mode: 'accepted-friendship' };
let env: RulesTestEnvironment;

describe('Firestore Rules / direct chat initiation governance', () => {
  beforeAll(async () => {
    env = await initializeTestEnvironment({
      projectId: 'demo-direct-chat-initiation-rules',
      firestore: {
        host: '127.0.0.1', port: 8180,
        rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8'),
      },
    });
  });

  beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async context => {
      const db = context.firestore();
      await Promise.all([
        setDoc(doc(db, 'users/admin'), { role: 'admin', accountStatus: 'active' }),
        setDoc(doc(db, policyPath), publicData),
        setDoc(doc(db, projectionPath), publicData),
        setDoc(doc(db, auditPath), { actorUid: 'admin', reason: 'private', revision: 1 }),
      ]);
    });
  });

  afterAll(async () => { await env.cleanup(); });

  it('allows only authenticated get of the fixed sanitized projection', async () => {
    const viewer = env.authenticatedContext('viewer').firestore();
    const anon = env.unauthenticatedContext().firestore();
    await assertSucceeds(getDoc(doc(viewer, projectionPath)));
    await assertFails(getDoc(doc(anon, projectionPath)));
    await assertFails(getDocs(collection(viewer, 'platform_chat_policy_projection')));
    await assertFails(getDoc(doc(viewer, 'platform_chat_policy_projection/other')));
  });

  it('denies direct policy and audit reads including privileged clients', async () => {
    for (const db of [env.unauthenticatedContext().firestore(),
      env.authenticatedContext('viewer').firestore(),
      env.authenticatedContext('admin', { admin: true, role: 'admin' }).firestore()]) {
      await assertFails(getDoc(doc(db, policyPath)));
      await assertFails(getDoc(doc(db, auditPath)));
      await assertFails(getDocs(collection(db, 'platform_chat_initiation_audit')));
    }
  });

  it('denies direct writes to all three surfaces even for current administrators', async () => {
    for (const db of [env.authenticatedContext('viewer').firestore(),
      env.authenticatedContext('admin', { admin: true, role: 'admin' }).firestore()]) {
      for (const path of [policyPath, projectionPath, auditPath]) {
        await assertFails(setDoc(doc(db, path), { ...publicData, mode: 'paused' }));
        await assertFails(updateDoc(doc(db, path), { mode: 'paused' }));
        await assertFails(deleteDoc(doc(db, path)));
      }
      await assertFails(setDoc(doc(db, 'platform_chat_initiation_audit/2'), { revision: 2 }));
      await assertFails(setDoc(doc(db, 'platform_chat_policy_projection/other'), publicData));
    }
  });
});
