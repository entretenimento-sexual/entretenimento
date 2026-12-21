import assert from 'node:assert/strict';
import test from 'node:test';

// R1.6.32-33: test-only, OBSERVE_ONLY. Each input is a complete, authorized
// projection transition supplied by the media producer, not a new authority.
// No Firebase reads/writes, runtime consumers, public identifiers or weights.
type Target = { kind: 'photo' | 'video'; id: string };
type MediaRevision = Target & { assetVersion: number; revision: number; eligible: boolean };
type ViewerEvidence = Target & { assetVersion: number; revision: number; viewer: string; authorized: boolean };
type Stored = MediaRevision & { viewers: Set<string>; orderedViewers: string[] };
type Work = { status: 'applied' | 'replay' | 'stale' | 'rejected' | 'pending' | 'blocked'; touched: number };
type PageWork = Work & { nextCursor: number };
type Transition = { input: MediaRevision; cursor: number; delta: 1 | -1 };
const PAGE_SIZE = 128;

function createReachShadow(owner: string) {
  const media = new Map<string, Stored>();
  const eligibleByViewer = new Map<string, number>();
  const historical = new Set<string>();
  const pending = new Map<string, Transition>();
  let eligibleMediaLinks = 0;

  const key = ({ kind, id }: Target) => kind + '/' + id;
  const validTarget = ({ kind, id }: Target) =>
    (kind === 'photo' || kind === 'video') && typeof id === 'string' &&
    id.length > 0 && !id.includes('/');
  const validRevision = (value: number) => Number.isSafeInteger(value) && value > 0;
  const result = (status: Work['status'], touched = 0): Work => ({ status, touched });

  function applyLink(viewer: string, delta: 1 | -1) {
    const prior = eligibleByViewer.get(viewer) ?? 0;
    const next = prior + delta;
    assert.ok(next >= 0, 'Unmatched eligible link');
    if (next) eligibleByViewer.set(viewer, next);
    else eligibleByViewer.delete(viewer);
    eligibleMediaLinks += delta;
    assert.ok(eligibleMediaLinks >= 0);
  }

  function beginMedia(input: MediaRevision): Work {
    if (!validTarget(input) || !validRevision(input.assetVersion) ||
        !validRevision(input.revision) || typeof input.eligible !== 'boolean') {
      throw new Error('Invalid media revision');
    }
    const id = key(input);
    const previous = media.get(id);
    const active = pending.get(id);
    if (!previous) {
      media.set(id, { ...input, viewers: new Set(), orderedViewers: [] });
      return result('applied');
    }
    if (active) {
      if (input.revision < active.input.revision) return result('stale');
      if (input.revision > active.input.revision) return result('blocked');
      if (input.assetVersion !== active.input.assetVersion || input.eligible !== active.input.eligible) {
        throw new Error('Conflicting media revision');
      }
      return result('replay');
    }
    if (input.revision < previous.revision) return result('stale');
    if (input.revision === previous.revision) {
      if (input.assetVersion !== previous.assetVersion || input.eligible !== previous.eligible) {
        throw new Error('Conflicting media revision');
      }
      return result('replay');
    }
    if (input.assetVersion < previous.assetVersion) throw new Error('Regressive asset version');

    const replaced = input.assetVersion !== previous.assetVersion;
    const delta = previous.eligible && (replaced || !input.eligible) ? -1 :
      !previous.eligible && input.eligible && !replaced ? 1 : 0;
    if (delta && previous.orderedViewers.length) {
      pending.set(id, { input: { ...input }, cursor: 0, delta });
      return result('pending');
    }
    finishMedia(id, previous, input);
    return result('applied');
  }

  function finishMedia(id: string, previous: Stored, input: MediaRevision) {
    // A replacement never imports viewers from a former version.
    const replaced = input.assetVersion !== previous.assetVersion;
    media.set(id, {
      ...input,
      viewers: replaced ? new Set<string>() : previous.viewers,
      orderedViewers: replaced ? [] : previous.orderedViewers,
    });
    pending.delete(id);
  }

  function advanceMedia(input: MediaRevision, cursor: number): PageWork {
    if (!validTarget(input) || !validRevision(input.assetVersion) || !validRevision(input.revision) ||
        typeof input.eligible !== 'boolean' || !Number.isSafeInteger(cursor) || cursor < 0) {
      return { status: 'rejected', touched: 0, nextCursor: 0 };
    }
    const id = key(input);
    const active = pending.get(id);
    const previous = media.get(id);
    const page = (status: Work['status'], nextCursor = 0, touched = 0): PageWork =>
      ({ status, touched, nextCursor });
    if (!active || !previous) {
      return page(previous?.revision === input.revision && previous.assetVersion === input.assetVersion &&
        previous.eligible === input.eligible ? 'replay' : 'stale');
    }
    if (input.revision !== active.input.revision || input.assetVersion !== active.input.assetVersion ||
        input.eligible !== active.input.eligible) return page('stale');
    if (cursor > active.cursor) return page('rejected');
    // Repeating a committed page after losing its acknowledgement resumes at the stored cursor.
    if (cursor < active.cursor) return page('replay', active.cursor);

    const end = Math.min(cursor + PAGE_SIZE, previous.orderedViewers.length);
    for (let index = cursor; index < end; index++) {
      applyLink(previous.orderedViewers[index], active.delta);
    }
    active.cursor = end;
    if (end === previous.orderedViewers.length) {
      finishMedia(id, previous, active.input);
      return page('applied', end, end - cursor);
    }
    return page('pending', end, end - cursor);
  }

  // Synchronous test convenience; the actual transition is always bounded by PAGE_SIZE per advance.
  function applyMedia(input: MediaRevision): Work {
    const start = beginMedia(input);
    if (start.status !== 'pending') return start;
    let page = advanceMedia(input, 0);
    let touched = page.touched;
    while (page.status === 'pending') {
      page = advanceMedia(input, page.nextCursor);
      touched += page.touched;
    }
    assert.equal(page.status, 'applied');
    return result('applied', touched);
  }

  function observeView(input: ViewerEvidence): Work {
    if (!validTarget(input) || !validRevision(input.assetVersion) || !validRevision(input.revision) ||
        input.authorized !== true || typeof input.viewer !== 'string' ||
        !input.viewer.trim() || input.viewer === owner) return result('rejected');
    const target = media.get(key(input));
    if (pending.has(key(input))) return result('blocked');
    if (!target || !target.eligible || target.assetVersion !== input.assetVersion ||
        target.revision !== input.revision) return result('stale');
    if (target.viewers.has(input.viewer)) return result('replay');

    target.viewers.add(input.viewer);
    target.orderedViewers.push(input.viewer);
    historical.add(input.viewer);
    applyLink(input.viewer, 1);
    return result('applied', 1);
  }

  return {
    applyMedia, beginMedia, advanceMedia, observeView,
    // Fail closed until all target transitions finish; partial counts are never a projection.
    project: () => {
      if (pending.size) throw new Error('Reach transition pending');
      return {
        mode: 'OBSERVE_ONLY' as const,
        historicalUnique: historical.size,
        eligibleUnique: eligibleByViewer.size,
        eligibleMediaLinks,
      };
    },
  };
}

