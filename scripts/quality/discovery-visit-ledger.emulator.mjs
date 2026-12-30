import { withChrome } from './discovery-visit-chrome.mjs';
import { setTimeout as sleep } from 'node:timers/promises';
// R4.18. Isolated emulator only. Privileged contexts model a trusted service.
import { visitSimulation } from './discovery-visit-ranking.simulation.mjs';
import { exposureWindow } from './discovery-visit-exposure.simulation.mjs';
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

const sim = visitSimulation(exposureWindow);

// R4.20: one synthetic pair. Both tabs share the same active grant.
async function openTab(db, at) {
  const active = { ...actor, authorized: true, generation: base.generation,
    surface: 'recommended', visible: true, eligible: new Set([base.target]) };
  const rows = sim.pool(0.005).map(row => row.id === 10 ? { ...row, id: base.target } : row);
  const { position, grant, promoted, ordered } = await runTransaction(db, async tx => {
    const data = (await tx.get(ref(db))).data();
    assert.equal(data.authorized, true);
    assert.equal(data.generation, active.generation);
    assert.equal(data.target, base.target);
    const scope = sim.exposureLedger(active);
    if (data.last != null) scope.records.set(data.target, data.last);
    const snapshot = { ...active, entries: [[data.target, data.visited]] };
    const read = sim.readOrder(rows, snapshot, active, at, scope, sim.cooldown);
    const pages = [read(0, active), read(1, active)];
    const ordered = sim.ids(pages.flatMap(page => page.visible));
    const position = ordered.indexOf(data.target) + 1;
    const natural = sim.ids(sim.rank(rows, 'baseline', snapshot, active)).indexOf(data.target) + 1;
    const promoted = pages.some(page => sim.ids(page.promoted).includes(data.target));
    if (!position || !natural || !promoted || position >= natural)
      return { ordered, position, promoted: false, grant: null };
    let grant = data.grant;
    if (!grant || grant.session !== actor.session || grant.viewer !== actor.viewer ||
        grant.generation !== data.generation || grant.target !== data.target ||
        !Number.isSafeInteger(grant.issued) || at < grant.issued || at - grant.issued >= ttl) {
      grant = issue(at, natural, position);
      tx.update(ref(db), { grant });
    }
    return { ordered, position, promoted, grant };
  });
  let elapsed = 0, timer, receipt;
  const clock = {
    now: () => elapsed,
    after(delay, callback) {
      timer = { due: elapsed + delay, callback };
      return () => { timer = undefined; };
    },
  };
  const observer = exposureWindow(clock, () => active, id => {
    assert.equal(id, base.target);
    receipt = { id: grant.id, qualified: true };
  });
  observer.reset(active);
  const card = observer.observe(base.target, promoted);
  return {
    rows: ordered, position, grantId: grant?.id,
    show(ratio) { card.entries([{ time: elapsed, area: 100, isIntersecting: true, ratio }]); },
    advance(ms) {
      elapsed += ms;
      if (timer && elapsed >= timer.due) timer.callback();
      return receipt;
    },
    close: observer.dispose,
  };
}

async function integrated(a, b) {
  await setDoc(ref(a), base);
  const tabs = await Promise.all([openTab(a, now), openTab(b, now)]);
  assert.ok(tabs[0].grantId);
  assert.equal(tabs[0].grantId, tabs[1].grantId);
  for (const tab of tabs) {
    assert.equal(tab.position, 9);
    tab.show(0.6);
    assert.equal(tab.advance(999), undefined);
    tab.show(0.59);
    assert.equal(tab.advance(1), undefined);
    tab.show(0.6);
  }
  assert.equal((await getDocFromServer(ref(a))).data().last, undefined);
  const results = await Promise.all(tabs.map((tab, i) =>
    confirm(i ? b : a, tab.advance(1000), now + 2000)));
  assert.equal(results.filter(Boolean).length, 1);
  tabs.forEach(tab => tab.close());
  const reload = await openTab(a, now + 2001);
  assert.equal(reload.position, 11);
  assert.equal(reload.grantId, undefined);
  reload.show(1);
  assert.equal(reload.advance(1000), undefined);
  reload.close();
  assert.deepEqual((await getDocFromServer(ref(a))).data(),
    { ...base, last: now + 2000, grant: null });
  console.log('R4.20 two tabs, one confirmation, reload position', reload.position);
}

// R4.21: Chrome receives only synthetic rows and the opaque grant ID.
function mountOrder(windowFactory, rows, target, grantId) {
  document.body.replaceChildren();
  for (const id of rows) {
    const card = document.createElement('div');
    card.textContent = String(id);
    card.style.height = '20px';
    document.body.append(card);
  }
  const index = rows.indexOf(target);
  const card = document.body.children[index];
  card.scrollIntoView({ block: 'center' });
  let active;
  const clock = {
    now: () => performance.now(),
    after(ms, fn) {
      const started = performance.now();
      window.counting = true;
      const timer = setTimeout(fn, ms);
      return () => {
        clearTimeout(timer);
        window.counting = false;
        window.durations.push(performance.now() - started);
      };
    },
  };
  window.receipts = [];
  window.durations = [];
  window.counting = false;
  const observer = windowFactory(clock, () => active, () => {
    if (!document.hidden) window.receipts.push({ id: grantId, qualified: true });
  });
  let io;
  function reset() {
    io?.disconnect();
    active = { visible: !document.hidden, authorized: true,
      surface: 'recommended', eligible: new Set([target]) };
    observer.reset(active);
    const handle = observer.observe(target, !!grantId);
    io = new IntersectionObserver(entries => handle.entries(entries.map(e => ({
      time: e.time, ratio: e.intersectionRatio, isIntersecting: e.isIntersecting,
      area: e.intersectionRect.width * e.intersectionRect.height,
    }))), { threshold: [0, 0.6] });
    io.observe(card);
  }
  document.addEventListener('visibilitychange', reset);
  reset();
  return index + 1;
}

