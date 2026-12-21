import assert from 'node:assert/strict';
import test from 'node:test';

// R1.6.32: test-only, OBSERVE_ONLY. Each input is a complete, authorized
// projection transition supplied by the media producer, not a new authority.
// No Firebase reads/writes, runtime consumers, public identifiers or weights.
type Target = { kind: 'photo' | 'video'; id: string };
type MediaRevision = Target & { assetVersion: number; revision: number; eligible: boolean };
type ViewerEvidence = Target & { assetVersion: number; revision: number; viewer: string; authorized: boolean };
type Stored = MediaRevision & { viewers: Set<string> };
type Work = { status: 'applied' | 'replay' | 'stale' | 'rejected'; touched: number };

function createReachShadow(owner: string) {
  const media = new Map<string, Stored>();
  const eligibleByViewer = new Map<string, number>();
  const historical = new Set<string>();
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

  function applyMedia(input: MediaRevision): Work {
    if (!validTarget(input) || !validRevision(input.assetVersion) ||
        !validRevision(input.revision) || typeof input.eligible !== 'boolean') {
      throw new Error('Invalid media revision');
    }
    const id = key(input);
    const previous = media.get(id);
    if (!previous) {
      media.set(id, { ...input, viewers: new Set() });
      return result('applied');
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
    // Revisions of the same asset preserve only that asset's original evidence.
    // A replacement never imports a former version's viewers into the new one.
    const viewers = replaced ? new Set<string>() : previous.viewers;
    let touched = 0;
    if (previous.eligible && (replaced || !input.eligible)) {
      for (const viewer of previous.viewers) {
        applyLink(viewer, -1);
        touched++;
      }
    } else if (!previous.eligible && input.eligible && !replaced) {
      for (const viewer of viewers) {
        applyLink(viewer, 1);
        touched++;
      }
    }
    media.set(id, { ...input, viewers });
    return result('applied', touched);
  }

  function observeView(input: ViewerEvidence): Work {
    if (!validTarget(input) || !validRevision(input.assetVersion) || !validRevision(input.revision) ||
        input.authorized !== true || typeof input.viewer !== 'string' ||
        !input.viewer.trim() || input.viewer === owner) return result('rejected');
    const target = media.get(key(input));
    if (!target || !target.eligible || target.assetVersion !== input.assetVersion ||
        target.revision !== input.revision) return result('stale');
    if (target.viewers.has(input.viewer)) return result('replay');

    target.viewers.add(input.viewer);
    historical.add(input.viewer);
    applyLink(input.viewer, 1);
    return result('applied', 1);
  }

  return {
    applyMedia, observeView,
    // O(1) query: never enumerate a profile's history on normal projection.
    project: () => ({
      mode: 'OBSERVE_ONLY' as const,
      historicalUnique: historical.size,
      eligibleUnique: eligibleByViewer.size,
      eligibleMediaLinks,
    }),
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
  const revoked = model.applyMedia(rev(target, 2, false));
  assert.equal(revoked.touched, 1000);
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
    media: targets.length, accepted, replayed: 10_000, affectedLinks: revoked.touched,
    restoredLinks: restored.touched, result: model.project(),
  }));
});