const photo = { kind: 'photo', id: 'shared-id' } as const;
const second = { kind: 'photo', id: 'second' } as const;
const video = { kind: 'video', id: 'shared-id' } as const;
const rev = (target: Target, revision = 1, eligible = true, assetVersion = 1): MediaRevision =>
  ({ ...target, revision, eligible, assetVersion });
const view = (target: Target, viewer: string, revision = 1, assetVersion = 1): ViewerEvidence =>
  ({ ...target, viewer, revision, assetVersion, authorized: true });
const counts = (historicalUnique: number, eligibleUnique: number, eligibleMediaLinks: number) =>
  ({ mode: 'OBSERVE_ONLY' as const, historicalUnique, eligibleUnique, eligibleMediaLinks });

test('R1.6.32 incrementally reproduces the certified three-media eligibility sequence', () => {
  const model = createReachShadow('owner');
  for (const target of [photo, second, video]) model.applyMedia(rev(target));
  for (const [target, viewers] of [
    [photo, ['shared', 'photoOnly']], [second, ['shared', 'secondOnly']], [video, ['shared', 'videoOnly']],
  ] as const) {
    for (const viewer of viewers) {
      assert.deepEqual(model.observeView(view(target, viewer)), { status: 'applied', touched: 1 });
    }
  }
  assert.deepEqual(model.project(), counts(4, 4, 6));
  assert.deepEqual(model.applyMedia(rev(photo, 2, false)), { status: 'applied', touched: 2 });
  assert.deepEqual(model.project(), counts(4, 3, 4));
  model.applyMedia(rev(second, 2, false));
  assert.deepEqual(model.project(), counts(4, 2, 2));
  model.applyMedia(rev(video, 2, false));
  assert.deepEqual(model.project(), counts(4, 0, 0));
  model.applyMedia(rev(video, 3));
  assert.deepEqual(model.project(), counts(4, 2, 2));
  model.applyMedia(rev(photo, 3));
  assert.deepEqual(model.project(), counts(4, 3, 4));
  model.applyMedia(rev(second, 3));
  assert.deepEqual(model.project(), counts(4, 4, 6));
  assert.deepEqual(model.applyMedia(rev(second, 3)), { status: 'replay', touched: 0 });
  assert.deepEqual(model.observeView(view(second, 'shared', 3)), { status: 'replay', touched: 0 });
  assert.deepEqual(model.project(), counts(4, 4, 6));
});