async function realTabs(a, b) {
  await withChrome(async (send, version) => {
    const start = performance.now();
    const at = () => now + Math.floor(performance.now() - start);
    await setDoc(ref(a), base);
    async function tab() {
      const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
      const command = (method, params = {}) => send(method, params, sessionId);
      async function read(expression) {
        const result = await command('Runtime.evaluate', { expression, returnByValue: true });
        if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
        return result.result.value;
      }
      async function wait(expression) {
        for (let i = 0; i < 120; i++) {
          if (await read(expression)) return;
          await sleep(50);
        }
        throw new Error('Chrome timeout: ' + expression);
      }
      async function mount(order) {
        const args = [order.rows, base.target, order.grantId ?? null].map(x => JSON.stringify(x));
        const pos = await read('(' + mountOrder + ')(' + exposureWindow + ',' + args.join(',') + ')');
        order.close();
        return pos;
      }
      return { command, read, wait, mount };
    }
    const first = await tab(), second = await tab();
    await second.command('Page.bringToFront');
    await first.wait('document.hidden');
    await second.wait('!document.hidden');
    const one = await openTab(a, at()), two = await openTab(b, at());
    assert.ok(one.grantId);
    assert.equal(one.grantId, two.grantId);
    assert.equal(await first.mount(one), 9);
    assert.equal(await second.mount(two), 9);
    await second.wait('window.receipts.length === 1');
    assert.deepEqual(await first.read('window.receipts'), []);
    const saved = at();
    assert.equal(await confirm(b, await second.read('window.receipts[0]'), saved), true);
    await first.command('Page.bringToFront');
    await second.wait('document.hidden');
    await first.wait('window.receipts.length === 1');
    assert.equal(await confirm(a, await first.read('window.receipts[0]'), at()), false);
    await first.command('Page.reload');
    await first.wait('document.readyState === "complete" && !window.receipts && !document.hidden');
    assert.equal(await first.mount(await openTab(a, at())), 11);
    await sleep(1300);
    assert.deepEqual(await first.read('window.receipts'), []);
    assert.deepEqual((await getDocFromServer(ref(b))).data(), { ...base, last: saved, grant: null });
    console.log('R4.21', version, 'hidden 0, accepted 1, replay rejected, reload 11');

    // R4.22: revoke while the real observer is counting. A stale document
    // may still emit, so the trusted transaction must reject its receipt.
    async function reload() {
      await first.command('Page.reload');
      await first.wait('document.readyState === "complete" && !window.receipts && !document.hidden');
    }
    await reload();
    await setDoc(ref(a), base);
    const stale = await openTab(a, at());
    assert.equal(await first.mount(stale), 9);
    await first.wait('window.counting && !window.receipts.length');
    await setDoc(ref(b), { authorized: false, grant: null }, { merge: true });
    assert.deepEqual(await first.read('window.receipts'), []);
    await first.wait('window.receipts.length === 1');
    const old = await first.read('window.receipts[0]');
    assert.equal(await confirm(a, old, at()), false);
    assert.deepEqual((await getDocFromServer(ref(b))).data(),
      { ...base, authorized: false, grant: null });

    await reload();
    await setDoc(ref(b), { authorized: true }, { merge: true });
    const fresh = await openTab(a, at());
    assert.notEqual(fresh.grantId, stale.grantId);
    assert.equal(await confirm(b, old, at()), false);
    assert.equal(await first.mount(fresh), 9);
    await first.wait('window.counting && !window.receipts.length');
    await sleep(300);
    await second.command('Page.bringToFront');
    await first.wait('document.hidden && !window.counting');
    await sleep(1100);
    assert.deepEqual(await first.read('window.receipts'), []);
    assert.equal((await getDocFromServer(ref(b))).data().last, undefined);
    await first.command('Page.bringToFront');
    await first.wait('window.receipts.length === 1');
    const durations = await first.read('window.durations');
    assert.equal(durations.length, 2);
    assert.ok(durations[0] < 1000 && durations[1] >= 999, JSON.stringify(durations));
    const resumed = at();
    assert.equal(await confirm(a, await first.read('window.receipts[0]'), resumed), true);
    assert.deepEqual((await getDocFromServer(ref(b))).data(),
      { ...base, last: resumed, grant: null });
    console.log('R4.22 revoked and stale rejected, resumed once, ms', durations);
  });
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
      await integrated(a, b);
      await realTabs(a, b);
    });
  });
} finally {
  await env.cleanup();
}