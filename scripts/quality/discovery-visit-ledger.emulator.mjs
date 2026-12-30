// R4.18. Isolated emulator only. Privileged contexts model a trusted service.
import assert from 'node:assert/strict';
import { initializeTestEnvironment, assertFails } from '@firebase/rules-unit-testing';
import { doc, getDocFromServer, runTransaction, setDoc } from 'firebase/firestore';

const projectId = 'demo-discovery-ledger';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
assert.equal(process.env.GCLOUD_PROJECT, projectId);
const env = await initializeTestEnvironment({ projectId, host: '127.0.0.1', port: 8080 });
const ref = db => doc(db, 'syntheticVisitLedgers', 'alice');
const day = 86400000;
const now = Date.UTC(2026, 11, 30);
const base = { authorized: true, generation: 1, target: 'bob', visited: now };
// R4.19: only the synthetic service may issue from a frozen ranking.
const ttl = 5 * 60_000;
const actor = { viewer: 'alice', session: 'session-a' };
function issue(issued, natural = 11, shown = 9) {
  if (shown >= natural) return null;
  return { ...actor, target: base.target, generation: base.generation,
    id: crypto.randomUUID(), issued };
}
const initial = { ...base, grant: issue(now) };
const proof = { id: initial.grant.id, qualified: true };
const cost = { reads: 0, commits: 0 };

async function confirm(db, evidence, at, afterRead = async () => {}, principal = actor) {
  if (evidence?.qualified !== true || typeof evidence.id !== 'string' ||
      Object.keys(evidence).length !== 2 || !Number.isSafeInteger(at)) return false;
  const accepted = await runTransaction(db, async tx => {
    const data = (await tx.get(ref(db))).data();
    cost.reads++;
    await afterRead();
    const grant = data?.grant;
    if (!grant || grant.id !== evidence.id || grant.viewer !== principal.viewer ||
        grant.session !== principal.session || !Number.isSafeInteger(grant.issued) ||
        at < grant.issued || at - grant.issued >= ttl ||
        data.authorized !== true || data.generation !== grant.generation ||
        data.target !== grant.target || !Number.isFinite(data.visited) ||
        data.visited > at || at - data.visited >= day ||
        (data.last != null && at - data.last < day)) return false;
    tx.update(ref(db), { last: at, grant: null });
    return true;
  }, { maxAttempts: 3 });
  if (accepted) cost.commits++;
  return accepted;
}

try {
  await env.withSecurityRulesDisabled(async first => {
    const a = first.firestore();
    await setDoc(ref(a), initial);
    for (const client of [env.unauthenticatedContext(), env.authenticatedContext('alice'),
      env.authenticatedContext('mallory')]) {
      const entry = ref(client.firestore());
      await assertFails(getDocFromServer(entry));
      await assertFails(setDoc(entry, { last: now }));
    }
    await env.withSecurityRulesDisabled(async second => {
      const b = second.firestore();
      // Both clients must read the same version before either can commit.
      const gate = Promise.withResolvers();
      let arrivals = 0;
      const meet = async () => {
        if (++arrivals === 2) gate.resolve();
        await gate.promise;
      };
      const results = await Promise.all([confirm(a, proof, now, meet), confirm(b, proof, now, meet)]);
      assert.equal(results.filter(Boolean).length, 1);
      assert.equal(cost.commits, 1);
      assert.ok(cost.reads >= 3);
      console.log('R4.19 race', JSON.stringify(cost));
      const state = async () => (await getDocFromServer(ref(a))).data();
      assert.deepEqual(await state(), { ...initial, last: now, grant: null });
      assert.equal(await confirm(a, proof, now), false);
      const fresh = issue(now + day - 1);
      const next = { ...proof, id: fresh.id };
      await setDoc(ref(b), { visited: now + 1, grant: fresh }, { merge: true });
      assert.equal(await confirm(a, next, now + day - 1), false);
      assert.equal((await state()).last, now);
      assert.equal(await confirm(a, proof, now + day), false);
      assert.equal(await confirm(a, next, now + day), true);
      assert.equal((await state()).last, now + day);

      for (const change of [{ authorized: false }, { generation: 2 }, { target: null }, { grant: issue(now) }]) {
        await setDoc(ref(a), initial);
        let changed = false;
        const accepted = await confirm(a, proof, now, async () => {
          if (changed) return;
          changed = true;
          await setDoc(ref(b), change, { merge: true });
        });
        assert.equal(accepted, false);
        assert.deepEqual(await state(), { ...initial, ...change });
      }
      await setDoc(ref(a), initial);
      for (const patch of [{ viewer: 'eve' }, { target: 'eve' }, { promoted: false },
        { qualified: false }, { generation: 0 }])
        assert.equal(await confirm(a, { ...proof, ...patch }, now), false);
      assert.equal(await confirm(a, proof, now + day), false);
      assert.deepEqual(await state(), initial);
      assert.equal(await confirm(a, { ...proof, id: crypto.randomUUID() }, now), false);
      for (const patch of [{ viewer: 'eve' }, { session: 'expired' }])
        assert.equal(await confirm(a, proof, now, undefined, { ...actor, ...patch }), false);
      assert.equal(await confirm(a, proof, now + ttl), false);
      assert.deepEqual(await state(), initial);
      await setDoc(ref(a), { ...base, grant: issue(now, 11, 11) });
      assert.equal(await confirm(a, proof, now), false);
      const late = issue(now + day);
      await setDoc(ref(a), { ...base, grant: late });
      assert.equal(await confirm(a, { ...proof, id: late.id }, now + day), false);
      const future = issue(now + 1);
      await setDoc(ref(a), { ...base, grant: future });
      const receipt = { ...proof, id: future.id };
      assert.equal(await confirm(a, receipt, now), false);
      assert.equal(await confirm(a, receipt, now + ttl), true);
      assert.deepEqual(await state(), { ...base, last: now + ttl, grant: null });
      console.log('R4.19 complete', JSON.stringify(cost));
    });
  });
} finally {
  await env.cleanup();
}