test('R1.6.32 ignores replays, unqualified views and stale revisions without mutating reach', () => {
  const model = createReachShadow('owner');
  model.applyMedia(rev(photo));
  assert.equal(model.observeView(view(photo, 'owner')).status, 'rejected');
  assert.equal(model.observeView({ ...view(photo, 'peer'), authorized: false }).status, 'rejected');
  assert.equal(model.observeView(view(video, 'peer')).status, 'stale');
  assert.equal(model.observeView(view(photo, 'peer', 2)).status, 'stale');
  assert.equal(model.observeView(view(photo, 'peer')).status, 'applied');
  assert.equal(model.observeView(view(photo, 'peer')).status, 'replay');
  model.applyMedia(rev(photo, 2, false));
  assert.equal(model.observeView(view(photo, 'late')).status, 'stale');
  assert.equal(model.observeView(view(photo, 'late', 2)).status, 'stale');
  assert.equal(model.applyMedia(rev(photo)).status, 'stale');
  assert.throws(() => model.applyMedia(rev(photo, 2, true)), /Conflicting/);
  assert.throws(() => model.applyMedia(rev(photo, 3, true, 0)), /Invalid/);
  assert.deepEqual(model.project(), counts(1, 0, 0));
  model.applyMedia(rev(photo, 3));
  assert.deepEqual(model.project(), counts(1, 1, 1));
  assert.equal(model.observeView(view(photo, 'peer', 3)).status, 'replay');
  assert.equal(model.observeView(view(photo, 'late', 3)).status, 'applied');
  assert.deepEqual(model.project(), counts(2, 2, 2));
});

test('R1.6.32 asset replacement fences prior evidence without erasing history', () => {
  const model = createReachShadow('owner');
  model.applyMedia(rev(photo));
  model.applyMedia(rev(video));
  model.observeView(view(photo, 'shared'));
  model.observeView(view(photo, 'former'));
  model.observeView(view(video, 'shared'));
  assert.deepEqual(model.project(), counts(2, 2, 3));
  assert.deepEqual(model.applyMedia(rev(photo, 2, true, 2)), { status: 'applied', touched: 2 });
  assert.deepEqual(model.project(), counts(2, 1, 1));
  assert.equal(model.observeView(view(photo, 'former', 2, 1)).status, 'stale');
  assert.throws(() => model.applyMedia(rev(photo, 3, true, 1)), /Regressive/);
  model.observeView(view(photo, 'new', 2, 2));
  assert.deepEqual(model.project(), counts(3, 2, 2));
  model.applyMedia(rev(photo, 3, false, 2));
  model.applyMedia(rev(photo, 4, true, 2));
  assert.deepEqual(model.project(), counts(3, 2, 2));
});

test('R1.6.32 exact union at scale touches only the affected media, not the profile history', () => {
  const model = createReachShadow('owner');
  const current = new Map<string, Set<string>>();
  const active = new Set<string>();
  const history = new Set<string>();
  const targets: Target[] = Array.from({ length: 128 }, (_, i) =>
    ({ kind: i % 2 ? 'video' : 'photo', id: String(i) }));
  const identity = (target: Target) => target.kind + '/' + target.id;
  let accepted = 0;
  for (const [i, target] of targets.entries()) {
    model.applyMedia(rev(target));
    const users = new Set<string>();
    for (let j = 0; j < 1000; j++) {
      const viewer = j < 500 ? 'shared-' + j : 'exclusive-' + i + '-' + j;
      assert.equal(model.observeView(view(target, viewer)).touched, 1);
      users.add(viewer);
      history.add(viewer);
      accepted++;
    }
    current.set(identity(target), users);
    active.add(identity(target));
  }
  assert.equal(accepted, 128_000);
  // Independent exhaustive oracle only at checkpoints, never in the reducer.
  const compare = () => {
    const union = new Set<string>();
    let links = 0;
    for (const [id, users] of current) {
      if (!active.has(id)) continue;
      links += users.size;
      for (const user of users) union.add(user);
    }
    assert.deepEqual(model.project(), counts(history.size, union.size, links));
  };
  compare();
  assert.deepEqual(model.project(), counts(64_500, 64_500, 128_000));
  const target = targets[0];
  for (let i = 0; i < 10_000; i++) {
    assert.equal(model.observeView(view(target, 'shared-' + (i % 500))).touched, 0);
  }
  const transition = rev(target, 2, false);
  assert.equal(model.beginMedia(transition).status, 'pending');
  let page = model.advanceMedia(transition, 0);
  let pages = 1;
  let affectedLinks = page.touched;
  while (page.status === 'pending') {
    assert.equal(page.touched, PAGE_SIZE);
    assert.throws(() => model.project(), /pending/);
    page = model.advanceMedia(transition, page.nextCursor);
    affectedLinks += page.touched;
    pages++;
  }
  assert.equal(page.status, 'applied');
  assert.equal(page.touched, 104);
  assert.equal(pages, 8);
  assert.equal(affectedLinks, 1000);
  active.delete(identity(target));
  compare();
  assert.deepEqual(model.project(), counts(64_500, 64_000, 127_000));
  assert.equal(model.applyMedia(rev(target, 2, false)).touched, 0);
  const restored = model.applyMedia(rev(target, 3));
  assert.equal(restored.touched, 1000);
  active.add(identity(target));
  compare();
  assert.deepEqual(model.project(), counts(64_500, 64_500, 128_000));
  console.log('[SCORING-R1.6.32] eligible reach shadow', JSON.stringify({
    media: targets.length, accepted, replayed: 10_000, affectedLinks, pages,
    restoredLinks: restored.touched, result: model.project(),
  }));
});


