// SCORING-R2.4.9 — isolated process, no snapshots from the parent.
import assert from 'node:assert/strict';

assert.equal(process.env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:18080');
assert.equal(process.env.GCLOUD_PROJECT, 'demo-entretenimento-media-e2e');
const id = process.argv[2];
assert.match(id, /^[a-f0-9-]{36}$/);
const { db: activityDb } = await import('../../functions/lib/firebaseApp.js');
assert.equal(activityDb.projectId, process.env.GCLOUD_PROJECT);
const { applyCommunityFeedActivityOnce, communityActivityVersionKey } =
  await import('../../functions/lib/community/sync-community-feed-activity.trigger.js');
const { resolveCommunityRootCommentOrigin, resolveCommunityFeedInteractionDelta } =
  await import('../../functions/lib/community/community-feed-activity.policy.js');

try {
  const target = activityDb.collection('scoring_emulator_tests').doc(id);
  const receipts = target.collection('versions');
  const state = await target.get();
  const { communityId, postId, boundaryKey } = state.data();
  const comments = activityDb.collection('community_feed_posts').doc(communityId)
    .collection('items').doc(postId).collection('comments');
  const journal = await target.collection('journal').limit(33).get();
  assert.ok(journal.size > 0 && journal.size <= 32);
  const bySource = new Map();
  let through;
  for (const row of journal.docs) {
    const { sourcePath, path, time, previous, current } = row.data();
    assert.equal(resolveCommunityFeedInteractionDelta(previous, current), 1);
    const ref = activityDb.doc(path);
    const before = { ref, data: () => previous };
    const after = { ref, updateTime: time, data: () => current };
    assert.equal(communityActivityVersionKey(after), row.id);
    if (row.id === boundaryKey) through = time;
    bySource.set(sourcePath, { sourcePath, before, after });
  }
  assert.ok(through);
  const closeWindow = () => activityDb.runTransaction(async tx => {
    const state = await tx.get(target);
    const sources = await tx.get(comments.limit(33));
    assert.equal(state.get('communityId'), communityId);
    assert.equal(state.get('postId'), postId);
    assert.equal(state.get('boundaryKey'), boundaryKey);
    if (sources.empty || sources.size > 32 ||
        sources.size !== bySource.size || bySource.size !== journal.size) {
      throw new Error('Incomplete activity source coverage');
    }
    const proofs = await tx.getAll(...sources.docs.map(doc =>
      activityDb.collection('community_feed_requests').doc(doc.id)));
    const expected = new Map();
    for (const [index, doc] of sources.docs.entries()) {
      const proof = proofs[index];
      const resolved = resolveCommunityRootCommentOrigin(
        doc.ref.path, doc.data(), proof.ref.path, proof.data());
      const version = resolved && bySource.get(resolved.sourcePath);
      if (!version || version.after.ref.path !== resolved.projectionPath) {
        throw new Error('Unverified activity source');
      }
      const time = version.after.updateTime;
      if (time.seconds > through.seconds ||
          (time.seconds === through.seconds && time.nanoseconds > through.nanoseconds)) continue;
      const key = communityActivityVersionKey(version.after);
      if (expected.has(key)) throw new Error('Ambiguous activity version');
      expected.set(key, version);
    }
    if (!expected.size) throw new Error('Empty activity window');
    const rows = await tx.getAll(...Array.from(expected.keys(), key => receipts.doc(key)));
    // A lost acknowledgement can restart the worker after the atomic close.
    // Only accept the identical window and verify that its receipts are gone.
    const closed = state.get('activityClosedThrough');
    const keys = [...expected.keys()].sort();
    if (closed !== undefined) {
      assert.equal(closed.seconds, through.seconds);
      assert.equal(closed.nanoseconds, through.nanoseconds);
      assert.deepEqual(state.get('closedVersionKeys'), keys);
      assert.ok(rows.every(row => !row.exists));
      return null;
    }
    assert.equal(state.get('closedVersionKeys'), undefined);
    const missing = rows.filter(row => !row.exists).map(row => expected.get(row.id));
    if (missing.length) return missing;
    for (const row of rows) {
      const stamp = row.get('versionAt');
      const time = expected.get(row.id).after.updateTime;
      assert.equal(row.get('applied'), true);
      assert.equal(stamp.seconds, time.seconds);
      assert.equal(stamp.nanoseconds, time.nanoseconds);
    }
    const boundary = rows.find(row => row.id === boundaryKey);
    assert.ok(boundary);
    tx.update(target, { activityClosedThrough: boundary.get('versionAt'), closedVersionKeys: keys });
    for (const row of rows) tx.delete(row.ref);
    return [];
  });

  const result = await closeWindow();
  const pending = result ?? [];
  // Force both recovery workers to observe the same gap before either writes.
  const slot = process.argv[3];
  if (slot !== undefined) {
    assert.match(slot, /^[01]$/);
    assert.equal(pending.length, 1);
    const ready = target.collection('ready');
    const key = communityActivityVersionKey(pending[0].after);
    await ready.doc(slot).create({ key });
    const peer = ready.doc(slot === '0' ? '1' : '0');
    const deadline = Date.now() + 20000;
    while (true) {
      const signal = await peer.get();
      if (signal.exists) {
        assert.equal(signal.get('key'), key);
        break;
      }
      assert.ok(Date.now() < deadline, 'Recovery peer did not observe the gap');
      await new Promise(resolve => setTimeout(resolve, 100));
    }
  }
  let recovered = 0;
  for (const version of pending) {
    if (await applyCommunityFeedActivityOnce(target, version.before, version.after)) {
      recovered++;
      continue;
    }
    // A false return can also mean ineligibility. Require the exact committed receipt.
    assert.ok(slot !== undefined);
    const row = await receipts.doc(communityActivityVersionKey(version.after)).get();
    assert.equal(row.get('applied'), true);
    const stamp = row.get('versionAt');
    assert.equal(stamp.seconds, version.after.updateTime.seconds);
    assert.equal(stamp.nanoseconds, version.after.updateTime.nanoseconds);
  }
  process.stdout.write('RECOVERY=' + JSON.stringify({
    sources: bySource.size, recovered, closed: pending.length === 0,
    ...(pending.length > recovered ? { confirmed: pending.length - recovered } : {}),
    ...(result === null ? { alreadyClosed: true } : {}),
  }) + '\n');
} finally {
  await activityDb.terminate();
}