test('R1.6.33 paginated revocation and recovery fence partial projection and replay safely', () => {
  const model = createReachShadow('owner');
  model.applyMedia(rev(photo));
  model.applyMedia(rev(video));
  for (let i = 0; i < 300; i++) {
    model.observeView(view(photo, 'peer-' + i));
    if (i < 150) model.observeView(view(video, 'peer-' + i));
  }
  const revoke = rev(photo, 2, false);
  assert.deepEqual(model.project(), counts(300, 300, 450));
  assert.equal(model.beginMedia(revoke).status, 'pending');
  assert.throws(() => model.project(), /pending/);
  assert.equal(model.beginMedia(revoke).status, 'replay');
  assert.throws(() => model.beginMedia(rev(photo, 2)), /Conflicting/);
  assert.equal(model.beginMedia(rev(photo, 3)).status, 'blocked');
  assert.equal(model.observeView(view(photo, 'late')).status, 'blocked');
  assert.equal(model.advanceMedia(revoke, 1).status, 'rejected');
  assert.equal(model.advanceMedia(rev(photo, 1), 0).status, 'stale');
  const first = model.advanceMedia(revoke, 0);
  assert.deepEqual(first, { status: 'pending', touched: 128, nextCursor: 128 });
  assert.throws(() => model.project(), /pending/);
  // Loss of acknowledgement: restart with the previous cursor without applying its links twice.
  const resumed = model.advanceMedia(revoke, 0);
  assert.deepEqual(resumed, { status: 'replay', touched: 0, nextCursor: 128 });
  assert.equal(model.observeView(view(video, 'new-peer')).status, 'applied');
  assert.deepEqual(model.advanceMedia(revoke, resumed.nextCursor),
    { status: 'pending', touched: 128, nextCursor: 256 });
  assert.deepEqual(model.advanceMedia(revoke, 256), { status: 'applied', touched: 44, nextCursor: 300 });
  assert.equal(model.advanceMedia(revoke, 256).status, 'replay');
  assert.deepEqual(model.project(), counts(301, 151, 151));

  const restore = rev(photo, 3);
  assert.equal(model.beginMedia(restore).status, 'pending');
  assert.equal(model.advanceMedia(revoke, 0).status, 'stale');
  assert.equal(model.advanceMedia(restore, 0).touched, 128);
  assert.throws(() => model.project(), /pending/);
  assert.equal(model.advanceMedia(restore, 128).touched, 128);
  assert.equal(model.advanceMedia(restore, 256).touched, 44);
  assert.deepEqual(model.project(), counts(301, 301, 451));
});

test('R1.6.33 independent target transitions and version replacement converge without inherited viewers', () => {
  const model = createReachShadow('owner');
  for (const target of [photo, video]) {
    model.applyMedia(rev(target));
    for (let i = 0; i < 129; i++) model.observeView(view(target, 'peer-' + i));
  }
  const replace = rev(photo, 2, true, 2);
  const revoke = rev(video, 2, false);
  assert.equal(model.beginMedia(replace).status, 'pending');
  assert.equal(model.beginMedia(revoke).status, 'pending');
  assert.equal(model.advanceMedia(replace, 0).touched, 128);
  assert.equal(model.advanceMedia(revoke, 0).touched, 128);
  assert.equal(model.advanceMedia(replace, 128).status, 'applied');
  assert.throws(() => model.project(), /pending/);
  assert.equal(model.observeView(view(photo, 'peer-0', 2, 1)).status, 'stale');
  assert.equal(model.observeView(view(photo, 'new', 2, 2)).status, 'applied');
  assert.equal(model.advanceMedia(revoke, 128).status, 'applied');
  assert.deepEqual(model.project(), counts(130, 1, 1));
  model.applyMedia(rev(video, 3));
  assert.deepEqual(model.project(), counts(130, 130, 130));
});
