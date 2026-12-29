import assert from 'node:assert/strict';
import { isDeepStrictEqual, promisify } from 'node:util';
import {
  CREDIT_SCAN_MS, drainCreditQueue, maintainAuthorCredits, observeAuthorCredit, publishCreditEvent, resumeAuthorCredit,
} from './author-credit-observer.mjs';
import { certifyCreditScale } from './author-credit-scale.mjs';
import { startCreditLifecycle } from './author-credit-lifecycle.mjs';
import { seedPublicMediaCompliance } from './media-e2e-compliance-fixture.mjs';
import { execFile, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';

import {
  deleteApp as deleteClientApp,
  initializeApp as initializeClientApp,
} from 'firebase/app';
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
} from 'firebase/auth';
import {
  connectFunctionsEmulator,
  getFunctions,
  httpsCallable,
} from 'firebase/functions';
import {
  applicationDefault,
  deleteApp as deleteAdminApp,
  initializeApp as initializeAdminApp,
} from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import {
  collection, connectFirestoreEmulator, doc as clientDoc, getFirestore as clientFirestore, limit, onSnapshot,
  orderBy, query, terminate,
} from 'firebase/firestore';
import { FieldPath, getFirestore } from 'firebase-admin/firestore';
import { getStorage as getAdminStorage } from 'firebase-admin/storage';

const PROJECT_ID = 'demo-entretenimento-media-e2e';
const HOST = '127.0.0.1';
const AUTH_PORT = 19099;
const FIRESTORE_PORT = 18080;
const FUNCTIONS_PORT = 15001;

const STORAGE_PORT = 19199;

// Verify the actual emulator environment before creating any SDK client.
// Never synthesize missing endpoint variables or override a non-demo project.
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, `${HOST}:${AUTH_PORT}`);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, `${HOST}:${FIRESTORE_PORT}`);
assert.equal(process.env.FIREBASE_STORAGE_EMULATOR_HOST, `${HOST}:${STORAGE_PORT}`);
assert.ok(process.env.FIREBASE_EMULATOR_HUB, 'Use emulators:exec.');
for (const name of ['GCLOUD_PROJECT', 'GCP_PROJECT']) {
  assert.equal(process.env[name] ?? PROJECT_ID, PROJECT_ID, name);
}
process.env.GCLOUD_PROJECT = PROJECT_ID;
process.env.GCP_PROJECT = PROJECT_ID;

function createClientApp(name) {
  const app = initializeClientApp(
    {
      apiKey: 'fake-api-key',
      authDomain: `${PROJECT_ID}.firebaseapp.com`,
      projectId: PROJECT_ID,
    },
    name
  );
  const auth = getAuth(app);
  const functions = getFunctions(app, 'us-central1');

  connectAuthEmulator(auth, `http://${HOST}:${AUTH_PORT}`, {
    disableWarnings: true,
  });
  connectFunctionsEmulator(functions, HOST, FUNCTIONS_PORT);

  return { app, auth, functions };
}

function eligibleUserDocument(uid, email, nickname) {
  const now = Date.now();

  return {
    uid,
    email,
    nickname,
    nicknameNormalized: nickname.toLowerCase().replace(/\s+/g, '-'),
    role: 'free',
    tier: 'free',
    emailVerified: true,
    profileCompleted: true,
    accountStatus: 'active',
    publicVisibility: 'visible',
    interactionBlocked: false,
    loginAllowed: true,
    suspended: false,
    acceptedTerms: {
      accepted: true,
      version: 'v3',
      termsDocumentVersion: '2026-09-29.1',
      privacyNoticeVersion: '2026-09-29.1',
      acknowledgedPrivacyNotice: true,
      acceptedAt: now,
    },
    createdAt: now,
    updatedAt: now,
  };
}

async function expectCallableFailure(callable, payload, expectedCode) {
  try {
    await callable(payload);
  } catch (error) {
    assert.ok(error, 'A Callable deveria rejeitar a operação.');
    assert.equal(error.code, `functions/${expectedCode}`);
    return error;
  }

  assert.fail('A Callable aceitou uma operação que deveria ser rejeitada.');
}

async function readData(reference) {
  const snapshot = await reference.get();
  return snapshot.exists ? snapshot.data() : null;
}

function activityMillis(community) {
  const value = community?.lifecycle?.lastMeaningfulActivityAt;
  const millis = typeof value === 'number' ? value : value?.toMillis?.();
  assert.ok(Number.isFinite(millis) && millis > 0, 'Relógio de atividade inválido.');
  return millis;
}

// Wait for an observable backend effect, not an arbitrary sleep. The activity
// triggers run asynchronously and must finish before editorial invariants are tested.
async function waitForCommunityActivity(reference, predicate, description) {
  const deadline = Date.now() + 60_000;
  do {
    const current = await readData(reference);
    if (current && predicate(current)) return current;
    await delay(250);
  } while (Date.now() < deadline);
  assert.fail('Atividade comunitária não convergiu: ' + description);
}

// R1.6.1 OBSERVE_ONLY. Only the fixture mutates emulator state. Each
// observation uses one consistent snapshot and produces no persistent score.
async function certifyCommunityRecognition(db, communityId, owner, peer, creator, participant, bucket) {
  const { summarizeAuthorship } = await import('../../functions/lib/scoring/profile/author-credit.policy.js');
  const { responseEvidence } =
    await import('../../functions/lib/scoring/profile/author-evidence.test.js');
  const { assertCommunityMembershipActorEligible } =
    await import('../../functions/lib/community/community-membership-eligibility.service.js');
  const { buildBilateralBlockPaths, isBilateralBlockActive } =
    await import('../../functions/lib/friendship/application/bilateral-block-access.policy.js');
  const group = db.doc(`communities/${communityId}`);
  const members = [owner, peer].map(uid => group.collection('members').doc(uid));
  const users = [owner, peer].map(uid => db.doc(`users/${uid}`));
  const blocks = buildBilateralBlockPaths(owner, peer).map(path => db.doc(path));
  const [postId, answerId, commentId, citationId, nestedId, removeId, deleteId] =
    Array.from({ length: 7 }, () => randomUUID());
  const distinctPostId = randomUUID();
  const distinctCommentIds = Array.from({ length: 3 }, () => randomUUID());
  const distinctRemoveId = randomUUID();
  const concurrentRemoveId = randomUUID();
  const posts = db.collection(`community_feed_posts/${communityId}/items`);
  const feed = db.collection(`community_public_feed/${communityId}/items`);
  const comments = posts.doc(postId).collection('comments');
  const parentRef = comments.doc(commentId);
  const nestedRef = parentRef.collection('replies').doc(nestedId);
  const call = (client, name, payload) =>
    httpsCallable(client.functions, name)({ communityId, ...payload });

  function eligible(user, uid) {
    try {
      assertCommunityMembershipActorEligible(user, uid);
      return true;
    } catch (error) {
      if (['failed-precondition', 'permission-denied', 'not-found'].includes(error.code)) return false;
      throw error;
    }
  }

  const directRefs = [
    group, ...members, ...users, ...blocks, posts.doc(postId), feed.doc(postId),
    posts.doc(answerId), feed.doc(answerId), parentRef,
  ];
  function communityEvidence(snapshots, now) {
    const [community, first, second, user, other, actorBlock, targetBlock,
      post, projection, answer, answerProjection, parent, citation, nested] =
      snapshots.map(snapshot => snapshot.data());
    assert.equal(community.source.id, communityId);
    const accountsEligible = eligible(user, owner) && eligible(other, peer);
    const blocked = isBilateralBlockActive({ actorBlock, targetBlock });
    function evidence(kind, reply, recipient) {
      if (!projection || post?.postId !== postId || post.actorUid !== owner ||
          first?.uid !== owner || second?.uid !== peer) return [];
      if (kind === 'post') {
        if (!answerProjection || answer?.postId !== answerId || answer.actorUid !== peer) return [];
      } else {
        if (parent?.commentId !== commentId || parent.actorUid !== peer) return [];
        if (kind === 'nested' && reply?.replyId !== nestedId) return [];
        if (kind === 'citation' && reply?.commentId !== citationId) return [];
        if (kind !== 'comment' && reply.actorUid !== owner) return [];
      }
      return responseEvidence({
        community, communityId, post, projection, answer, answerProjection, parent, reply, kind,
        authorMember: recipient === owner ? first : second,
        actorMember: recipient === owner ? second : first,
        accountsEligible, blocked,
      }, recipient, now);
    }
    const toPost = evidence('post', null, owner);
    const toRoot = evidence('comment', parent, owner);
    const flat = evidence('citation', citation, peer);
    const child = evidence('nested', nested, peer);
    return { toPost, toRoot, flat, child };
  }

  async function observe(creditedSources = new Set()) {
    const snapshots = await db.runTransaction(tx => tx.getAll(
      ...directRefs, comments.doc(citationId), nestedRef
    ), { readOnly: true });
    const now = Date.now();
    const { toPost, toRoot, flat, child } = communityEvidence(snapshots, now);
    const score = (uid, events) => summarizeAuthorship(uid, events, now, creditedSources).community;
    return {
      post: score(owner, toPost), comment: score(owner, toRoot),
      citation: score(peer, flat), nested: score(peer, child),
      creator: score(owner, [...toPost, ...toRoot]), participant: score(peer, [...flat, ...child]),
    };
  }

  // R1.6.12. Explicit event references from this fixture, never totals
  // from a public card. All decisions use one transaction and one clock.
  const profile = db.doc('public_profiles/' + owner);
  const photoId = randomUUID();
  const videoId = randomUUID();
  const photo = profile.collection('public_photos').doc(photoId);
  const video = profile.collection('public_videos').doc(videoId);
  const photoPub = users[0].collection('photo_publications').doc(photoId);
  const videoPub = users[0].collection('video_publications').doc(videoId);
  const videoVote = video.collection('ratings').doc(peer);
  const summary = db.collection('scoring_emulator_tests').doc(randomUUID());
  const contributor = summary.collection('fixed').doc(peer);
  const { buildAuthorRatingPlan, resolveAuthorRatingItems, authorRatingOwnerEligible } =
    await import('../../functions/lib/media/application/author-rating-observation.service.js');
  const { bestCurrentCredit } =
    await import('../../functions/lib/scoring/profile/author-evidence.test.js');
  const { incrementalCredit } =
    await import('../../functions/lib/scoring/profile/author-credit.policy.js');
  const { calculatePublicProfileEngagementScore } =
    await import('../../functions/lib/scoring/profile/profile-engagement-score.js');
  const refs = new Map([...directRefs, profile, summary, contributor].map(ref => [ref.path, ref]));
  const plan = buildAuthorRatingPlan(db, owner, peer, new Set(['photo/' + photoId, 'video/' + videoId]), refs);
  assert.equal(refs.size, 21);
  const cost = { attempts: 0, reads: 0, writes: 0 };
  const since = Date.now();
  let incoming;
  let reverse;
  async function expectCommunity(active) {
    const count = active ? 2 : 0;
    const score = active ? 0.14 : 0;
    await Promise.all([incoming, reverse].map(observer => observer.expect(new Map(), count, score)));
  }

  // R2.6.1. Hold actor, clock and operational snapshots fixed across all subsets.
  function certifyCreditSubsets(items, events, context) {
    const scores = {};
    const cases = [];
    // R2.7: same inventory, no views or reactions. Ratings are separate evidence.
    const inventory = Object.freeze({ mediaCount: 2, photosCount: 1, videosCount: 1,
      viewsCount: 0, uniqueViewersCount: 0, reactionsCount: 0 });
    for (let mask = 0; mask < 8; mask++) {
      const votes = new Map();
      for (const [bit, key] of [[1, 'photo/' + photoId], [2, 'video/' + videoId]]) {
        if (mask & bit) votes.set(key, items.get(key));
      }
      const replies = mask & 4 ? events : [];
      const ratings = new Map([[peer, votes]]);
      const score = bestCurrentCredit({ ratings, events: replies }, new Set(), true, context);
      const state = incrementalCredit(undefined, context);
      assert.equal(state.refresh(peer, votes, replies), score);
      assert.equal(state.refresh(peer, votes, [...replies, ...replies]), score);
      assert.equal(calculatePublicProfileEngagementScore(inventory), 6);
      scores[mask] = score;
      cases.push({ votes, replies, score, snapshot: state.snapshot(peer) });
    }
    assert.equal(scores[0], 0);
    assert.ok(scores[1] > 0 && scores[2] > 0);
    assert.equal(scores[3], 0.153);
    assert.equal(scores[4], 0.14);
    assert.equal(scores[5], 0.152);
    assert.equal(scores[6], 0.152);
    assert.equal(scores[7], 0.156);
    // R2.6.2. Compare the whole contributor state, including equal-score swaps.
    const resume = ({ summary, fixed }) =>
      incrementalCredit({ summary, previous: fixed, uid: peer }, context);
    let transitions = 0;
    for (const from of cases) {
      for (const to of cases) {
        const restored = resume(from.snapshot);
        assert.equal(restored.refresh(peer, to.votes, to.replies), to.score);
        assert.deepEqual(restored.snapshot(peer), to.snapshot);
        const restarted = resume(restored.snapshot(peer));
        assert.equal(restarted.refresh(peer, to.votes, to.replies), to.score);
        assert.deepEqual(restarted.snapshot(peer), to.snapshot);
        assert.equal(restarted.refresh(peer, from.votes, from.replies), from.score);
        assert.deepEqual(restarted.snapshot(peer), from.snapshot);
        transitions++;
      }
    }
    assert.equal(transitions, 64);
    // R2.6.3. Synthetic second voter, same media, no community replies.
    const voter = 'r263-independent-voter';
    assert.ok(voter !== peer && voter !== owner);
    const media = cases[3].votes;
    let isolation = 0;
    for (const sample of cases) {
      const ratings = new Map([[peer, sample.votes], [voter, media]]);
      const full = blocked => bestCurrentCredit(
        { ratings, events: sample.replies }, new Set(blocked), true, context);
      const state = incrementalCredit(undefined, context);
      const refresh = (uid, blocked = false) => uid === peer
        ? state.refresh(peer, sample.votes, sample.replies, blocked)
        : state.refresh(voter, media, [], blocked);
      refresh(peer);
      assert.equal(refresh(voter), full([]));
      const initial = state.snapshot(peer);
      for (const [removed, retained] of [[peer, voter], [voter, peer]]) {
        const survivor = state.snapshot(retained).fixed;
        const expected = removed === peer ? cases[3] : sample;
        assert.equal(full([removed]), expected.score);
        assert.equal(refresh(removed, true), expected.score);
        assert.equal(refresh(removed, true), expected.score);
        assert.deepEqual(state.snapshot(retained).fixed, survivor);
        assert.deepEqual(state.snapshot(retained).summary, expected.snapshot.summary);
        assert.equal(state.snapshot(removed).fixed, undefined);
        assert.equal(refresh(removed), full([]));
        assert.deepEqual(state.snapshot(peer), initial);
        isolation++;
      }
      assert.equal(refresh(peer, true), cases[3].score);
      assert.equal(refresh(voter, true), 0);
      assert.equal(state.size(), 0);
      refresh(voter);
      assert.equal(refresh(peer), full([]));
      assert.deepEqual(state.snapshot(peer), initial);
    }
    assert.equal(isolation, 16);
    return { scores: Object.values(scores), transitions, isolation };
  }

  // R2.6.4. Rehydrate only the affected contributor and the shared aggregate.
  async function certifyPersistedPair({ items, events, context }) {
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST, HOST + ':' + FIRESTORE_PORT);
    assert.equal(db.projectId, PROJECT_ID);
    const root = db.collection('scoring_emulator_tests').doc(randomUUID());
    const other = 'r263-independent-voter';
    const actors = [peer, other];
    const refs = actors.map(uid => root.collection('fixed').doc(uid));
    const ratings = new Map(actors.map(uid => [uid, items]));
    const replies = uid => uid === peer ? events : [];
    // Canonical path suffixes in a disposable namespace. Re-read both directions
    // on each transaction attempt, including delivery of stale notifications.
    const edges = actors.map(uid => buildBilateralBlockPaths(owner, uid)
      .map(path => db.doc(root.path + '/' + path)));
    async function update(index) {
      const uid = actors[index];
      return db.runTransaction(async tx => {
        const [total, actor, forward, reverse] = await tx.getAll(root, refs[index], ...edges[index]);
        const blocked = isBilateralBlockActive({
          actorBlock: forward.data(), targetBlock: reverse.data(),
        });
        const state = incrementalCredit(total.exists
          ? { summary: total.data(), uid, previous: actor.data() } : undefined, context);
        state.refresh(uid, items, replies(uid), blocked);
        const next = state.snapshot(uid);
        if (!isDeepStrictEqual(total.data(), next.summary)) tx.set(root, next.summary);
        if (!isDeepStrictEqual(actor.data(), next.fixed)) {
          if (next.fixed) tx.set(refs[index], next.fixed);
          else tx.delete(refs[index]);
        }
      });
    }
    async function verify(blocked) {
      const expected = incrementalCredit(undefined, context);
      for (const uid of actors) expected.refresh(uid, items, replies(uid), blocked.has(uid));
      const score = bestCurrentCredit({ ratings, events }, blocked, true, context);
      const [total, ...fixed] = await db.getAll(root, ...refs);
      assert.deepEqual(total.data(), expected.snapshot(peer).summary);
      for (const [i, uid] of actors.entries()) {
        assert.deepEqual(fixed[i].data(), expected.snapshot(uid).fixed);
        const restored = incrementalCredit({ summary: total.data(), uid, previous: fixed[i].data() }, context);
        assert.equal(restored.score(), score);
      }
      return [total, ...fixed];
    }
    try {
      const both = () => parallelDeliveries(i => update(i), 2);
      await both();
      const initial = await verify(new Set());
      await both();
      const replay = await verify(new Set());
      initial.forEach((doc, i) => assert.ok(doc.updateTime.isEqual(replay[i].updateTime)));
      let previous = replay;
      for (const [i, uid] of actors.entries()) {
        const survivor = 1 + (1 - i);
        const [first, last] = i === 0 ? edges[i] : [...edges[i]].reverse();
        await first.set({ isBlocked: true });
        await update(i);
        const remaining = await verify(new Set([uid]));
        assert.ok(previous[survivor].updateTime.isEqual(remaining[survivor].updateTime));
        await last.set({ isBlocked: true });
        await update(i);
        await first.delete();
        await parallelDeliveries(() => update(i), 2);
        const partial = await verify(new Set([uid]));
        assert.ok(remaining[0].updateTime.isEqual(partial[0].updateTime));
        assert.ok(remaining[survivor].updateTime.isEqual(partial[survivor].updateTime));
        await last.delete();
        await update(i);
        previous = await verify(new Set());
        assert.ok(previous[survivor].updateTime.isEqual(remaining[survivor].updateTime));
      }
      console.log('[SCORING-R2.6.5] OBSERVE_ONLY partialUnblocks=2 prematureCredits=0');
      console.log('[SCORING-R2.6.4] OBSERVE_ONLY contributors=2 replayWrites=0 restored=2');
    } finally {
      const cleanup = db.batch();
      for (const ref of [...refs, ...edges.flat()]) cleanup.delete(ref);
      await cleanup.delete(root).commit();
    }
  }

  async function checkCredit(photoRating, videoRating, replies, expected, replay = false) {
    const { writes, subsets, pair } = await db.runTransaction(async tx => {
      const docs = await tx.getAll(...refs.values());
      cost.attempts++;
      cost.reads += docs.length;
      const snapshots = new Map(docs.map(doc => [doc.ref.path, doc]));
      const data = new Map(docs.map(doc => [doc.ref.path, doc.data()]));
      const now = Date.now();
      const context = { owner, now };
      const { toPost, toRoot } = communityEvidence(directRefs.map(ref => snapshots.get(ref.path)), now);
      const events = [...toPost, ...toRoot];
      const items = authorRatingOwnerEligible(data.get(users[0].path), data.get(profile.path), now)
        ? resolveAuthorRatingItems(owner, peer, plan, data, now).items
        : new Map();
      assert.equal(items.get('photo/' + photoId) ?? null, photoRating, 'eligible photo vote');
      assert.equal(items.get('video/' + videoId) ?? null, videoRating, 'eligible video vote');
      assert.equal(events.length, replies, 'eligible direct community responses');
      const aggregate = data.get(summary.path);
      const previous = data.get(contributor.path);
      const state = incrementalCredit(aggregate ? { summary: aggregate, previous, uid: peer } : undefined, context);
      const actual = state.refresh(peer, items, events);
      const ratings = new Map([[peer, items]]);
      assert.equal(actual, bestCurrentCredit({ ratings, events }, new Set(), true, context));
      assert.equal(actual, expected, 'unified credit');
      const next = state.snapshot(peer);
      let changes = 0;
      if (!isDeepStrictEqual(aggregate, next.summary)) {
        tx.set(summary, next.summary);
        changes++;
      }
      if (!isDeepStrictEqual(previous, next.fixed)) {
        if (next.fixed) tx.set(contributor, next.fixed);
        else tx.delete(contributor);
        changes++;
      }
      if (replay) assert.equal(changes, 0, 'no duplicate credit');
      const subsets = replay && replies === 2 && photoRating === 5 && videoRating === 5
        ? certifyCreditSubsets(items, events, context) : null;
      return { writes: changes, subsets, pair: subsets ? { items, events, context } : null };
    });
    if (subsets) {
      await certifyPersistedPair(pair);
      console.log('[SCORING-R2.7] OBSERVE_ONLY historical=6 subsets=8 transitions=64');
      console.log('[SCORING-R2.6.1] OBSERVE_ONLY', JSON.stringify({ subsets: subsets.scores }));
      console.log('[SCORING-R2.6.3] OBSERVE_ONLY', JSON.stringify({ isolation: subsets.isolation }));
      console.log('[SCORING-R2.6.2] OBSERVE_ONLY', JSON.stringify({ transitions: subsets.transitions }));
    }
    cost.writes += writes;
    const votes = new Map();
    if (photoRating != null) votes.set('photo/' + photoId, photoRating);
    if (videoRating != null) votes.set('video/' + videoId, videoRating);
    await incoming.expect(votes, replies, expected);
  }

  const assetVersion = Date.now();
  const ratePhoto = httpsCallable(participant.functions, 'ratePhoto');
  const rateVideo = httpsCallable(participant.functions, 'rateVideo');
  const photoRequest = { ownerUid: owner, photoId, assetVersion, action: 'set', rating: 5 };
  // R1.6.18. The participant's feed must discover the author before any vote.
  const photoVote = photo.collection('ratings').doc(peer);
  const deliveries = new Map();
  let lifecycle;
  let route;
  let root;
  let session;
  async function startProducers() {
    lifecycle = await startCreditLifecycle(db, peer, since, randomUUID(), { failFirst: true });
    route = lifecycle.routeFor(owner);
    root = db.collection('scoring_emulator_tests').doc(route.id);
    const initial = (await route.get()).data();
    assert.equal(initial?.score, 0.14, 'community replies must discover their author');
    assert.ok(initial.replyShadow > 0 && initial.replyShadow <= initial.score);
    session = root.collection('sessions').doc(initial.id);
    assert.ok(!initial.paths.includes(photoPub.path) && !initial.paths.includes(videoPub.path));
  }

  async function waitForDelivery(ref, expected) {
    const revision = (await ref.get()).updateTime?.toMillis() ?? null;
    const prior = deliveries.get(ref.path) ?? 0;
    const until = Date.now() + 45000;
    const job = root.collection('pending').doc(session.id);
    while (Date.now() < until) {
      const receipts = await session.collection('receipts').where('source', '==', ref.path).get();
      const receipt = receipts.docs.find(doc => doc.get('revision') === revision);
      if (receipts.size > prior && receipt) {
        const [progress, pending] = await db.getAll(route, job);
        assert.ok(!pending.get('failed'), 'automatic credit exhausted retries for ' + ref.path);
        if (!pending.exists && progress.updateTime.valueOf() >= receipt.createTime.valueOf() &&
            (expected === undefined || progress.get('score') === expected)) {
          deliveries.set(ref.path, receipts.size);
          return;
        }
      }
      await delay(150);
    }
    assert.fail('Missing automatic credit completion for ' + ref.path + ' after ' + prior);
  }

  async function setVideoRatings(enabled) {
    await videoPub.update({ ratingsEnabled: enabled });
    // syncPublishedVideoSettings projects the change asynchronously. Both
    // documents must converge before the vote can become eligible again.
    await waitForCommunityActivity(video, data => data.ratingsEnabled === enabled, 'video ratings projection');
    await waitForDelivery(video);
  }

  async function stopProducers() {
    await lifecycle?.stop();
    lifecycle = undefined;
    if (!session) return;
    await route.delete();
    const receipts = await session.collection('receipts').get();
    const cleanup = db.batch().delete(root.collection('pending').doc(session.id))
      .delete(session.collection('fixed').doc(peer)).delete(session);
    for (const receipt of receipts.docs) cleanup.delete(receipt.ref);
    await cleanup.commit();
    session = undefined;
  }

  async function certifyMediaInputs() {
    await seedPublicMediaCompliance(db, [owner, peer]);
    await profile.set({ uid: owner }, { merge: true });
    const common = { ownerUid: owner, visibility: 'PUBLIC', moderationStatus: 'APPROVED', assetVersion };
    const batch = db.batch();
    batch.set(photoPub, { ...common, photoId, isPublished: true, reactionsEnabled: true });
    batch.set(videoPub, { ...common, videoId, isPublished: true, ratingsEnabled: true });
    batch.set(photo, {
      ...common, id: photoId, mediaType: 'PHOTO', publishedAt: assetVersion, reactionsEnabled: true,
      commentsEnabled: false, reactionsCount: 0, likesCount: 0, commentsCount: 0,
    });
    batch.set(video, { ...common, id: videoId, publishedAt: assetVersion, ratingsEnabled: true });
    await batch.commit();
    await checkCredit(null, null, 2, 0.14);
    await startProducers();
    await ratePhoto(photoRequest);
    await checkCredit(5, null, 2, 0.152);
    await waitForDelivery(photoVote, 0.152);
    await rateVideo({ ownerUid: owner, videoId, rating: 5 });
    await checkCredit(5, 5, 2, 0.156);
    await waitForDelivery(videoVote, 0.156);
    const learned = (await route.get()).get('paths');
    assert.ok(learned.includes(photoPub.path) && learned.includes(videoPub.path));
    await checkCredit(5, 5, 2, 0.156, true);
    await photoPub.update({ reactionsEnabled: false });
    await checkCredit(null, 5, 2, 0.152);
    await waitForDelivery(photoPub, 0.152);
    await photoPub.update({ reactionsEnabled: true });
    await checkCredit(5, 5, 2, 0.156);
    await waitForDelivery(photoPub, 0.156);
    await setVideoRatings(false);
    await checkCredit(5, null, 2, 0.152);
    await waitForDelivery(videoPub, 0.152);
    await setVideoRatings(true);
    await checkCredit(5, 5, 2, 0.156);
    await waitForDelivery(videoPub, 0.156);

    await members[1].update({ profileVisibility: 'hidden' });
    await checkCredit(5, 5, 0, 0.153);
    await waitForDelivery(members[1], 0.153);
    await members[1].update({ profileVisibility: 'visible' });
    await checkCredit(5, 5, 2, 0.156);
    await waitForDelivery(members[1], 0.156);
    // R2.6.6. Follow both operational block paths through the automatic worker.
    // Keep one direction active while the other is revoked, then reverse roles.
    assert.equal(blocks.length, 2);
    const [forward, reverseBlock] = blocks;
    await forward.set({ isBlocked: true });
    await checkCredit(null, null, 0, 0);
    await waitForDelivery(forward, 0);
    const suspended = await summary.get();
    async function stillBlocked(ref, isBlocked) {
      await ref.set({ isBlocked });
      await checkCredit(null, null, 0, 0, true);
      await waitForDelivery(ref, 0);
      const [total, individual] = await db.getAll(summary, contributor);
      assert.ok(suspended.updateTime.isEqual(total.updateTime));
      assert.equal(individual.exists, false);
    }
    await stillBlocked(reverseBlock, true);
    await stillBlocked(forward, false);
    await stillBlocked(forward, true);
    await stillBlocked(reverseBlock, false);
    // R2.6.7. Eligibility changes while the last block is still active.
    // Releasing it must recompute from current sources, never the cached total.
    await photoPub.update({ reactionsEnabled: false });
    await checkCredit(null, null, 0, 0, true);
    await waitForDelivery(photoPub, 0);
    await members[1].update({ profileVisibility: 'hidden' });
    await checkCredit(null, null, 0, 0, true);
    await waitForDelivery(members[1], 0);
    assert.ok(suspended.updateTime.isEqual((await summary.get()).updateTime));
    await forward.delete();
    await checkCredit(null, 5, 0, 0.14);
    await waitForDelivery(forward, 0.14);
    await reverseBlock.delete();
    await checkCredit(null, 5, 0, 0.14, true);
    await waitForDelivery(reverseBlock, 0.14);
    await photoPub.update({ reactionsEnabled: true });
    await checkCredit(5, 5, 0, 0.153);
    await waitForDelivery(photoPub, 0.153);
    await members[1].update({ profileVisibility: 'visible' });
    await checkCredit(5, 5, 2, 0.156);
    await waitForDelivery(members[1], 0.156);
    console.log('[SCORING-R2.6.7] OBSERVE_ONLY blocked=0 video=0.14 media=0.153 all=0.156');
    console.log('[SCORING-R2.6.6] OBSERVE_ONLY partialUnblocks=2 blockedCredit=0 restored=0.156');
    await ratePhoto({ ...photoRequest, rating: 1 });
    await checkCredit(1, 5, 2, 0.14);
    await waitForDelivery(photoVote, 0.14);
    await ratePhoto(photoRequest);
    await checkCredit(5, 5, 2, 0.156);
    await waitForDelivery(photoVote, 0.156);
    // Simulate a vote from a superseded asset without changing its public counters.
    await videoVote.update({ assetVersion: assetVersion - 1 });
    await checkCredit(5, null, 2, 0.152);
    await waitForDelivery(videoVote, 0.152);
    await videoVote.update({ assetVersion });
    await checkCredit(5, 5, 2, 0.156);
    await waitForDelivery(videoVote, 0.156);
  }

  // R1.6.14. Restart from persisted identifiers only. The previous
  // observer cannot see any of these writes after pause() resolves.
  async function certifyQueuedCredit(run, id) {
    await reverse.pause();
    const root = db.collection('scoring_emulator_tests').doc(run);
    const session = root.collection('sessions').doc(id);
    const fixed = session.collection('fixed').doc(peer);
    const job = root.collection('pending').doc(id);
    const ids = new Set();
    const publish = (key, stage) => {
      ids.add(key);
      return publishCreditEvent(db, run, id, key, stage);
    };
    const fail = () => { throw new Error('Injected precommit failure'); };
    try {
      await assert.rejects(publish('rollback', tx => {
        tx.update(photoPub, { reactionsEnabled: false });
        fail();
      }), /Injected precommit/);
      assert.equal((await photoPub.get()).get('reactionsEnabled'), true);
      assert.equal((await job.get()).exists, false);
      assert.equal(await publish('disable', tx => tx.update(photoPub, { reactionsEnabled: false })), true);
      assert.equal(await publish('disable', fail), false);
      await publish('replace', tx => tx.update(videoVote, { assetVersion: assetVersion - 1 }));
      const workers = await Promise.all([drainCreditQueue(db, run), drainCreditQueue(db, run)]);
      const processed = workers.flat().filter(result => !result.skipped);
      assert.equal(processed.length, 1);
      assert.equal(processed[0].score, 0);
      assert.equal(processed[0].writes, 3);
      assert.equal(await publish('disable', fail), false);
      assert.deepEqual(await drainCreditQueue(db, run), []);

      await publish('restore', tx => {
        tx.update(photoPub, { reactionsEnabled: true });
        tx.update(videoVote, { assetVersion });
      });
      const now = Date.now();
      const before = (await session.get()).data();
      const [retry] = await drainCreditQueue(db, run, now, fail);
      assert.equal(retry.status, 'retry');
      assert.equal(retry.error, 'Injected precommit failure');
      assert.deepEqual((await session.get()).data(), before);
      assert.equal((await fixed.get()).exists, false);
      assert.deepEqual(await drainCreditQueue(db, run, now + 999), []);
      const [restored] = await drainCreditQueue(db, run, now + 1000);
      assert.equal(restored.score, 0.153);
      assert.equal(restored.writes, 3);

      await publish('block', tx => tx.set(blocks[0], { isBlocked: true }));
      for (const [offset, status] of [[0, 'retry'], [1000, 'retry'], [3000, 'failed']]) {
        const [result] = await drainCreditQueue(db, run, now + offset, fail);
        assert.equal(result.status, status);
      }
      assert.deepEqual(await drainCreditQueue(db, run, now + 10000), []);
      assert.equal((await job.get()).get('failed'), true);
      await publish('recheck', () => {});
      const [blocked] = await drainCreditQueue(db, run);
      assert.equal(blocked.score, 0);
      await publish('unblock', tx => tx.delete(blocks[0]));
      const [unblocked] = await drainCreditQueue(db, run);
      assert.equal(unblocked.score, 0.153);
      assert.equal((await job.get()).exists, false);
      console.log('[SCORING-R1.6.15] PASS transactional queue, deduplication, contention and retry',
        JSON.stringify({ processed, restored, blocked, unblocked }));
    } finally {
      const cleanup = db.batch().delete(job);
      for (const key of ids) cleanup.delete(session.collection('receipts').doc(key));
      await cleanup.commit();
    }
  }

  async function certifyLifecycle(expires) {
    const scope = randomUUID();
    let now = expires - 2 * CREDIT_SCAN_MS - 1;
    const options = { clock: () => now, intervalMs: 150 };
    let worker = await startCreditLifecycle(db, peer, since, scope, options);
    const target = worker.routeFor(owner);
    const state = db.collection('scoring_emulator_tests').doc(target.id);
    const initial = (await target.get()).data();
    assert.equal(initial?.score, 0.14, 'the surviving vote must independently discover its author');
    const saved = state.collection('sessions').doc(initial.id);
    const fixed = saved.collection('fixed').doc(peer);
    const job = state.collection('pending').doc(initial.id);
    async function expectCheckpoint(score) {
      const result = await waitForCommunityActivity(target,
        row => row.checkedAt === now && row.score === score, 'credit lifecycle ' + score);
      assert.equal(result.id, initial.id);
      return result;
    }
    try {
      // Remove the delivery paths to simulate a missed block event. Only the
      // independent scheduled scan can restore them and revoke the credit.
      await target.update({ paths: [] });
      await blocks[0].set({ isBlocked: true });
      assert.equal((await target.get()).get('score'), 0.14);
      now += CREDIT_SCAN_MS;
      const revoked = await expectCheckpoint(0);
      assert.ok(revoked.paths.includes(blocks[0].path));
      assert.equal((await fixed.get()).exists, false);

      await worker.stop();
      await target.update({ paths: [] });
      await blocks[0].delete();
      now = expires - 1;
      worker = await startCreditLifecycle(db, peer, since, scope, options);
      const restored = await expectCheckpoint(0.14);
      assert.equal(restored.dueAt, expires);
      assert.equal((await fixed.get()).exists, true);
      now = expires;
      const expired = await expectCheckpoint(0);
      assert.equal(expired.idleSince, expires);
      assert.equal((await fixed.get()).exists, false);

      now += CREDIT_SCAN_MS;
      const until = Date.now() + 20000;
      while ((await target.get()).exists && Date.now() < until) await delay(150);
      const stats = await worker.stop();
      assert.equal(stats.opened, 0, 'restart must reuse the stored session');
      assert.equal(stats.closed, 1);
      for (const doc of await db.getAll(saved, fixed, target, job)) assert.equal(doc.exists, false);
      assert.equal((await saved.collection('receipts').limit(1).get()).empty, true);
      console.log('[SCORING-R1.6.18] PASS discovery, missed block, restart, expiry and idle cleanup',
        JSON.stringify(stats));
    } finally {
      await worker.stop();
    }
  }

  async function certifyDurableCredit() {
    const { run, id } = incoming;
    const original = await incoming.pause();
    const restored = new Map([['photo/' + photoId, 5], ['video/' + videoId, 5]]);
    await ratePhoto(photoRequest);
    await videoVote.update({ assetVersion });
    incoming = await resumeAuthorCredit(db, run, id);
    await incoming.expect(restored, 0, 0.153);
    const recovered = await incoming.pause();
    assert.equal(recovered.writes, 2);

    incoming = await resumeAuthorCredit(db, run, id);
    await incoming.expect(restored, 0, 0.153);
    const replay = await incoming.pause();
    assert.equal(replay.writes, 0);
    assert.equal(replay.transactions, 1, 'initial dependency snapshots must not trigger redundant reads');
    await certifyQueuedCredit(run, id);

    await ratePhoto({ ownerUid: owner, photoId, assetVersion, action: 'remove' });
    await blocks[0].set({ isBlocked: true });
    incoming = await resumeAuthorCredit(db, run, id);
    await incoming.expect(new Map(), 0, 0);
    const blocked = await incoming.pause();
    assert.equal(blocked.writes, 2);
    await blocks[0].delete();

    // No active listener, new interaction or short test-only credit window.
    const { AUTHOR_RATING_WINDOW_MS } =
      await import('../../functions/lib/media/application/author-rating-observation.service.js');
    const expires = (await videoVote.get()).get('createdAt') + AUTHOR_RATING_WINDOW_MS;
    assert.deepEqual(await maintainAuthorCredits(db, run), []);
    const [active] = await maintainAuthorCredits(db, run, expires - 1);
    assert.equal(active.score, 0.14, 'only the surviving video is eligible');
    assert.equal(active.dueAt, expires);
    assert.deepEqual(await maintainAuthorCredits(db, run, expires - 1), []);
    const [expired] = await maintainAuthorCredits(db, run, expires);
    assert.equal(expired.score, 0);
    assert.equal(expired.writes, 2);
    assert.deepEqual(await maintainAuthorCredits(db, run, expires), []);
    await certifyLifecycle(expires);
    console.log('[SCORING-R1.6.14] PASS restart, missed writes and idle expiry', JSON.stringify({
      original, recovered, replay, blocked, activeReads: active.reads, expiryReads: expired.reads,
    }));
  }

  const active = { post: 0.2, comment: 0.2, citation: 0.2, nested: 0.2, creator: 0.2, participant: 0.2 };
  const none = { post: 0, comment: 0, citation: 0, nested: 0, creator: 0, participant: 0 };
  // R2.1 OBSERVE_ONLY. The mural owns this photo. Never mirror a
  // comment into the owner's separate public photo collection.
  const draft = bucket.file('users/' + owner + '/uploads/images/' + postId + '.png');
  let publishedPath;
  const { resolveCommunityFeedInteractionDelta, resolveCommunityRootCommentOrigin } =
    await import('../../functions/lib/community/community-feed-activity.policy.js');
  const { buildCommunityDiscoveryRankingCandidateV3: candidate } =
    await import('../../functions/lib/scoring/community/community-ranking-candidate-v3.policy.js');
  const trace = { mode: 'OBSERVE_ONLY', blocked: 0, restored: 0 };
  const interactionCount = data => Number(data.metrics?.interactionCount ?? 0);
  // R2.31. Mural and Photos are two reads of the same community post.
  // Check the DTO delivered to Angular, never log the temporary image URL.
  // R2.33. Use each signed-in client, not the Admin SDK, for the live window.
  const readers = [];
  const subscriptions = [];
  function stopWindow() {
    for (const unsubscribe of subscriptions.splice(0)) unsubscribe();
  }
  function startWindow() {
    assert.equal(subscriptions.length, 0);
    if (!readers.length) {
      assert.equal(creator.auth.currentUser.uid, owner);
      assert.equal(participant.auth.currentUser.uid, peer);
      assert.notEqual(owner, peer);
      for (const client of [creator, participant]) {
        const reader = clientFirestore(client.app);
        connectFirestoreEmulator(reader, HOST, FIRESTORE_PORT);
        readers.push(reader);
      }
    }
    const latest = new Map();
    let failure;
    for (const reader of readers) {
      const items = collection(reader, 'community_feed_realtime', communityId, 'items');
      subscriptions.push(onSnapshot(query(items, orderBy('eventAt', 'desc'), limit(20)),
        { includeMetadataChanges: true }, snapshot => {
          if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
          latest.set(reader, snapshot.docs.find(doc => doc.id === postId)?.data());
        }, error => { failure = error; }));
    }
    return async (expected, state = 'active') => {
      const deadline = Date.now() + 30000;
      do {
        if (failure) throw failure;
        if (readers.every(reader => {
          const item = latest.get(reader);
          return item?.postId === postId && item.state === state && item.kind === 'photo' &&
            item.metrics?.commentCount === expected;
        })) {
          for (const item of latest.values()) {
            assert.deepEqual(Object.keys(item).sort(),
              ['eventAt', 'kind', 'metrics', 'postId', 'publishedAt', 'state']);
            assert.deepEqual(Object.keys(item.metrics).sort(), ['commentCount', 'reactionCount']);
          }
          return;
        }
        await delay(100);
      } while (Date.now() < deadline);
      assert.fail('R2.33 live photo did not converge: ' + state + '/' + expected);
    };
  }

  // R2.42. Observe only each authenticated client's own opaque revision.
  async function observePrivateRevisions() {
    assert.equal(readers.length, 2);
    assert.equal(subscriptions.length, 0);
    const revisions = new Map();
    let failure;
    for (const [index, uid] of [owner, peer].entries()) {
      const ref = clientDoc(readers[index], 'direct_chat_discovery', uid);
      subscriptions.push(onSnapshot(ref, { includeMetadataChanges: true }, snapshot => {
        if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) return;
        try {
          const data = snapshot.data();
          if (snapshot.exists()) {
            assert.deepEqual(Object.keys(data).sort(), ['revision', 'version']);
            assert.equal(data.version, 1);
            assert.ok(Number.isSafeInteger(data.revision) && data.revision > 0);
          }
          revisions.set(uid, data?.revision ?? 0);
        } catch (error) { failure = error; }
      }, error => { failure = error; }));
    }
    async function waitForBoth(previous) {
      const deadline = Date.now() + 30000;
      do {
        if (failure) throw failure;
        if ([owner, peer].every(uid => revisions.has(uid) &&
            (!previous || revisions.get(uid) > previous.get(uid)))) return;
        await delay(100);
      } while (Date.now() < deadline);
      assert.fail('R2.42 private revision missing in one or both sessions');
    }
    await waitForBoth(null);
    return async (block, action) => {
      const actor = block.parent.parent.id;
      const client = actor === owner ? creator : participant;
      assert.equal(client.auth.currentUser.uid, actor);
      const previous = new Map(revisions);
      const { data } = await httpsCallable(client.functions, action)({ targetUid: block.id });
      assert.equal(data.changed, true);
      assert.equal(data.status, action === 'blockUser' ? 'blocked' : 'unblocked');
      await waitForBoth(previous);
    };
  }

  const photoStages = [];
  async function assertPhotoViews(stage, expectedCount) {
    for (const view of ['feed', 'photos']) {
      const { data } = await call(creator, 'getCommunityFeedPage', { view, limit: 12 });
      const matches = data.items.filter(item => item.postId === postId);
      assert.equal(matches.length, 1, stage + ' ' + view);
      const [item] = matches;
      assert.equal(item.kind, 'photo', view);
      assert.ok(item.image?.url, view);
      assert.equal(item.metrics.commentCount, expectedCount, view);
      assert.equal('actorUid' in item.author, false, view);
    }
    photoStages.push(stage);
  }

  async function assertCommentDelivery(expected) {
    const { data } = await call(creator, 'getCommunityFeedCommentsPage', { postId, limit: 12 });
    const matches = data.items.filter(item => item.commentId === commentId);
    assert.equal(matches.length, expected);
    assert.ok(matches.every(item => !('actorUid' in item)));
  }

  // R2.2. A single source, one isolated receipt and two independent facts:
  // an interaction happened, and the author may still receive credit for it.
  // Never publish this fixture to the community or to a profile.
  const receiptKey = createHash('sha256').update(parentRef.path).digest('hex');
  const shadow = db.collection('scoring_emulator_tests').doc(randomUUID());
  const receipt = shadow.collection('comments').doc(receiptKey);
  const distinctShadow = db.collection('scoring_emulator_tests').doc(randomUUID());
  const progressRef = distinctShadow.collection('recovery').doc('cursor');
  const receiptFor = id => distinctShadow.collection('comments').doc(
    createHash('sha256').update(posts.doc(distinctPostId).collection('comments').doc(id).path).digest('hex')
  );
  const distinctReceipts = distinctCommentIds.map(receiptFor);
  const observed = { mode: 'OBSERVE_ONLY', concurrent: 4, checkpoints: [] };
  let transition;
  async function deliverComment(injectFailure = false) {
    assert.equal(transition.after.ref.path, feed.doc(postId).path);
    assert.equal(resolveCommunityFeedInteractionDelta(transition.before.data(), transition.after.data()), 1);
    return db.runTransaction(async tx => {
      const [prior, totals, ...sources] = await tx.getAll(receipt, shadow,
        ...directRefs, comments.doc(citationId), nestedRef);
      if (!prior.exists) {
        const source = sources.find(doc => doc.ref.path === parentRef.path);
        assert.equal(source.get('communityId'), communityId);
        assert.equal(source.get('postId'), postId);
        assert.equal(source.get('commentId'), commentId);
      }
      const priorEligible = prior.get('eligible') ?? 0;
      // Only the current operational state may grant credit. A delayed
      // positive projection is historical evidence, never authorization.
      const events = communityEvidence(sources, Date.now()).toRoot;
      const eligible = Number(events.some(event => event.eventId === parentRef.path));
      const historicalDelta = Number(!prior.exists);
      const eligibleDelta = eligible - priorEligible;
      if (!historicalDelta && !eligibleDelta) return false;
      tx.set(receipt, { eligible });
      tx.set(shadow, {
        historical: (totals.get('historical') ?? 0) + historicalDelta,
        eligible: (totals.get('eligible') ?? 0) + eligibleDelta,
      });
      if (injectFailure) throw Error('R2.2 before commit');
      return true;
    }, { maxAttempts: 8 });
  }

  async function parallelDeliveries(work, count = observed.concurrent) {
    const outcomes = await Promise.allSettled(Array.from({ length: count }, (_, index) => work(index)));
    const failed = outcomes.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
    return outcomes.map(result => result.value);
  }

  // R2.6. Join the original projection version to the operational origin
  // only in this controlled fixture. Later comments may change the aggregate.
  const { communityActivityVersionKey: versionKey } =
    await import('../../functions/lib/community/sync-community-feed-activity.trigger.js');
  const mediaCopies = ['public_photos', 'public_videos'].flatMap(collection => {
    const asset = profile.collection(collection).doc(postId);
    return [asset, asset.collection('comments').doc(commentId)];
  });
  let appliedAt;
  const domainTrace = [];
  async function checkpoint(phase, eligible, expectedChanges, concurrent = false) {
    const results = concurrent ? await parallelDeliveries(() => deliverComment()) : [await deliverComment()];
    assert.equal(results.filter(Boolean).length, expectedChanges, phase);
    const versionReceipt = group.collection('versions').doc(versionKey(transition.after));
    const [state, origin, activity, ...rows] = await db.runTransaction(tx => tx.getAll(
      shadow, receipt, versionReceipt, ...directRefs, comments.doc(citationId), nestedRef, ...mediaCopies
    ), { readOnly: true });
    const sources = rows.slice(0, directRefs.length + 2);
    assert.ok(rows.slice(sources.length).every(doc => !doc.exists), phase);
    assert.equal(activity.get('applied'), true, phase);
    assert.ok(activity.get('versionAt').isEqual(transition.after.updateTime), phase);
    appliedAt ??= activity.updateTime;
    assert.ok(appliedAt.isEqual(activity.updateTime), phase);
    const now = Date.now();
    const events = communityEvidence(sources, now).toRoot;
    assert.deepEqual(events.map(event => event.eventId), eligible ? [parentRef.path] : [], phase);
    const score = prior => summarizeAuthorship(owner, events, now, prior).community;
    const credit = score(new Set());
    assert.equal(credit, eligible ? active.comment : 0, phase);
    assert.equal(score(new Set([parentRef.path])), 0, phase);
    domainTrace.push({ phase, credit });
    assert.deepEqual(state.data(), { historical: 1, eligible }, phase);
    assert.equal(origin.get('eligible'), eligible, phase);
    observed.checkpoints.push({ phase, eligible, changes: results.filter(Boolean).length });
  }

  async function replayActivityTrigger() {
    // The real handler runs only against the disposable demo group, after
    // all ordinary assertions. These are direct invocations, not broker retries.
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST, HOST + ':' + FIRESTORE_PORT);
    assert.equal(process.env.GCLOUD_PROJECT, PROJECT_ID);
    const { syncCommunityFeedActivity, communityActivityVersionKey } =
      await import('../../functions/lib/community/sync-community-feed-activity.trigger.js');
    const { db: handlerDb } = await import('../../functions/lib/firebaseApp.js');
    assert.equal(handlerDb.projectId, PROJECT_ID);
    assert.equal(transition.after.ref.path, feed.doc(postId).path);
    // The emulator itself must have delivered this version before direct replay.
    const receipt = group.collection('versions').doc(communityActivityVersionKey(transition.after));
    assert.equal((await receipt.get()).get('applied'), true);
    const before = interactionCount(await readData(group));
    const event = { id: randomUUID(), params: { communityId, itemId: postId }, data: transition };
    await parallelDeliveries(() => syncCommunityFeedActivity.run(event));
    const extra = interactionCount(await readData(group)) - before;
    assert.equal(extra, 0);
    observed.triggerExtra = extra;
    await checkpoint('late-after-delete', 0, 0, true);
    observed.historical = (await shadow.get()).get('historical');
    assert.deepEqual(domainTrace.map(row => row.phase), [
      'initial-without-consent', 'consent', 'replay', 'blocked', 'restored',
      'blocked', 'restored', 'moderated', 'late-after-removal', 'late-after-delete',
    ]);
    assert.equal(trace.uniqueGrowth, 1);
    console.log('[SCORING-R2.6] OBSERVE_ONLY', JSON.stringify({
      stages: domainTrace.length, growth: trace.uniqueGrowth, replayExtra: extra,
      authorCredits: domainTrace.map(row => row.credit), mediaCopies: 0,
    }));
    console.log('[SCORING-R2.2] concurrent deliveries', JSON.stringify(observed));
  }

  // R2.5. Direct handler calls reuse projection data and times on an isolated path.
  async function certifyRegisteredActivity([early, middle, latest]) {
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST, HOST + ':' + FIRESTORE_PORT);
    assert.equal(process.env.GCLOUD_PROJECT, PROJECT_ID);
    const { syncCommunityFeedActivity } =
      await import('../../functions/lib/community/sync-community-feed-activity.trigger.js');
    const target = db.collection('communities').doc(randomUUID());
    const ref = db.doc('community_public_feed/' + target.id + '/items/' + distinctPostId);
    const receipts = target.collection('versions');
    const snapshot = doc => ({ exists: true, ref, updateTime: doc.updateTime, data: () => doc.data() });
    const deliver = version => syncCommunityFeedActivity.run({
      id: randomUUID(), params: { communityId: target.id, itemId: ref.id },
      data: { before: snapshot(version.before), after: snapshot(version.after) },
    });
    try {
      await target.create({ source: { type: 'community' }, status: 'archived' });
      await deliver(middle);
      assert.ok((await receipts.get()).empty);
      assert.equal((await target.get()).get('metrics.interactionCount'), undefined);
      await target.update({ status: 'active', activityClosedThrough: 'invalid' });
      await assert.rejects(deliver(middle), /Invalid activity retention boundary/);
      assert.ok((await receipts.get()).empty);
      assert.equal((await target.get()).get('metrics.interactionCount'), undefined);
      await target.set({ source: { type: 'community' }, status: 'active' });
      await parallelDeliveries(() => deliver(middle));
      const saved = await target.get();
      assert.equal(saved.get('metrics.interactionCount'), 1);
      assert.ok(saved.get('lifecycle.lastMeaningfulActivityAt').isEqual(middle.after.updateTime));
      await deliver(middle);
      assert.ok(saved.updateTime.isEqual((await target.get()).updateTime));
      await deliver(early);
      const late = await target.get();
      assert.equal(late.get('metrics.interactionCount'), 2);
      assert.ok(late.get('lifecycle.lastMeaningfulActivityAt').isEqual(middle.after.updateTime));
      await deliver(latest);
      const final = await target.get();
      assert.equal(final.get('metrics.interactionCount'), 3);
      assert.ok(final.get('lifecycle.lastMeaningfulActivityAt').isEqual(latest.after.updateTime));
      assert.equal((await receipts.get()).size, 3);
      console.log('[SCORING-R2.5] registered concurrent=4 first=1 total=3 receipts=3');
    } finally {
      const cleanup = db.batch();
      for (const doc of (await receipts.get()).docs) cleanup.delete(doc.ref);
      await cleanup.delete(target).commit();
    }
  }

  // R2.4.1. Emulator-only candidate. Never write the live community here.
  async function certifyActivityReplay(versionsSeen, mode = 'sequential') {
    const [first, second, third] = versionsSeen;
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST, HOST + ':' + FIRESTORE_PORT);
    assert.equal(db.projectId, PROJECT_ID);
    // Use the same Firestore SDK instance as the backend FieldValue transforms.
    const { db: activityDb } = await import('../../functions/lib/firebaseApp.js');
    assert.equal(activityDb.projectId, PROJECT_ID);
    const target = activityDb.collection('scoring_emulator_tests').doc(randomUUID());
    const { applyCommunityFeedActivityOnce, communityActivityVersionKey } =
      await import('../../functions/lib/community/sync-community-feed-activity.trigger.js');
    const receipts = target.collection('versions');
    const apply = ({ before, after }) => applyCommunityFeedActivityOnce(target, before, after);
    function assertActivityTime(snapshot, version) {
      const clock = snapshot.get('lifecycle.lastMeaningfulActivityAt');
      assert.equal(clock.seconds, version.after.updateTime.seconds);
      assert.equal(clock.nanoseconds, version.after.updateTime.nanoseconds);
      assert.ok(snapshot.get('updatedAt').toMillis() >= clock.toMillis());
      return clock;
    }
    async function verify(version, count) {
      const results = await parallelDeliveries(() => apply(version));
      assert.equal(results.filter(Boolean).length, 1);
      const snapshot = await target.get();
      assert.equal(snapshot.get('metrics.interactionCount'), count);
      const clock = assertActivityTime(snapshot, version);
      assert.equal(await apply(first), false);
      const replay = await target.get();
      assert.ok(snapshot.updateTime.isEqual(replay.updateTime));
      assert.deepEqual(snapshot.data(), replay.data());
      return clock;
    }
    try {
      if (mode === 'gap') {
        // Save only policy inputs. Fresh processes discover the gap and close it.
        const seed = activityDb.batch();
        seed.create(target, { communityId, postId: distinctPostId, source: { type: 'community' },
          status: 'active', boundaryKey: communityActivityVersionKey(second.after) });
        const project = snapshot => {
          const { kind, status, moderationState, metrics } = snapshot.data();
          return { kind, status, moderationState, metrics: { commentCount: metrics.commentCount } };
        };
        for (const { sourcePath, before, after } of versionsSeen) {
          const key = communityActivityVersionKey(after);
          seed.create(target.collection('journal').doc(key), {
            sourcePath, path: after.ref.path,
            time: { seconds: after.updateTime.seconds, nanoseconds: after.updateTime.nanoseconds },
            previous: project(before), current: project(after),
          });
        }
        await seed.commit();
        const c = receipts.doc(communityActivityVersionKey(third.after));
        assert.equal(await apply(second), true);
        assert.equal(await apply(third), true);
        const later = await c.get();
        assert.ok(later.exists);
        const script = fileURLToPath(new URL('./community-activity-recovery.mjs', import.meta.url));
        const runWorker = promisify(execFile);
        const restart = async (...args) => {
          const { stdout: output } = await runWorker(process.execPath, [script, target.id, ...args],
            { encoding: 'utf8', timeout: 60000 });
          return JSON.parse(output.split('\n').find(line => line.startsWith('RECOVERY=')).slice(9));
        };
        const workers = await parallelDeliveries(index => restart(String(index)), 2);
        const recovery = workers.find(row => row.recovered === 1);
        assert.deepEqual(recovery, { sources: 3, recovered: 1, closed: false });
        assert.deepEqual(workers.find(row => row !== recovery),
          { sources: 3, recovered: 0, confirmed: 1, closed: false });
        assert.equal((await target.get()).get('activityClosedThrough'), undefined);
        assert.equal((await receipts.get()).size, 3);
        assert.ok((await receipts.doc(communityActivityVersionKey(first.after)).get()).exists);
        // Both processes use the same persisted target. Either may commit first.
        const closers = await parallelDeliveries(() => restart(), 2);
        const committed = { sources: 3, recovered: 0, closed: true };
        const observedClose = { ...committed, alreadyClosed: true };
        assert.equal(closers.filter(row => isDeepStrictEqual(row, committed)).length, 1);
        assert.equal(closers.filter(row => isDeepStrictEqual(row, observedClose)).length, 1);
        const closed = await target.get();
        assert.deepEqual(await restart(), observedClose);
        assert.ok(closed.updateTime.isEqual((await target.get()).updateTime));
        assertActivityTime(closed, third);
        assert.equal(closed.get('metrics.interactionCount'), 3);
        for (const version of [first, second, third]) assert.equal(await apply(version), false);
        assert.ok(closed.updateTime.isEqual((await target.get()).updateTime));
        assert.equal((await receipts.get()).size, 1);
        assert.ok(later.updateTime.isEqual((await c.get()).updateTime));
        console.log('[SCORING-R2.4.8] OBSERVE_ONLY sources=' + recovery.sources + ' recovered=' + recovery.recovered);
        console.log('[SCORING-R2.4.9] OBSERVE_ONLY processes=5 recovered=1 closed=true');
        console.log('[SCORING-R2.4.12] OBSERVE_ONLY workers=2 recovered=1 confirmed=1');
        console.log('[SCORING-R2.4.11] OBSERVE_ONLY closers=2 committed=1 alreadyClosed=1');
        console.log('[SCORING-R2.4.10] OBSERVE_ONLY alreadyClosed=true replayWrites=0');
        console.log('[SCORING-R2.4.7] OBSERVE_ONLY gapBlocked=true count=3 receipts=1');
        return;
      }
      if (mode === 'retention') {
        await target.set({ communityId, source: { type: 'community' }, status: 'active' });
        assert.equal(await apply(first), true);
        const ledger = await receipts.get();
        assert.equal(ledger.size, 1);
        const receipt = ledger.docs[0];
        const cutoff = receipt.get('versionAt');
        assert.equal(cutoff.seconds, first.after.updateTime.seconds);
        assert.equal(cutoff.nanoseconds, first.after.updateTime.nanoseconds);
        // Simulate a certified closed window on this disposable target only.
        const compact = activityDb.batch();
        compact.update(target, { activityClosedThrough: cutoff });
        compact.delete(receipt.ref);
        await compact.commit();
        const closed = await target.get();
        assert.ok((await receipts.get()).empty);
        const repeated = await parallelDeliveries(() => apply(first));
        assert.ok(repeated.every(result => result === false));
        assert.ok(closed.updateTime.isEqual((await target.get()).updateTime));
        assert.ok((await receipts.get()).empty);
        await verify(second, 2);
        assert.equal((await receipts.get()).size, 1);
        console.log('[SCORING-R2.4.6] OBSERVE_ONLY compacted=1 replayWrites=0 count=2');
        return;
      }
      if (mode === 'reverse') {
        await target.set({ communityId, source: { type: 'community' }, status: 'active' });
        assert.equal(await apply(second), true);
        const latest = await target.get();
        assertActivityTime(latest, second);
        assert.equal(latest.get('metrics.interactionCount'), 1);
        assert.equal(await apply(first), true);
        const late = await target.get();
        assertActivityTime(late, second);
        assert.equal(late.get('metrics.interactionCount'), 2);
        assert.equal((await receipts.get()).size, 2);
        assert.equal(await apply(first), false);
        assert.ok((await target.get()).updateTime.isEqual(late.updateTime));
        console.log('[SCORING-R2.4.4] OBSERVE_ONLY reverse=2 clockPreserved=true');
        return;
      }
      if (mode === 'mixed') {
        // R2.4.3. Two competing versions on a fresh aggregate, newest submitted first.
        await target.set({ communityId, source: { type: 'community' }, status: 'active' });
        const batch = [second, first, second, first];
        const deliverBatch = () => parallelDeliveries(i => apply(batch[i]), batch.length);
        const changes = await deliverBatch();
        for (const version of [first, second]) {
          assert.equal(changes.filter((changed, i) => batch[i] === version && changed).length, 1);
        }
        const saved = await target.get();
        assert.equal(saved.get('metrics.interactionCount'), 2);
        assertActivityTime(saved, second);
        const ledger = await receipts.get();
        assert.equal(ledger.size, 2);
        assert.deepEqual(await deliverBatch(), batch.map(() => false));
        const replayed = await target.get();
        assert.ok(saved.updateTime.isEqual(replayed.updateTime));
        assert.deepEqual(saved.data(), replayed.data());
        const stable = await receipts.get();
        assert.equal(stable.size, ledger.size);
        for (const [i, doc] of ledger.docs.entries()) {
          assert.equal(stable.docs[i].id, doc.id);
          assert.ok(doc.updateTime.isEqual(stable.docs[i].updateTime));
        }
        console.log('[SCORING-R2.4.3] OBSERVE_ONLY mixed=4 applied=2 replayWrites=0');
        return;
      }
      // An active but unbound or unrelated aggregate must consume no receipt.
      await target.set({ source: { type: 'community' }, status: 'active' });
      for (const binding of [undefined, randomUUID()]) {
        if (binding) await target.update({ communityId: binding });
        const unrelated = await target.get();
        assert.equal(await apply(first), false);
        assert.ok((await target.get()).updateTime.isEqual(unrelated.updateTime));
        assert.ok((await receipts.get()).empty);
      }
      await target.update({ communityId, status: 'archived' });
      const frozen = await target.get();
      assert.equal(await apply(first), false);
      assert.ok((await target.get()).updateTime.isEqual(frozen.updateTime));
      assert.ok((await receipts.get()).empty);
      await target.update({ status: 'active' });
      const initial = await verify(first, 1);
      console.log('[SCORING-R2.4.5] OBSERVE_ONLY rejected=2 unrelatedWrites=0 boundCount=1');
      const next = await verify(second, 2);
      assert.ok(next.seconds > initial.seconds ||
        (next.seconds === initial.seconds && next.nanoseconds > initial.nanoseconds));
      const versions = (await receipts.get()).size;
      assert.equal(versions, 2);
      console.log('[SCORING-R2.4.2] backend OBSERVE_ONLY archivedWrites=0');
      console.log('[SCORING-R2.4.1] OBSERVE_ONLY', JSON.stringify({
        versions, concurrent: observed.concurrent, lateReplayWrites: 0,
      }));
    } finally {
      const cleanup = activityDb.batch();
      for (const doc of (await receipts.get()).docs) cleanup.delete(doc.ref);
      if (mode === 'gap') {
        for (const name of ['journal', 'ready']) {
          for (const doc of (await target.collection(name).get()).docs) cleanup.delete(doc.ref);
        }
      }
      await cleanup.delete(target).commit();
    }
  }

  let stopDistinctOriginWatch;

  // R2.3.1. Establish identity from real callable receipts and operational
  // documents, not from a shared author or the aggregate projection counter.
  async function certifyDistinctCommentOrigins() {
    const origin = posts.doc(distinctPostId);
    const projection = feed.doc(distinctPostId);
    const commentCollection = origin.collection('comments');
    const commentRefs = distinctCommentIds.map(id => commentCollection.doc(id));
    const indexRefs = distinctCommentIds.map(id => db.doc(
      'community_feed_user_comments/' + peer + '/items/' + [communityId, distinctPostId, id].join(':')));
    const requestRefs = distinctCommentIds.map(id => db.doc('community_feed_requests/' + id));
    const commands = distinctCommentIds.map((requestId, index) => ({
      requestId, postId: distinctPostId,
      text: ['Uma primeira pergunta.', 'Outra contribuição ao debate.', 'Um complemento independente.'][index],
    }));
    await call(creator, 'createCommunityFeedPost', {
      requestId: distinctPostId, text: 'Ensaio de origens distintas.', audience: 'public_preview',
    });
    // R2.3.3. A test-only subscription, before any creation. Derive every
    // origin and receipt reference from actual Firestore document changes.
    const creations = new Map(), removals = new Set();
    let initial = false, additions = 0, observationError;
    stopDistinctOriginWatch = commentCollection.onSnapshot(snapshot => {
      try {
        if (!initial) {
          assert.equal(snapshot.size, 0);
          initial = true;
          return;
        }
        for (const change of snapshot.docChanges()) {
          const path = change.doc.ref.path;
          if (change.type === 'added') {
            additions++;
            assert.ok(!creations.has(path));
            creations.set(path, change.doc);
          } else if (change.type === 'modified' && change.doc.get('status') === 'removed') {
            removals.add(path);
          }
        }
      } catch (error) {
        observationError = error;
      }
    }, error => { observationError = error; });
    async function waitForOriginObservation(predicate, label) {
      const deadline = Date.now() + 60_000;
      do {
        if (observationError) throw observationError;
        if (predicate()) return;
        await delay(50);
      } while (Date.now() < deadline);
      assert.fail('R2.3.3 observation did not converge: ' + label);
    }
    await waitForOriginObservation(() => initial, 'empty baseline');
    const transitions = new Map();
    const activityVersions = [];
    let before = await projection.get();
    assert.equal(before.get('metrics.commentCount'), 0);
    for (const [index, command] of commands.entries()) {
      const { data } = await call(participant, 'createCommunityFeedComment', command);
      const [post, after, comment] = await db.runTransaction(tx =>
        tx.getAll(origin, projection, commentRefs[index]), { readOnly: true });
      assert.equal(data.created, true);
      assert.equal(data.deduplicated, false);
      assert.equal(data.commentId, command.requestId);
      assert.equal(data.postId, distinctPostId);
      assert.equal(comment.get('commentId'), data.commentId);
      assert.equal(comment.get('actorUid'), peer);
      assert.equal(comment.get('communityId'), communityId);
      assert.equal(comment.get('postId'), distinctPostId);
      assert.equal(comment.get('status'), 'active');
      assert.equal(data.commentCount, index + 1);
      assert.equal(post.get('metrics.commentCount'), index + 1);
      assert.equal(after.get('metrics.commentCount'), index + 1);
      const delta = resolveCommunityFeedInteractionDelta(before.data(), after.data());
      assert.equal(delta, 1);
      assert.ok(!transitions.has(comment.ref.path));
      transitions.set(comment.ref.path, delta);
      activityVersions.push({ before, after, sourcePath: comment.ref.path });
      before = after;
    }
    await certifyRegisteredActivity(activityVersions);
    await certifyActivityReplay(activityVersions);
    await certifyActivityReplay(activityVersions, 'mixed');
    await certifyActivityReplay(activityVersions, 'reverse');
    await certifyActivityReplay(activityVersions, 'retention');
    await certifyActivityReplay(activityVersions, 'gap');
    // Replay an earlier receipt after another legitimate comment has advanced
    // the projection. The receipt's historical count is not the current count.
    const { data: replay } = await call(participant, 'createCommunityFeedComment', commands[1]);
    assert.equal(replay.deduplicated, true);
    assert.equal(replay.created, false);
    assert.equal(replay.commentId, distinctCommentIds[1]);
    assert.equal(replay.commentCount, 2);
    const [post, after, ...evidence] = await db.runTransaction(tx =>
      tx.getAll(origin, projection, ...commentRefs, ...indexRefs, ...requestRefs), { readOnly: true });
    assert.equal(post.get('metrics.commentCount'), 3);
    assert.equal(after.get('metrics.commentCount'), 3);
    assert.equal(resolveCommunityFeedInteractionDelta(before.data(), after.data()), 0);
    assert.equal(transitions.size, 3);
    assert.equal(transitions.get(commentRefs[1].path), 1);
    assert.deepEqual([...transitions.keys()].sort(), commentRefs.map(ref => ref.path).sort());
    for (const [index, id] of distinctCommentIds.entries()) {
      const comment = evidence[index];
      const userIndex = evidence[index + distinctCommentIds.length];
      const request = evidence[index + 2 * distinctCommentIds.length];
      for (const snapshot of [comment, userIndex, request]) {
        assert.equal(snapshot.get('commentId'), id);
        assert.equal(snapshot.get('actorUid'), peer);
        assert.equal(snapshot.get('communityId'), communityId);
        assert.equal(snapshot.get('postId'), distinctPostId);
      }
      assert.equal(request.get('kind'), 'comment_create');
      assert.equal(request.get('commentCount'), index + 1);
    }
    const allComments = await commentCollection.get();
    assert.deepEqual(allComments.docs.map(doc => doc.id).sort(), [...distinctCommentIds].sort());
    console.log('[SCORING-R2.3.1] distinct comment origins', JSON.stringify({
      mode: 'OBSERVE_ONLY', origins: transitions.size, actors: 1, replay: 1,
      operationalCount: post.get('metrics.commentCount'), projectedCount: after.get('metrics.commentCount'),
      historicalReplayCount: replay.commentCount,
    }));
    await waitForOriginObservation(() => creations.size >= 3, 'real comment creations');
    const origins = new Map();
    for (const created of creations.values()) {
      const receipt = await db.collection('community_feed_requests').doc(created.id).get();
      const resolved = resolveCommunityRootCommentOrigin(
        created.ref.path, created.data(), receipt.ref.path, receipt.data()
      );
      assert.ok(resolved);
      assert.equal(resolved.projectionPath, projection.path);
      origins.set(resolved.sourcePath, resolved);
    }
    assert.deepEqual([...origins.keys()].sort(), commentRefs.map(ref => ref.path).sort());
    const runConcurrentRecovery = await certifyDistinctDeliveries(
      origin, projection, commentRefs, requestRefs, transitions, origins);
    await waitForOriginObservation(() => removals.has(commentRefs[1].path), 'real moderation');
    assert.equal(additions, 3);
    assert.deepEqual([...removals], [commentRefs[1].path]);
    stopDistinctOriginWatch();
    stopDistinctOriginWatch = undefined;
    console.log('[SCORING-R2.3.3] observed operational origins', JSON.stringify({
      mode: 'OBSERVE_ONLY', observed: additions, resolved: origins.size, modifiedByModeration: removals.size,
      anonymousProjectionRequiredForIdentity: false,
    }));
    await runConcurrentRecovery();
  }

  // R2.3.2. Deliver identified origins, not anonymous projection increments.
  // This intentionally isolated ledger never authorizes production credit.
  async function certifyDistinctDeliveries(origin, projection, commentRefs, requestRefs, transitions, origins) {
    assert.equal(db.projectId, PROJECT_ID);
    function blockRevision(snapshot) {
      return snapshot.exists ? [snapshot.updateTime.seconds, snapshot.updateTime.nanoseconds].join(':') : null;
    }
    const auditRefs = distinctCommentIds.map(id => db.collection('community_feed_audit').doc('comment-' + id));
    async function deliverBatch(indices, useAudit = false, measurement = null, maxAttempts = 8) {
      const unique = [...new Set(indices)].sort((a, b) => a - b);
      const proofRefs = useAudit ? auditRefs : requestRefs;
      return db.runTransaction(async tx => {
        const refs = [distinctShadow, group, ...members, ...users, ...blocks, origin, projection,
          ...unique.flatMap(index => [distinctReceipts[index], commentRefs[index], proofRefs[index]])];
        if (measurement) {
          measurement.attempts++;
          measurement.reads += refs.length;
        }
        const [totals, community, first, second, author, actor, actorBlock, targetBlock,
          post, projected, ...rows] = await tx.getAll(...refs);
        // On retry the final attempt replaces the previous observation.
        if (measurement) measurement.blockRevision = blockRevision(actorBlock);
        const accountsEligible = eligible(author.data(), owner) && eligible(actor.data(), peer);
        const blocked = isBilateralBlockActive({ actorBlock: actorBlock.data(), targetBlock: targetBlock.data() });
        const now = Date.now();
        let historicalDelta = 0, eligibleDelta = 0, changed = 0;
        for (const [offset, index] of unique.entries()) {
          const [prior, source, proof] = rows.slice(3 * offset, 3 * offset + 3);
          const path = commentRefs[index].path;
          const resolved = resolveCommunityRootCommentOrigin(
            source.ref.path, source.data(), proof.ref.path, proof.data()
          );
          if (useAudit) {
            // Recovery does not depend on the listener's in-memory maps or
            // the expired operational request. Validate the durable evidence.
            assert.deepEqual(resolved, { sourcePath: path, projectionPath: projection.path });
          } else {
            // R2.3.1/R2.3.3: resolve identity independently of aggregate growth.
            assert.equal(transitions.get(path), 1);
            assert.ok(origins.has(path));
            assert.deepEqual(resolved, origins.get(path));
          }
          for (const record of [source, proof]) {
            assert.equal(record.get('commentId'), distinctCommentIds[index]);
            assert.equal(record.get('postId'), distinctPostId);
            assert.equal(record.get('communityId'), communityId);
            assert.equal(record.get('actorUid'), peer);
          }
          assert.equal(proof.get(useAudit ? 'action' : 'kind'),
            useAudit ? 'community-feed-comment-created' : 'comment_create');
          assert.equal(source.get('replyToCommentId'), null);
          if (prior.exists) assert.equal(prior.get('sourcePath'), path);
          const events = responseEvidence({
            community: community.data(), communityId, post: post.data(), projection: projected.data(),
            parent: source.data(), reply: source.data(), kind: 'comment',
            authorMember: first.data(), actorMember: second.data(), accountsEligible, blocked,
          }, owner, now);
          const current = Number(events.some(event => event.eventId === path));
          const initial = Number(!prior.exists);
          const difference = current - (prior.get('eligible') ?? 0);
          if (!initial && !difference) continue;
          tx.set(distinctReceipts[index], { sourcePath: path, eligible: current });
          historicalDelta += initial;
          eligibleDelta += difference;
          changed++;
        }
        if (changed) tx.set(distinctShadow, {
          historical: (totals.get('historical') ?? 0) + historicalDelta,
          eligible: (totals.get('eligible') ?? 0) + eligibleDelta,
        });
        return changed;
      }, { maxAttempts });
    }

    async function assertDistinctLedger(expected) {
      const [total, ...rows] = await db.getAll(distinctShadow, ...distinctReceipts);
      assert.deepEqual(rows.map(row => row.exists ? row.get('eligible') : null), expected);
      assert.deepEqual(total.data(), {
        historical: expected.filter(value => value !== null).length,
        eligible: expected.reduce((sum, value) => sum + (value ?? 0), 0),
      });
      for (const [index, row] of rows.entries()) {
        if (row.exists) assert.equal(row.get('sourcePath'), commentRefs[index].path);
      }
    }

    // Oldest origin arrives in the same batch as a duplicate of the newest.
    // Across all concurrent overlapping batches, the missing middle origin
    // may be admitted only once.
    assert.equal(await deliverBatch([2]), 1);
    await assertDistinctLedger([null, null, 1]);
    assert.equal(await deliverBatch([2, 0, 2]), 1);
    await assertDistinctLedger([1, null, 1]);
    const outcomes = await Promise.allSettled([
      [1, 2], [0, 1], [1], [2, 1, 0],
    ].map(indices => deliverBatch(indices)));
    const failure = outcomes.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
    const concurrentChanges = outcomes.reduce((sum, result) => sum + result.value, 0);
    assert.equal(concurrentChanges, 1);
    await assertDistinctLedger([1, 1, 1]);
    assert.equal(await deliverBatch([2, 1, 0, 0]), 0);

    await call(creator, 'moderateCommunityFeedComment', {
      requestId: distinctRemoveId, postId: distinctPostId, commentId: distinctCommentIds[1],
      action: 'remove', reason: 'Viola as regras da Comunidade.',
    });
    const [operational, visible, ...sources] = await db.getAll(origin, projection, ...commentRefs);
    assert.equal(operational.get('metrics.commentCount'), 2);
    assert.equal(visible.get('metrics.commentCount'), 2);
    assert.deepEqual(sources.map(source => source.get('status')), ['active', 'removed', 'active']);
    assert.equal(await deliverBatch([2, 1, 0, 1]), 1);
    await assertDistinctLedger([1, 0, 1]);
    assert.equal(await deliverBatch([1, 1]), 0, 'late positive delivery cannot restore eligibility');
    await assertDistinctLedger([1, 0, 1]);
    console.log('[SCORING-R2.3.2] distinct deliveries', JSON.stringify({
      mode: 'OBSERVE_ONLY', initialOrder: [2, 0, 1], concurrent: outcomes.length,
      concurrentChanges, historical: 3, eligible: 2, perOrigin: [1, 0, 1], projectedCount: 2,
    }));

    // R2.3.4. The operational requests are expirable, not durable evidence.
    // Simulate physical TTL deletion only inside this disposable fixture.
    const { COMMUNITY_OPERATIONAL_REQUEST_RETENTION_DAYS } =
      await import('../../functions/lib/community/community-operational-retention.policy.js');
    const retentionDays = COMMUNITY_OPERATIONAL_REQUEST_RETENTION_DAYS.high_volume_idempotency;
    const requests = await db.getAll(...requestRefs);
    for (const request of requests) {
      assert.equal(request.get('retentionClass'), 'high_volume_idempotency');
      assert.equal(request.get('expiresAt').toMillis() - request.get('createdAt'), retentionDays * 86_400_000);
    }
    const expiration = db.batch();
    for (const ref of requestRefs) expiration.delete(ref);
    await expiration.commit();
    assert.ok((await db.getAll(...requestRefs)).every(doc => !doc.exists));
    assert.equal(await deliverBatch([2, 1, 0, 1], true), 0);
    await assertDistinctLedger([1, 0, 1]);

    // Lose only the experimental derived state, not operational origins.
    const lost = db.batch();
    for (const ref of [distinctShadow, ...distinctReceipts]) lost.delete(ref);
    await lost.commit();
    assert.ok((await db.getAll(distinctShadow, ...distinctReceipts)).every(doc => !doc.exists));
    assert.equal(await deliverBatch([2, 0, 1, 0], true), 3);
    await assertDistinctLedger([1, 0, 1]);
    assert.equal(await deliverBatch([1, 2, 0], true), 0);
    await assertDistinctLedger([1, 0, 1]);
    console.log('[SCORING-R2.3.4] audit recovery', JSON.stringify({
      mode: 'OBSERVE_ONLY', retentionDays, expiredReceipts: requests.length,
      recovered: 3, historical: 3, eligible: 2, perOrigin: [1, 0, 1], replayWrites: 0,
    }));

    // R2.3.5. A single worker scans this fixed partition. A crash after
    // ledger commit must leave the page safe to repeat before advancing.
    const reset = db.batch();
    for (const ref of [distinctShadow, ...distinctReceipts]) reset.delete(ref);
    await reset.commit();
    const pageSize = 2;
    const measurements = [];
    async function recoverPage(interrupt = false, maxAttempts = 8) {
      const progress = await progressRef.get();
      if (progress.get('done')) return null;
      const cursor = progress.get('lastId');
      let query = origin.collection('comments').orderBy(FieldPath.documentId()).limit(pageSize);
      if (cursor) query = query.startAfter(cursor);
      const page = await query.get();
      const indices = page.docs.map(doc => distinctCommentIds.indexOf(doc.id));
      assert.ok(indices.every(index => index >= 0), 'unexpected origin in isolated fixture');
      const cost = { size: page.size, attempts: 0, reads: 1 + page.size };
      const changes = page.empty ? 0 : await deliverBatch(indices, true, cost, maxAttempts);
      assert.ok(page.size <= pageSize);
      assert.ok(cost.reads <= 1 + pageSize + cost.attempts * (10 + 3 * pageSize));
      measurements.push({ ...cost, changes });
      if (interrupt) throw Error('R2.3.5 after ledger commit');
      await progressRef.set({ lastId: page.docs.at(-1)?.id ?? cursor ?? null, done: page.size < pageSize });
      return changes;
    }
    await assert.rejects(recoverPage(true), /R2.3.5 after ledger commit/);
    assert.equal((await progressRef.get()).exists, false);
    assert.equal((await distinctShadow.get()).get('historical'), 2);
    assert.equal(await recoverPage(), 0);
    const checkpoint = await progressRef.get();
    assert.equal(checkpoint.get('lastId'), [...distinctCommentIds].sort()[1]);
    assert.equal(checkpoint.get('done'), false);
    assert.equal(await recoverPage(), 1);
    assert.equal(await recoverPage(), null);
    assert.deepEqual(measurements.map(row => row.size), [2, 2, 1]);
    assert.deepEqual(measurements.map(row => row.changes), [2, 0, 1]);
    await assertDistinctLedger([1, 0, 1]);
    console.log('[SCORING-R2.3.5] paged recovery', JSON.stringify({
      mode: 'OBSERVE_ONLY', pageSize, measurements, historical: 3, eligible: 2,
    }));

    // R2.3.6. Run after the three-origin observer has closed. Both writes
    // land behind the cursor, where a forward-only scan cannot see them.
    return async function runConcurrentRecovery() {
      const clear = db.batch();
      for (const ref of [progressRef, distinctShadow, ...distinctReceipts]) clear.delete(ref);
      await clear.commit();
      assert.equal(await recoverPage(), 2);
      const cursor = (await progressRef.get()).get('lastId');
      const target = distinctCommentIds.findIndex((id, i) => i !== 1 && id <= cursor);
      assert.ok(target >= 0);
      const newId = '00000000-0000-0000-' + randomUUID().slice(19);
      assert.ok(newId < cursor);
      distinctCommentIds.push(newId);
      distinctReceipts.push(receiptFor(newId));
      commentRefs.push(origin.collection('comments').doc(newId));
      auditRefs.push(db.collection('community_feed_audit').doc('comment-' + newId));
      const writes = await Promise.allSettled([
        call(participant, 'createCommunityFeedComment', {
          requestId: newId, postId: distinctPostId, text: 'Contribuição durante a reconstrução.',
        }),
        call(creator, 'moderateCommunityFeedComment', {
          requestId: concurrentRemoveId, postId: distinctPostId, commentId: distinctCommentIds[target],
          action: 'remove', reason: 'Viola as regras da Comunidade.',
        }),
      ]);
      for (const result of writes) if (result.status === 'rejected') throw result.reason;
      assert.equal(await recoverPage(), 1);
      await assertDistinctLedger([1, 0, 1, null]);
      const [post, projected, ...current] = await db.getAll(origin, projection, ...commentRefs);
      for (const row of [post, projected]) assert.equal(row.get('metrics.commentCount'), 2);
      const expected = [1, 0, 1, 1];
      expected[target] = 0;
      assert.deepEqual(current.map(row => Number(row.get('status') === 'active')), expected);

      // A bounded second pass over the now stable partition reconciles both
      // identities even though the eligible total did not move.
      async function rescan() {
        await progressRef.delete();
        let changes = 0;
        for (let page = 0; page < 3; page++) changes += await recoverPage();
        assert.equal(await recoverPage(), null);
        await assertDistinctLedger(expected);
        return changes;
      }
      const repaired = await rescan();
      assert.equal(repaired, 2);
      const replayChanges = await rescan();
      assert.equal(replayChanges, 0);
      console.log('[SCORING-R2.3.6] concurrent recovery', JSON.stringify({
        mode: 'OBSERVE_ONLY', repaired, replayChanges, historical: 4, eligible: 2,
      }));

      // R2.3.7. Fixed four-origin fixture, one changing eligibility dependency.
      // Only a complete quiet pass can validate the experimental result.
      const passLimit = 2, pagesPerPass = 3, attemptLimit = 2;
      const maxReads = passLimit * (1 + pagesPerPass * (2 + pageSize + attemptLimit * 16));
      async function boundedRecovery(afterPage, beforePage) {
        const start = measurements.length;
        let probes = 0, pending = true;
        async function revision() {
          probes++;
          const snapshot = await blocks[0].get();
          return blockRevision(snapshot);
        }
        for (let pass = 0; pass < passLimit && pending; pass++) {
          await progressRef.delete();
          let previous = await revision();
          let dirty = false;
          for (let page = 0; page < pagesPerPass; page++) {
            if (beforePage) await beforePage(pass, page);
            const changes = await recoverPage(false, attemptLimit);
            assert.notEqual(changes, null);
            if (afterPage) await afterPage(pass, page);
            const current = await revision();
            const row = measurements.at(-1);
            if (previous !== current || (row.size && row.blockRevision !== previous)) dirty = true;
            previous = current;
          }
          const last = measurements.at(-1);
          pending = dirty || last.size === pageSize;
        }
        const pages = measurements.slice(start);
        const reads = probes + pages.reduce((sum, row) => sum + row.reads, 0);
        assert.ok(reads <= maxReads);
        assert.ok(pages.every(row => row.attempts <= attemptLimit));
        return { pending, pages: pages.length, reads, changes: pages.reduce((sum, row) => sum + row.changes, 0) };
      }
      let mutations = 0;
      const busy = await boundedRecovery(async () => {
        if (++mutations % 2) await blocks[0].set({ isBlocked: true });
        else await blocks[0].delete();
      });
      assert.equal(mutations, 6);
      assert.equal(busy.pending, true);
      assert.equal(busy.pages, 6);
      await blocks[0].set({ isBlocked: true });
      const blocked = await boundedRecovery();
      assert.equal(blocked.pending, false);
      assert.equal(blocked.pages, 3);
      await assertDistinctLedger([0, 0, 0, 0]);
      await blocks[0].delete();
      const restored = await boundedRecovery();
      assert.equal(restored.pending, false);
      assert.equal(restored.changes, 2);
      await assertDistinctLedger(expected);
      const replay = await boundedRecovery();
      assert.equal(replay.pending, false);
      assert.equal(replay.changes, 0);
      await assertDistinctLedger(expected);
      console.log('[SCORING-R2.3.7] bounded recovery', JSON.stringify({
        mode: 'OBSERVE_ONLY', maxReads, mutations, busy, blocked, restored, replay,
      }));

      // R2.3.8. Both external probes see absence. Only the transaction
      // processing the first page sees the temporary restriction.
      const transient = await boundedRecovery(
        async (pass, page) => {
          if (pass || page) return;
          assert.equal((await distinctReceipts[3].get()).get('eligible'), 0);
          await blocks[0].delete();
        },
        async (pass, page) => {
          if (!pass && !page) await blocks[0].set({ isBlocked: true });
        }
      );
      assert.equal(transient.pages, 6);
      assert.equal(transient.pending, false);
      assert.ok(transient.changes >= 2);
      await assertDistinctLedger(expected);
      const stable = await boundedRecovery();
      assert.equal(stable.pages, 3);
      assert.equal(stable.pending, false);
      assert.equal(stable.changes, 0);
      await assertDistinctLedger(expected);
      console.log('[SCORING-R2.3.8] transient block', JSON.stringify({
        mode: 'OBSERVE_ONLY', transient, stable, historical: 4, eligible: 2,
      }));
    };
  }

  async function traceRootComment() {
    const origin = posts.doc(postId), projection = feed.doc(postId);
    const [initial, before] = await db.getAll(group, projection);
    assert.equal(before.get('kind'), 'photo');
    publishedPath = before.get('image.storagePath');
    assert.ok(publishedPath.startsWith('users/' + owner + '/published/images/' + postId + '/'));
    assert.equal((await bucket.file(publishedPath).exists())[0], true);
    assert.equal(before.get('metrics.commentCount'), 0);
    const live = startWindow();
    await live(0);
    await assertPhotoViews('initial', 0);
    const command = { requestId: commentId, postId, text: 'Uma pergunta sobre o tema.' };
    const created = await call(participant, 'createCommunityFeedComment', command);
    const replay = await call(participant, 'createCommunityFeedComment', command);
    assert.equal(created.data.created, true);
    assert.equal(replay.data.deduplicated, true);
    assert.equal(replay.data.commentId, commentId);
    const baseline = interactionCount(initial.data());
    await waitForCommunityActivity(group, value => interactionCount(value) > baseline, 'R2.1 photo comment');
    const [current, root, after, comment, index, standalone, copy] = await db.runTransaction(tx =>
      tx.getAll(group, origin, projection, parentRef,
        db.doc('community_feed_user_comments/' + peer + '/items/' + [communityId, postId, commentId].join(':')),
        profile.collection('public_photos').doc(postId),
        profile.collection('public_photos').doc(postId).collection('comments').doc(commentId)),
    { readOnly: true });
    transition = { before, after };
    assert.equal(comment.get('actorUid'), peer);
    assert.equal(comment.get('postId'), postId);
    assert.equal(index.get('commentId'), commentId);
    assert.equal(root.get('actorUid'), owner);
    assert.equal(root.get('image.storagePath'), publishedPath);
    for (const doc of [root, after]) assert.equal(doc.get('metrics.commentCount'), 1);
    assert.equal(standalone.exists, false);
    assert.equal(copy.exists, false);
    assert.equal(interactionCount(current.data()) - baseline, 1);
    const now = Date.now();
    const first = candidate({ rawCommunity: initial.data(), rawDiscovery: {}, now });
    const next = candidate({ rawCommunity: current.data(), rawDiscovery: { rankingCandidate: first }, now });
    assert.equal(next.activityDelta.interactionGrowth, 1);
    assert.equal(candidate({ rawCommunity: current.data(), rawDiscovery: { rankingCandidate: next }, now })
      .activityDelta.interactionGrowth, 0);
    assert.equal(resolveCommunityFeedInteractionDelta(after.data(), after.data()), 0);
    // Re-evaluate the exact same transition in memory. No second trigger write.
    const deliveries = [created.data, replay.data].map(receipt => ({
      path: db.doc('community_feed_posts/' + receipt.communityId + '/items/' + receipt.postId +
        '/comments/' + receipt.commentId).path,
      delta: resolveCommunityFeedInteractionDelta(before.data(), after.data()),
    }));
    const unique = new Map(deliveries.map(({ path, delta }) => [path, delta]));
    assert.equal(unique.size, 1);
    assert.equal(unique.get(parentRef.path), 1);
    Object.assign(trace, { requests: 2, comments: 1, standalonePhotos: 0,
      growth: next.activityDelta.interactionGrowth, rawReplaySum: deliveries[0].delta + deliveries[1].delta,
      uniqueGrowth: unique.get(parentRef.path) });
    await assertCommentDelivery(1);
    await live(1);
    await assertPhotoViews('replay', 1);
    stopWindow();
  }

  async function revoke(label, change, restore) {
    await change();
    assert.deepEqual(await observe(), none, label);
    await expectCommunity(false);
    await restore();
    assert.deepEqual(await observe(), active, 'restored ' + label);
    await expectCommunity(true);
  }

  try {
    // Subscribe before any of the new item, comment or rating IDs are known to the observers.
    incoming = await observeAuthorCredit(db, owner, peer, since);
    reverse = await observeAuthorCredit(db, peer, owner, since);
    await expectCommunity(false);
    const consent = { profileVisibility: 'visible', profileVisibilityPolicyVersion: 1 };
    const membership = {
      uid: peer, status: 'active', role: 'member', joinedAt: Date.now(), updatedAt: Date.now(), ...consent,
    };
    await members[1].set(membership);
    await draft.save(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64'),
      { resumable: false, metadata: { contentType: 'image/png' } });
    await call(creator, 'createCommunityFeedPost', {
      requestId: postId, text: 'Tema para o debate.', audience: 'public_preview', imageUploadPath: draft.name,
    });
    await call(participant, 'createCommunityFeedPost', {
      requestId: answerId, text: 'Minha resposta ao tema.', audience: 'public_preview', replyToPostId: postId,
    });
    await traceRootComment();
    await assert.rejects(deliverComment(true), /R2.2 before commit/);
    assert.ok((await db.getAll(shadow, receipt)).every(doc => !doc.exists));
    await checkpoint('initial-without-consent', 0, 1, true);
    await call(creator, 'createCommunityFeedComment', {
      requestId: citationId, postId, text: 'Resposta com referência.', replyToCommentId: commentId,
    });
    await call(creator, 'createCommunityFeedCommentReply', {
      requestId: nestedId, postId, commentId, text: 'Complemento da resposta.',
    });
    assert.deepEqual(await observe(), none, 'no disclosure');
    await group.update({ membershipDisclosure: { profileMembership: 'opt_in', policyVersion: 1 } });
    await members[0].update(consent);
    assert.deepEqual(await observe(), active, 'direct recipients and distinct participants');
    await expectCommunity(true);
    const events = communityEvidence(await db.getAll(...directRefs, comments.doc(citationId), nestedRef), Date.now()).toRoot;
    assert.deepEqual(events.map(event => event.eventId), [parentRef.path]);
    assert.equal(summarizeAuthorship(owner, [...events, ...events], Date.now(), new Set()).community, active.comment);
    trace.authorShadow = active.comment;
    await checkpoint('consent', 1, 1, true);
    await checkpoint('replay', 1, 0, true);
    // Use document references independently of the event IDs built by the adapter.
    const prior = new Set([posts.doc(answerId).path, comments.doc(citationId).path]);
    assert.deepEqual(await observe(prior), { ...none, comment: 0.2, nested: 0.2 },
      'another path from the same actor must not increase either combined total');
    prior.add(parentRef.path);
    prior.add(nestedRef.path);
    assert.deepEqual(await observe(prior), none, 'full replay');
    console.log('[SCORING-R1.6.2] PASS partial and full replay of operational paths');
    // R2.36. Blocking changes delivery to this viewer, not the global total.
    const countBeforeBlocks = (await feed.doc(postId).get()).get('metrics.commentCount');
    assert.ok(Number.isInteger(countBeforeBlocks) && countBeforeBlocks > 0);
    const changeBlock = await observePrivateRevisions();
    for (const block of blocks) {
      await revoke('bilateral block', async () => {
        await changeBlock(block, 'blockUser');
        await assertCommentDelivery(0);
        await assertPhotoViews('blocked', countBeforeBlocks);
        await checkpoint('blocked', 0, 1);
        trace.blocked++;
      }, async () => {
        await changeBlock(block, 'unblockUser');
        await assertCommentDelivery(1);
        await assertPhotoViews('restored', countBeforeBlocks);
        await checkpoint('restored', 1, 1);
        trace.restored++;
      });
    }
    stopWindow();
    console.log('[SCORING-R2.42] sessions=2 directions=2 transitions=4 opaque=1');
    for (const member of members) {
      await revoke('hidden membership', () => member.update({ profileVisibility: 'hidden' }),
        () => member.update(consent));
    }
    await revoke('exit', () => members[1].delete(), () => members[1].set(membership));
    await revoke('incomplete account', () => users[1].update({ profileCompleted: false }),
      () => users[1].update({ profileCompleted: true }));
    await revoke('restricted projection', () => feed.doc(postId).update({ audience: 'members_only' }),
      () => feed.doc(postId).update({ audience: 'public_preview' }));
    await group.update({ 'membershipDisclosure.policyVersion': 2 });
    for (const member of members) {
      assert.deepEqual(await observe(), none, 'stale consent');
      await expectCommunity(false);
      await member.update({ profileVisibilityPolicyVersion: 2 });
    }
    assert.deepEqual(await observe(), active, 'renewed consent');
    await expectCommunity(true);
    await certifyMediaInputs();
    const beforeRemoval = await feed.doc(postId).get();
    const liveModeration = startWindow();
    await liveModeration(beforeRemoval.get('metrics.commentCount'));
    await call(creator, 'moderateCommunityFeedComment', {
      requestId: removeId, postId, commentId, action: 'remove', reason: 'Viola as regras da Comunidade.',
    });
    assert.deepEqual(await observe(), { ...none, post: 0.2, creator: 0.2 }, 'only post reply survives');
    const [removed, reduced, operational] = await db.getAll(parentRef, feed.doc(postId), posts.doc(postId));
    assert.equal(removed.get('status'), 'removed');
    const remaining = beforeRemoval.get('metrics.commentCount') - 1;
    assert.equal(reduced.get('metrics.commentCount'), remaining);
    assert.equal(operational.get('metrics.commentCount'), remaining);
    assert.equal(resolveCommunityFeedInteractionDelta(beforeRemoval.data(), reduced.data()), 0);
    await assertCommentDelivery(0);
    await liveModeration(remaining);
    // R2.34. Deliver the older, higher count after both clients saw moderation.
    assert.equal(process.env.FIRESTORE_EMULATOR_HOST, HOST + ':' + FIRESTORE_PORT);
    const { db: realtimeDb } = await import('../../functions/lib/firebaseApp.js');
    assert.equal(realtimeDb.projectId, PROJECT_ID);
    const { syncCommunityFeedRealtime } =
      await import('../../functions/lib/community/sync-community-feed-realtime.trigger.js');
    const realtime = db.doc('community_feed_realtime/' + communityId + '/items/' + postId);
    const stable = await realtime.get();
    assert.equal(stable.get('metrics.commentCount'), remaining);
    assert.ok(!beforeRemoval.updateTime.isEqual(reduced.updateTime));
    await syncCommunityFeedRealtime.run({
      id: randomUUID(), params: { communityId, postId },
      data: { before: transition.after, after: beforeRemoval },
    });
    const replayed = await realtime.get();
    assert.equal(replayed.get('metrics.commentCount'), remaining);
    assert.ok(replayed.updateTime.isEqual(stable.updateTime));
    console.log('[SCORING-R2.34] delayed=1 staleWrites=0');
    // R2.35. Simulate a delayed delete after the source exists again.
    assert.equal(stable.get('state'), 'active');
    await syncCommunityFeedRealtime.run({
      id: randomUUID(), params: { communityId, postId },
      data: { before: beforeRemoval, after: { exists: false, data: () => undefined } },
    });
    const afterDelayedDelete = await realtime.get();
    assert.equal(afterDelayedDelete.get('state'), 'active');
    assert.equal(afterDelayedDelete.get('metrics.commentCount'), remaining);
    assert.ok(afterDelayedDelete.updateTime.isEqual(stable.updateTime));
    console.log('[SCORING-R2.35] delayedDelete=1 staleWrites=0 active=1');
    await assertPhotoViews('moderated', remaining);
    stopWindow();
    console.log('[SCORING-R2.33] sessions=2 checkpoints=4 replay=1 moderated=1');
    await checkpoint('moderated', 0, 1, true);
    await checkpoint('late-after-removal', 0, 0, true);
    await checkCredit(5, 5, 1, 0.156, true);
    await waitForDelivery(parentRef, 0.156);
    await reverse.expect(new Map(), 0, 0);
    await call(creator, 'moderateCommunityFeedPost', { requestId: deleteId, postId, action: 'delete_own' });
    assert.deepEqual(await observe(), none, 'deleted root');
    await checkCredit(5, 5, 0, 0.153);
    await waitForDelivery(posts.doc(postId), 0.153);
    await ratePhoto({ ownerUid: owner, photoId, assetVersion, action: 'remove' });
    await checkCredit(null, 5, 0, 0.14);
    await waitForDelivery(photoVote, 0.14);
    console.log('[SCORING-R1.6.16] PASS Firestore producers without live credit listeners',
      JSON.stringify({ sources: deliveries.size, deliveries: [...deliveries.values()].reduce((a, b) => a + b, 0) }));
    await videoVote.update({ assetVersion: assetVersion - 1 });
    await checkCredit(null, null, 0, 0);
    await waitForDelivery(videoVote, 0);
    const { completed, retries } = (await route.get()).data();
    assert.ok(completed > 0 && retries > 0, 'the worker must recover the injected failure');
    console.log('[SCORING-R1.6.17] PASS automatic discovery, processing and retry',
      JSON.stringify({ completed, retries }));
    await stopProducers();
    assert.equal(cost.reads, 21 * cost.attempts);
    console.log('[SCORING-R1.6.12] PASS operational ratings and community responses', JSON.stringify(cost));
    await certifyDurableCredit();
    await replayActivityTrigger();
    await certifyDistinctCommentOrigins();
    assert.deepEqual(photoStages, [
      'initial', 'replay', 'blocked', 'restored', 'blocked', 'restored', 'moderated',
    ]);
    console.log('[SCORING-R2.36] directions=2 views=2 blocked=2 restored=2');
    console.log('[SCORING-R2.31] OBSERVE_ONLY views=2 stages=' + photoStages.length + ' replay=1 standalone=0');
    console.log('[SCORING-R2.1] photo comment', JSON.stringify({ ...trace, moderated: true, deleted: true }));
    console.log('[SCORING-R1.6.1] PASS four paths, deduplication and independent revocations');
  } finally {
    stopWindow();
    await Promise.all(readers.map(reader => terminate(reader)));
    stopDistinctOriginWatch?.();
    await stopProducers();
    const observers = await Promise.allSettled([incoming, reverse].filter(Boolean).map(observer => observer.close()));
    const requests = [
      ['post', postId], ['post', answerId], ['comment', commentId], ['comment', citationId],
      ['comment-reply', nestedId], ['comment-action', removeId], ['action', deleteId],
      ['post', distinctPostId], ...distinctCommentIds.map(id => ['comment', id]),
      ['comment-action', distinctRemoveId], ['comment-action', concurrentRemoveId],
    ];
    const notices = await db.collection('notifications').where('communityId', '==', communityId).get();
    const key = `${communityId}:${postId}`;
    const batch = db.batch();
    for (const ref of [
      receipt, shadow, progressRef, distinctShadow, ...distinctReceipts, ...blocks, members[1], nestedRef, parentRef, comments.doc(citationId),
      photo.collection('ratings').doc(peer), videoVote, photoPub, videoPub, photo, video, contributor, summary,
      ...[owner, peer].map(uid => db.doc('age_eligibility_records/' + uid)),
      ...notices.docs.filter(doc => [postId, answerId, distinctPostId].includes(doc.get('postId'))).map(doc => doc.ref),
      ...[postId, answerId, distinctPostId].flatMap(id => [
        posts.doc(id), feed.doc(id), db.doc(`community_explore_content_index/${communityId}:${id}`),
      ]),
      ...requests.flatMap(([type, id]) => [
        db.doc(`community_feed_requests/${id}`), db.doc(`community_feed_audit/${type}-${id}`),
      ]),
      ...distinctCommentIds.flatMap(id => [
        posts.doc(distinctPostId).collection('comments').doc(id),
        db.doc(`community_feed_user_comments/${peer}/items/${communityId}:${distinctPostId}:${id}`),
      ]),
      db.doc(`community_feed_user_posts/${owner}/items/${communityId}:${distinctPostId}`),
      db.doc(`community_feed_user_posts/${owner}/items/${key}`),
      db.doc(`community_feed_user_posts/${peer}/items/${communityId}:${answerId}`),
      db.doc(`community_feed_user_comments/${peer}/items/${key}:${commentId}`),
      db.doc(`community_feed_user_comments/${owner}/items/${key}:${citationId}`),
      db.doc(`community_feed_user_replies/${owner}/items/${key}:${commentId}:${nestedId}`),
      db.doc(`community_feed_user_actions/${owner}/items/${key}`),
      db.doc(`community_feed_user_state/${peer}`),
    ]) batch.delete(ref);
    await batch.commit();
    await draft.delete({ ignoreNotFound: true });
    if (publishedPath?.startsWith('users/' + owner + '/published/images/' + postId + '/')) {
      await bucket.file(publishedPath).delete({ ignoreNotFound: true });
    }
    const rejected = observers.find(result => result.status === 'rejected');
    if (rejected) throw rejected.reason;
    console.log('[SCORING-R1.6.13] observer costs', JSON.stringify(observers.map(result => result.value)));
  }
  console.log('[SCORING-R1.6.13] PASS automatic bidirectional discovery and revocation');
}

// R1.6.8. Private synthetic snapshots, isolated from all application paths.
// Each transaction rebuilds its working state, including on SDK retries.
async function certifyCreditTransactions(db) {
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST, HOST + ':' + FIRESTORE_PORT);
  assert.equal(db.projectId, PROJECT_ID);
  const { bestCurrentCredit, incrementalCredit, now, owner, responseEvidence, thread } =
    await import('../../functions/lib/scoring/profile/author-evidence.test.js');
  const root = db.collection('scoring_emulator_tests').doc(randomUUID());
  const source = uid => root.collection('sources').doc(uid);
  const fixed = uid => root.collection('fixed').doc(uid);
  const uids = ['a', 'b', 'c'];
  const cost = { attempts: 0, reads: 0, staged: 0, committed: 0 };

  function decode(uid, data = {}) {
    const items = new Map();
    if (data.photo != null) items.set('photo/a', data.photo);
    if (data.video != null) items.set('video/b', data.video);
    const events = data.reply ? responseEvidence(thread('post', uid, 'group-' + uid), owner, now) : [];
    return { items, events, blocked: data.blocked === true };
  }

  async function refresh(uid, interrupt) {
    const writes = await db.runTransaction(async tx => {
      cost.attempts++;
      const [summary, row, origin] = await tx.getAll(root, fixed(uid), source(uid));
      cost.reads += 3;
      const { items, events, blocked } = decode(uid, origin.data());
      const state = incrementalCredit(summary.exists
        ? { uid, summary: summary.data(), previous: row.data() }
        : undefined);
      state.refresh(uid, items, events, blocked);
      const next = state.snapshot(uid);
      let changes = 0;
      if (!isDeepStrictEqual(summary.data(), next.summary)) {
        tx.set(root, next.summary);
        changes++;
      }
      if (!isDeepStrictEqual(row.data(), next.fixed)) {
        if (next.fixed) tx.set(fixed(uid), next.fixed);
        else tx.delete(fixed(uid));
        changes++;
      }
      cost.staged += changes;
      if (interrupt === 'before') throw new Error('simulated interruption before commit');
      return changes;
    });
    cost.committed += writes;
    if (interrupt === 'after') throw new Error('simulated lost acknowledgement');
    return writes;
  }

  // These independent control reads are outside the measured transaction.
  async function persisted() {
    return (await db.getAll(root, ...uids.map(fixed))).map(doc => doc.data());
  }

  async function verify() {
    const ratings = new Map();
    const events = [];
    const blocked = new Set();
    const control = incrementalCredit();
    for (const doc of await db.getAll(...uids.map(source))) {
      const uid = doc.id;
      const item = decode(uid, doc.data());
      ratings.set(uid, item.items);
      events.push(...item.events);
      if (item.blocked) blocked.add(uid);
      control.refresh(uid, item.items, item.events, item.blocked);
    }
    const [summary, ...rows] = await persisted();
    assert.deepEqual(summary, control.snapshot('a').summary);
    assert.deepEqual(rows, uids.map(uid => control.snapshot(uid).fixed));
    const restored = incrementalCredit({ summary, uid: 'a', previous: rows[0] });
    assert.equal(restored.score(), bestCurrentCredit({ ratings, events }, blocked, true));
    return restored.score();
  }

  try {
    await source('a').set({ photo: 5 });
    await source('b').set({ video: 5 });
    await source('c').set({ photo: 5, video: 5, reply: true });
    const simultaneous = await Promise.all([refresh('a'), refresh('b')]);
    assert.deepEqual(simultaneous, [2, 2]);
    assert.equal(await refresh('c'), 2);
    const initial = await verify();
    assert.ok(initial > 0);
    assert.equal(await refresh('a'), 0);
    assert.equal(await refresh('c'), 0);

    // Fail after scheduling both writes. No partial state may survive.
    const before = await persisted();
    await source('a').update({ reply: true });
    await assert.rejects(refresh('a', 'before'), /simulated interruption before commit/);
    assert.deepEqual(await persisted(), before);
    await assert.rejects(refresh('a', 'after'), /simulated lost acknowledgement/);
    await verify();
    assert.equal(await refresh('a'), 0);

    // Two deliveries of the same
    // change compete for one row, then an old notification reads current data.
    await source('b').update({ video: 4 });
    const duplicate = await Promise.all([refresh('b'), refresh('b')]);
    assert.deepEqual(duplicate.sort(), [0, 2]);
    assert.equal(await refresh('b'), 0);
    await verify();
    await source('a').update({ blocked: true });
    assert.equal(await refresh('a'), 2);
    await verify();
    await source('a').set({ photo: 5 });
    await source('b').update({ video: 5 });
    await Promise.all([refresh('b'), refresh('a')]);
    assert.equal(await verify(), initial);

    for (const uid of uids) {
      await source(uid).delete();
      await refresh(uid);
      await verify();
    }
    assert.equal(await verify(), 0);
    assert.equal(cost.committed, 22);
    assert.equal(cost.reads, 3 * cost.attempts);
    console.log('[SCORING-R1.6.8] PASS concurrency, replay, rollback and recovery', JSON.stringify(cost));

    // R1.6.9. Four photo-only, four video-only and four flexible voters.
    // At eight media units and four replies, 4/4/4 is attainable. Compare
    // to the relaxed upper bound for every possible number of media halves.
    const { authorRatingPoints } = await import('../../functions/lib/scoring/profile/author-rating-credit.policy.js');
    const peers = Array.from({ length: 12 }, (_, i) => 'peer' + i);
    uids.push(...peers);
    let upper = 0;
    for (let k = 0; k <= 24; k++) {
      upper = Math.max(upper, authorRatingPoints(k / 4, k / 4) + authorRatingPoints(12 - k / 2, 0));
    }
    const baseline = cost.committed;
    for (const [i, uid] of peers.entries()) {
      await source(uid).set({ photo: i < 8 ? 5 : null, video: i >= 4 ? 5 : null, reply: true });
      assert.equal(await refresh(uid), 2);
    }
    const [summary] = await persisted();
    assert.equal(summary.shared.length, 3);
    assert.ok(summary.shared.every(group => group.count === 4));
    const restored = incrementalCredit({ summary, uid: 'a' });
    assert.equal(restored.score(), Math.round(upper * 1000) / 1000);
    assert.equal(await refresh(peers[0]), 0);
    await source(peers[0]).update({ blocked: true });
    assert.equal(await refresh(peers[0]), 2);
    await source(peers[0]).update({ blocked: false });
    assert.equal(await refresh(peers[0]), 2);
    assert.deepEqual((await persisted())[0], summary);
    for (const uid of peers.reverse()) {
      await source(uid).delete();
      await refresh(uid);
    }
    assert.equal(await verify(), 0);
    assert.equal(cost.committed - baseline, 52);
    console.log('[SCORING-R1.6.9] PASS 12 overlaps, 3 groups, replay and removal', JSON.stringify(cost));

    // R1.6.10. Use isolated heaps and fixed workloads. Only completed
    // snapshots can seed the emulator. No partial result is persisted.
    const script = fileURLToPath(new URL('./author-credit-stress.mjs', import.meta.url));
    let large;
    let mirrored = 0;
    for (const [scenario, count] of [
      ['balanced', 4096], ['balanced', 16384], ['two-groups', 2048],
      ['skewed', 4096], ['skewed', 16384],
    ]) {
      const { metrics, seed } = JSON.parse(execFileSync(process.execPath,
        ['--expose-gc', script, scenario, String(count)],
        { encoding: 'utf8', timeout: 90000 }));
      console.log('[SCORING-R1.6.10] sample', JSON.stringify(metrics));
      assert.equal(metrics.status, 'complete');
      if (metrics.mirrored) mirrored++;
      if (seed) large = seed;
    }
    assert.ok(large);
    assert.equal(mirrored, 3);
    console.log('[SCORING-R1.6.11] PASS five complete workloads and three mirrored controls');
    // Bootstrap the aggregate only. The new voter has no prior row.
    uids.push('extra');
    await root.set(large.summary);
    const startCost = { ...cost };
    const elapsed = [];
    for (let i = 0; i < 20; i++) {
      const active = i % 2 === 0;
      await source('extra').set({ photo: 5, blocked: !active });
      const started = performance.now();
      assert.equal(await refresh('extra'), 2);
      elapsed.push(performance.now() - started);
      assert.equal(await refresh('extra'), 0);
      const [aggregate, voter] = await db.getAll(root, fixed('extra'));
      const state = incrementalCredit({ summary: aggregate.data(), uid: 'extra', previous: voter.data() });
      if (active) assert.equal(state.score(), large.changed);
      else assert.deepEqual(aggregate.data(), large.summary);
    }
    elapsed.sort((a, b) => a - b);
    const attempts = cost.attempts - startCost.attempts;
    const reads = cost.reads - startCost.reads;
    const writes = cost.committed - startCost.committed;
    assert.equal(reads, 3 * attempts);
    assert.equal(writes, 40);
    console.log('[SCORING-R1.6.10] emulator', JSON.stringify({
      attempts, reads, writes, changed: 20, replays: 20,
      p50Ms: +elapsed[9].toFixed(3), p95Ms: +elapsed[18].toFixed(3),
    }));
  } finally {
    const cleanup = db.batch();
    for (const ref of [root, ...uids.map(source), ...uids.map(fixed)]) cleanup.delete(ref);
    await cleanup.commit();
  }
}

async function run() {
  assert.match(PROJECT_ID, /^demo-/);

  const runId = randomUUID();
  const shortRunId = runId.slice(0, 8);
  const creatorEmail = `community-creator-${runId}@example.test`;
  const incompleteEmail = `community-incomplete-${runId}@example.test`;
  const creatorClient = createClientApp(`community-creator-${runId}`);
  const incompleteClient = createClientApp(`community-incomplete-${runId}`);
  const adminApp = initializeAdminApp(
    {
      credential: applicationDefault(),
      projectId: PROJECT_ID,
    },
    `community-creation-admin-${runId}`
  );
  const db = getFirestore(adminApp);
  const adminAuth = getAdminAuth(adminApp);

  let creatorUid = '';
  let incompleteUid = '';
  let inviteeUid = '';
  let communityId = '';
  let settingsRequestId = '';
  let feedRequestId = '';
  let feedActionRequestId = '';
  let feedReportId = '';
  let feedCommentRequestId = '';
  let feedCommentActionRequestId = '';
  let feedCommentReportId = '';
  let inviteAuditIds = [];
  const communityNotificationIds = [];

  try {
    const [creatorCredential, incompleteCredential] = await Promise.all([
      createUserWithEmailAndPassword(
        creatorClient.auth,
        creatorEmail,
        `Creator-${runId}-Aa1!`
      ),
      createUserWithEmailAndPassword(
        incompleteClient.auth,
        incompleteEmail,
        `Incomplete-${runId}-Aa1!`
      ),
    ]);

    creatorUid = creatorCredential.user.uid;
    incompleteUid = incompleteCredential.user.uid;
    const inviteeEmail = `community-invitee-${runId}@example.test`;
    const inviteeNickname = `Convidado ${shortRunId}`;
    const inviteeNicknameNormalized = inviteeNickname
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_');
    const inviteeUser = await adminAuth.createUser({
      email: inviteeEmail,
      emailVerified: true,
    });
    inviteeUid = inviteeUser.uid;

    await Promise.all([
      adminAuth.updateUser(creatorUid, { emailVerified: true }),
      adminAuth.updateUser(incompleteUid, { emailVerified: true }),
    ]);
    await Promise.all([
      creatorCredential.user.getIdToken(true),
      incompleteCredential.user.getIdToken(true),
    ]);

    const creatorDocument = eligibleUserDocument(
      creatorUid,
      creatorEmail,
      `Criador ${shortRunId}`
    );
    const incompleteDocument = {
      ...eligibleUserDocument(
        incompleteUid,
        incompleteEmail,
        `Incompleto ${shortRunId}`
      ),
      profileCompleted: false,
    };
    const entitlementNow = Date.now();

    await Promise.all([
      db.doc(`users/${creatorUid}`).set(creatorDocument),
      db.doc(`entitlements/platform_subscription_${creatorUid}`).set({
        id: `platform_subscription_${creatorUid}`,
        buyerUid: creatorUid,
        scope: 'platform_subscription',
        planKey: 'basic',
        grantedRole: 'basic',
        active: true,
        startsAt: entitlementNow - 60_000,
        endsAt: entitlementNow + 86_400_000,
        updatedAt: entitlementNow,
      }),
      db.doc(`users/${incompleteUid}`).set(incompleteDocument),
      db.doc(`users/${inviteeUid}`).set({
        ...eligibleUserDocument(inviteeUid, inviteeEmail, inviteeNickname),
        nicknameNormalized: inviteeNicknameNormalized,
      }),
      db.doc(`public_profiles/${inviteeUid}`).set({
        uid: inviteeUid,
        nickname: inviteeNickname,
        nicknameNormalized: inviteeNicknameNormalized,
        avatarUrl: null,
        publicVisibility: 'visible',
        updatedAt: Date.now(),
      }),
      db.doc(`public_index/nickname:${inviteeNicknameNormalized}`).set({
        uid: inviteeUid,
        type: 'nickname',
        value: inviteeNicknameNormalized,
        createdAt: Date.now(),
        lastChangedAt: Date.now(),
        updatedAt: Date.now(),
      }),
    ]);

    const createAsCreator = httpsCallable(
      creatorClient.functions,
      'createCommunity'
    );
    const createAsIncomplete = httpsCallable(
      incompleteClient.functions,
      'createCommunity'
    );
    const getCreationCapabilityAsCreator = httpsCallable(
      creatorClient.functions,
      'getCommunityCreationCapability'
    );
    const getCreationCapabilityAsIncomplete = httpsCallable(
      incompleteClient.functions,
      'getCommunityCreationCapability'
    );
    const getTagCatalogAsCreator = httpsCallable(
      creatorClient.functions,
      'getCommunityTagCatalog'
    );
    const getMineAsCreator = httpsCallable(
      creatorClient.functions,
      'getMyCommunitiesPage'
    );
    const getDiscoveryAsCreator = httpsCallable(
      creatorClient.functions,
      'getCommunityDiscoveryPage'
    );
    const getDiscoveryAsVisitor = httpsCallable(
      incompleteClient.functions,
      'getCommunityDiscoveryPage'
    );
    const getPreviewAsCreator = httpsCallable(
      creatorClient.functions,
      'getCommunityPreview'
    );
    const updateSettingsAsCreator = httpsCallable(
      creatorClient.functions,
      'updateCommunitySettings'
    );
    const createFeedPostAsCreator = httpsCallable(
      creatorClient.functions,
      'createCommunityFeedPost'
    );
    const createFeedPostAsIncomplete = httpsCallable(
      incompleteClient.functions,
      'createCommunityFeedPost'
    );
    const getFeedAsCreator = httpsCallable(
      creatorClient.functions,
      'getCommunityFeedPage'
    );
    const getFeedAsIncomplete = httpsCallable(
      incompleteClient.functions,
      'getCommunityFeedPage'
    );
    const moderateFeedPostAsCreator = httpsCallable(
      creatorClient.functions,
      'moderateCommunityFeedPost'
    );
    const reportFeedPostAsIncomplete = httpsCallable(
      incompleteClient.functions,
      'reportCommunityFeedPost'
    );
    const toggleFeedReactionAsIncomplete = httpsCallable(
      incompleteClient.functions,
      'toggleCommunityFeedReaction'
    );
    const getFeedCommentsAsCreator = httpsCallable(
      creatorClient.functions,
      'getCommunityFeedCommentsPage'
    );
    const getFeedCommentsAsIncomplete = httpsCallable(
      incompleteClient.functions,
      'getCommunityFeedCommentsPage'
    );
    const createFeedCommentAsIncomplete = httpsCallable(
      incompleteClient.functions,
      'createCommunityFeedComment'
    );
    const moderateFeedCommentAsCreator = httpsCallable(
      creatorClient.functions,
      'moderateCommunityFeedComment'
    );
    const reportFeedCommentAsCreator = httpsCallable(
      creatorClient.functions,
      'reportCommunityFeedComment'
    );
    const findInviteCandidateAsCreator = httpsCallable(
      creatorClient.functions,
      'findCommunityInviteCandidate'
    );
    const getSentInvitesAsCreator = httpsCallable(
      creatorClient.functions,
      'getCommunitySentInvites'
    );
    const sendInviteAsCreator = httpsCallable(
      creatorClient.functions,
      'sendCommunityInvite'
    );
    const revokeInviteAsCreator = httpsCallable(
      creatorClient.functions,
      'revokeCommunityInvite'
    );

    const tagCatalog = await getTagCatalogAsCreator({});
    assert.ok(Array.isArray(tagCatalog.data.items));
    assert.ok(tagCatalog.data.items.length > 0);
    const friendshipTag = tagCatalog.data.items.find(
      (tag) => tag.id === 'intent:friendship'
    );
    assert.ok(friendshipTag, 'O catálogo deve expor a tag canônica de amizade.');
    assert.equal(friendshipTag.label, 'Amizade');
    assert.equal(friendshipTag.category, 'intent');
    assert.equal('preferenceKey' in friendshipTag, false);

    const incompleteRequestId = randomUUID();
    await expectCallableFailure(
      createAsIncomplete,
      {
        requestId: incompleteRequestId,
        name: `Comunidade Bloqueada ${shortRunId}`,
        theme: 'interests',
        description: 'Esta criação deve ser bloqueada por perfil incompleto.',
        rules: 'Respeite os participantes e preserve a privacidade de todos.',
        joinPolicy: 'approval',
        accessTier: 'all',
        tagIds: ['intent:friendship'],
      },
      'failed-precondition'
    );

    const blockedCommunityId = `community-${incompleteRequestId}`;
    assert.equal(
      await readData(db.doc(`communities/${blockedCommunityId}`)),
      null,
      'Perfil incompleto não pode deixar Comunidade parcialmente criada.'
    );
    assert.equal(
      await readData(db.doc(`community_creation_requests/${incompleteRequestId}`)),
      null,
      'Falha de elegibilidade não deve consumir a chave idempotente.'
    );

    await db.doc(`users/${incompleteUid}`).update({ profileCompleted: true });
    const freeCapability = await getCreationCapabilityAsIncomplete({});
    assert.equal(freeCapability.data.canCreate, false);
    assert.equal(freeCapability.data.reason, 'subscription_required');
    assert.equal(freeCapability.data.minimumRole, 'basic');
    const freeRequestId = randomUUID();
    await expectCallableFailure(
      createAsIncomplete,
      {
        requestId: freeRequestId,
        name: `Comunidade Free Bloqueada ${shortRunId}`,
        theme: 'interests',
        description: 'Perfil Free pode participar, mas não criar Comunidade.',
        rules: 'Respeite os participantes e preserve a privacidade de todos.',
        joinPolicy: 'approval',
        accessTier: 'all',
        memberLimit: 25,
        tagIds: ['intent:friendship'],
      },
      'permission-denied'
    );

    const requestId = randomUUID();
    const payload = {
      requestId,
      name: `Comunidade Criada ${shortRunId}`,
      theme: 'interests',
      description: 'Comunidade criada integralmente pela callable no Emulator.',
      rules: 'Respeite os participantes.\nNão exponha dados privados de terceiros.',
      joinPolicy: 'approval',
      accessTier: 'premium',
      memberLimit: 25,
      tagIds: [
        'intent:friendship',
        'practice:bdsm',
        'audience:couple_mf',
      ],
    };

    const initialCapability = await getCreationCapabilityAsCreator({});
    assert.equal(initialCapability.data.canCreate, true);
    assert.equal(initialCapability.data.reason, null);
    assert.deepEqual(initialCapability.data.allowedMemberLimits, [25, 50, 100]);

    const firstCreation = await createAsCreator(payload);
    communityId = firstCreation.data.communityId;

    assert.equal(communityId, `community-${requestId}`);
    assert.equal(firstCreation.data.created, true);

    const exhaustedCapability = await getCreationCapabilityAsCreator({});
    assert.equal(exhaustedCapability.data.canCreate, false);
    assert.equal(exhaustedCapability.data.reason, 'limit_reached');

    const repeatedCreation = await createAsCreator(payload);
    assert.equal(repeatedCreation.data.communityId, communityId);
    assert.equal(repeatedCreation.data.created, false);

    const quotaRequestId = randomUUID();
    await expectCallableFailure(
      createAsCreator,
      {
        ...payload,
        requestId: quotaRequestId,
        name: `Segunda Comunidade ${shortRunId}`,
      },
      'resource-exhausted'
    );
    assert.equal(
      await readData(db.doc(`communities/community-${quotaRequestId}`)),
      null,
      'O limite Basic não pode deixar uma segunda Comunidade parcial.'
    );

    const communityRef = db.doc(`communities/${communityId}`);
    const membershipRef = db.doc(
      `communities/${communityId}/members/${creatorUid}`
    );
    const discoveryRef = db.doc(`community_discovery_index/${communityId}`);
    const userIndexRef = db.doc(
      `community_user_index/${creatorUid}/items/${communityId}`
    );
    const requestRef = db.doc(`community_creation_requests/${requestId}`);
    const auditRef = db.doc(
      `community_membership_audit/community-create-${requestId}`
    );

    const [
      community,
      membership,
      discovery,
      userIndex,
      requestRecord,
      audit,
    ] = await Promise.all([
      readData(communityRef),
      readData(membershipRef),
      readData(discoveryRef),
      readData(userIndexRef),
      readData(requestRef),
      readData(auditRef),
    ]);

    assert.ok(community, 'A Comunidade operacional deve existir.');
    assert.equal(community.createdBy, creatorUid);
    assert.equal(community.ownerUid, creatorUid);
    assert.equal(community.source.type, 'community');
    assert.equal(community.source.id, communityId);
    assert.equal(community.status, 'active');
    assert.equal(community.visibility, 'public_preview');
    assert.equal(community.access.join, 'approval');
    assert.equal(community.access.interaction, 'members_only');
    assert.equal(community.access.contentAccess.requiresActiveSubscription, false);
    assert.equal(community.access.contentAccess.minimumRole, null);
    assert.equal(community.metrics.memberCount, 1);
    assert.equal(community.metrics.topicCount, 0);
    assert.equal(community.lifecycle.policyVersion, 1);
    assert.equal(community.lifecycle.archivedAt, null);
    assert.equal(community.lifecycle.scheduledForDeletionAt, null);
    assert.equal(community.lifecycle.retentionHold, false);
    assert.equal(community.moderation.reviewedBy, creatorUid);
    assert.equal(community.rules, payload.rules);
    assert.deepEqual(community.tagIds, payload.tagIds);

    assert.ok(membership, 'O membership do criador deve existir.');
    assert.equal(membership.uid, creatorUid);
    assert.equal(membership.role, 'owner');
    assert.equal(membership.status, 'active');
    assert.equal(membership.requestResolution, 'owner_created');

    assert.ok(discovery, 'A projeção de descoberta deve existir.');
    assert.equal(discovery.communityId, communityId);
    assert.equal(discovery.source.type, 'community');
    assert.equal(discovery.status, 'active');
    assert.equal(discovery.moderationState, 'active');
    assert.equal(discovery.metrics.topicCount, 0);
    assert.deepEqual(discovery.tagIds, payload.tagIds);
    assert.equal('createdBy' in discovery, false);
    assert.equal('rules' in discovery, false);

    assert.ok(userIndex, 'O índice privado do criador deve existir.');
    assert.equal(userIndex.role, 'owner');
    assert.equal(userIndex.status, 'active');

    assert.ok(requestRecord, 'O registro idempotente deve existir.');
    assert.equal(requestRecord.actorUid, creatorUid);
    assert.equal(requestRecord.communityId, communityId);
    assert.equal(requestRecord.status, 'completed');

    assert.ok(audit, 'A auditoria de criação deve existir.');
    assert.equal(audit.action, 'community_created');
    assert.equal(audit.actorUid, creatorUid);
    assert.equal(audit.subjectUid, creatorUid);
    assert.equal(audit.nextRole, 'owner');

    const myCommunities = await getMineAsCreator({
      sourceType: 'community',
      limit: 12,
    });
    const mine = myCommunities.data.items.find(
      (item) => item.communityId === communityId
    );
    assert.ok(mine, 'A Comunidade criada deve aparecer em Minhas Comunidades.');
    assert.equal(mine.name, payload.name);
    assert.equal(mine.source.type, 'community');

    const creatorRecommendations = await getDiscoveryAsCreator({
      sourceType: 'community',
      limit: 12,
    });
    assert.equal(
      creatorRecommendations.data.items.some((item) => item.communityId === communityId),
      false,
      'O proprietário ativo não deve receber sua própria Comunidade em recomendações.'
    );
    const discoveryPage = await getDiscoveryAsVisitor({
      sourceType: 'community',
      limit: 12,
    });
    const discovered = discoveryPage.data.items.find(
      (item) => item.communityId === communityId
    );
    assert.ok(discovered, 'A Comunidade criada deve aparecer em Explorar.');
    assert.equal(discovered.name, payload.name);
    assert.equal('createdBy' in discovered, false);
    assert.equal('rules' in discovered, false);
    assert.equal('lifecycleStatus' in discovered, false);

    const preview = await getPreviewAsCreator({ communityId });
    assert.equal(preview.data.community.communityId, communityId);
    assert.equal(preview.data.rules, payload.rules);
    assert.equal(preview.data.lifecycleStatus, 'active');
    assert.equal(preview.data.viewerRole, 'owner');
    assert.equal(preview.data.viewerMode, 'manager');
    assert.equal(preview.data.canInteract, true);
    assert.equal(preview.data.canInviteCommunityMembers, true);
    assert.equal(preview.data.canManageCommunitySettings, true);
    assert.equal(preview.data.settings.name, payload.name);
    assert.equal(preview.data.settings.accessTier, 'all');
    assert.deepEqual(preview.data.settings.tagIds, payload.tagIds);
    assert.deepEqual(preview.data.capacity, {
      configuredLimit: 25,
      effectiveLimit: 25,
      memberCount: 1,
      acceptingNewMembers: true,
      restrictedByOwnerPlan: false,
      memberLimitOptions: [
        { memberLimit: 25, requirement: 'basic', allowed: true },
        { memberLimit: 50, requirement: 'basic', allowed: true },
        { memberLimit: 100, requirement: 'basic', allowed: true },
        { memberLimit: 250, requirement: 'premium', allowed: false },
        { memberLimit: 500, requirement: 'vip', allowed: false },
        { memberLimit: 1000, requirement: 'special_access', allowed: false },
      ],
      allowedMemberLimits: [25, 50, 100],
    });

    await expectCallableFailure(
      createFeedPostAsIncomplete,
      {
        requestId: randomUUID(),
        communityId,
        text: 'Visitante não pode publicar no Mural.',
        audience: 'members_only',
      },
      'permission-denied'
    );

    feedRequestId = randomUUID();
    const feedPayload = {
      requestId: feedRequestId,
      communityId,
      text: 'Primeira publicação operacional do Mural.',
      audience: 'public_preview',
    };
    const feedWrite = await createFeedPostAsCreator(feedPayload);
    assert.equal(feedWrite.data.postId, feedRequestId);
    assert.equal(feedWrite.data.created, true);
    assert.equal(feedWrite.data.deduplicated, false);

    const repeatedFeedWrite = await createFeedPostAsCreator(feedPayload);
    assert.equal(repeatedFeedWrite.data.postId, feedRequestId);
    assert.equal(repeatedFeedWrite.data.created, false);
    assert.equal(repeatedFeedWrite.data.deduplicated, true);

    const [feedPost, feedProjection, feedRequest, feedAudit] =
      await Promise.all([
        readData(db.doc(
          `community_feed_posts/${communityId}/items/${feedRequestId}`
        )),
        readData(db.doc(
          `community_public_feed/${communityId}/items/${feedRequestId}`
        )),
        readData(db.doc(`community_feed_requests/${feedRequestId}`)),
        readData(db.doc(`community_feed_audit/post-${feedRequestId}`)),
      ]);

    assert.equal(feedPost.actorUid, creatorUid);
    assert.equal(feedPost.text, feedPayload.text);
    assert.equal(feedProjection.audience, 'public_preview');
    assert.equal('actorUid' in feedProjection, false);
    assert.equal(feedRequest.actorUid, creatorUid);
    assert.equal(feedAudit.action, 'community-feed-post-created');
    assert.equal('text' in feedAudit, false);

    const feedPage = await getFeedAsCreator({
      communityId,
      view: 'feed',
      limit: 10,
    });
    assert.equal(feedPage.data.items[0].postId, feedRequestId);
    assert.equal(feedPage.data.items[0].text, feedPayload.text);
    assert.equal('actorUid' in feedPage.data.items[0].author, false);
    assert.deepEqual(feedPage.data.items[0].capabilities, {
      canDeleteOwn: true,
      canModerate: false,
      canReport: false,
      canReact: true,
      viewerReacted: false,
      canViewComments: true,
      canComment: true,
    });

    const communityAfterFeed = await waitForCommunityActivity(
      communityRef,
      (current) => typeof current.lifecycle?.lastMeaningfulActivityAt?.toMillis === 'function'
        && activityMillis(current) >= feedAudit.createdAt,
      'trigger da publicação inicial'
    );
    const discoveryAfterFeed = await readData(discoveryRef);
    assert.equal(communityAfterFeed.metrics.postCount, 1);
    assert.equal(discoveryAfterFeed.metrics.postCount, 1);

    const incompleteMembershipRef = db.doc(
      `communities/${communityId}/members/${incompleteUid}`
    );
    const membershipActivatedAt = Date.now();
    await incompleteMembershipRef.set({
      uid: incompleteUid,
      status: 'active',
      role: 'member',
      joinedAt: membershipActivatedAt,
      updatedAt: membershipActivatedAt,
    });
    await waitForCommunityActivity(
      communityRef,
      (current) => activityMillis(current) >= membershipActivatedAt,
      'primeira ativação do membro'
    );
    const memberRecommendations = await getDiscoveryAsVisitor({
      sourceType: 'community',
      limit: 12,
    });
    assert.equal(
      memberRecommendations.data.items.some((item) => item.communityId === communityId),
      false,
      'Membro ativo não deve receber sua Comunidade em recomendações.'
    );
    const feedBeforeReaction = await getFeedAsIncomplete({
      communityId,
      view: 'feed',
      limit: 10,
    });
    assert.equal(feedBeforeReaction.data.items[0].capabilities.canReact, true);
    assert.equal(
      feedBeforeReaction.data.items[0].capabilities.canViewComments,
      true
    );
    assert.equal(feedBeforeReaction.data.items[0].capabilities.canComment, true);
    assert.equal(
      feedBeforeReaction.data.items[0].capabilities.viewerReacted,
      false
    );

    const addedReaction = await toggleFeedReactionAsIncomplete({
      communityId,
      postId: feedRequestId,
      reacted: true,
    });
    assert.equal(addedReaction.data.reacted, true);
    assert.equal(addedReaction.data.reactionCount, 1);
    const repeatedReaction = await toggleFeedReactionAsIncomplete({
      communityId, postId: feedRequestId, reacted: true,
    });
    assert.equal(repeatedReaction.data.reacted, true);
    assert.equal(repeatedReaction.data.reactionCount, 1);
    const feedAfterReaction = await getFeedAsIncomplete({
      communityId,
      view: 'feed',
      limit: 10,
    });
    assert.equal(feedAfterReaction.data.items[0].metrics.reactionCount, 1);
    assert.equal(
      feedAfterReaction.data.items[0].capabilities.viewerReacted,
      true
    );
    assert.equal(
      (await readData(db.doc(
        `community_feed_user_reactions/${incompleteUid}/items/${communityId}:${feedRequestId}`
      ))).actorUid,
      incompleteUid
    );

    const removedReaction = await toggleFeedReactionAsIncomplete({
      communityId,
      postId: feedRequestId,
      reacted: false,
    });
    assert.equal(removedReaction.data.reacted, false);
    assert.equal(removedReaction.data.reactionCount, 0);

    feedCommentRequestId = randomUUID();
    const createdComment = await createFeedCommentAsIncomplete({
      requestId: feedCommentRequestId,
      communityId,
      postId: feedRequestId,
      text: 'Comentário operacional e privado em relação ao UID.',
    });
    assert.equal(createdComment.data.commentId, feedCommentRequestId);
    assert.equal(createdComment.data.commentCount, 1);
    assert.equal(createdComment.data.created, true);
    const repeatedComment = await createFeedCommentAsIncomplete({
      requestId: feedCommentRequestId,
      communityId,
      postId: feedRequestId,
      text: 'Comentário operacional e privado em relação ao UID.',
    });
    assert.equal(repeatedComment.data.deduplicated, true);
    const communityAfterComment = await waitForCommunityActivity(
      communityRef,
      (current) => Number(current.metrics?.interactionCount ?? 0)
        >= Number(communityAfterFeed.metrics?.interactionCount ?? 0) + 1,
      'crescimento de comentários'
    );
    assert.ok(activityMillis(communityAfterComment) >= activityMillis(communityAfterFeed));
    const creatorNotificationsSnapshot = await db
      .collection('notifications')
      .where('userId', '==', creatorUid)
      .get();
    const commentNotifications = creatorNotificationsSnapshot.docs.filter(
      (document) => {
        const notification = document.data();
        return notification.type === 'community.comment.received'
          && notification.communityId === communityId
          && notification.postId === feedRequestId;
      }
    );
    assert.equal(commentNotifications.length, 1);
    assert.equal(commentNotifications[0].data().activityCount, 1);
    assert.equal(commentNotifications[0].data().actorUid, incompleteUid);
    const expectedNotificationRoute = `/dashboard/comunidades/${encodeURIComponent(communityId)}`
      + `?post=${encodeURIComponent(feedRequestId)}&comentario=${encodeURIComponent(feedCommentRequestId)}`;
    assert.equal(commentNotifications[0].data().commentId, feedCommentRequestId);
    assert.equal(commentNotifications[0].data().route, expectedNotificationRoute);
    communityNotificationIds.push(commentNotifications[0].id);

    // CHAT-R1.9: exercise Rules using the actual notification emitted by
    // the community callable, not an Admin-created notification fixture.
    const notificationDocumentId = commentNotifications[0].id;
    const notificationUrl = new URL(
      '/v1/projects/' + PROJECT_ID + '/databases/(default)/documents/notifications/' +
        encodeURIComponent(notificationDocumentId),
      'http://' + HOST + ':' + FIRESTORE_PORT
    );
    async function assertNotificationRead(token, allowed) {
      const response = await fetch(notificationUrl, {
        headers: token ? { Authorization: 'Bearer ' + token } : {},
        redirect: 'error',
        signal: AbortSignal.timeout(30_000),
      });
      const body = await response.json();
      assert.equal(response.status, allowed ? 200 : 403, 'CHAT-R1.9 notification ownership');
      if (allowed) {
        assert.equal(body.fields?.userId?.stringValue, creatorUid);
        assert.equal(body.fields?.communityId?.stringValue, communityId);
        assert.equal(body.fields?.postId?.stringValue, feedRequestId);
        assert.equal(body.fields?.commentId?.stringValue, feedCommentRequestId);
        assert.equal(body.fields?.route?.stringValue, expectedNotificationRoute);
        assert.equal(body.fields?.type?.stringValue, 'community.comment.received');
      } else {
        assert.equal(body.error?.status, 'PERMISSION_DENIED');
      }
    }
    const creatorToken = await creatorClient.auth.currentUser.getIdToken();
    const commenterToken = await incompleteClient.auth.currentUser.getIdToken();
    await assertNotificationRead(creatorToken, true);
    await assertNotificationRead(commenterToken, false);
    await assertNotificationRead(null, false);
    console.log('[CHAT-R1.9] PASS real notification deep link and recipient-only Rules reads');

    await incompleteMembershipRef.delete();
    await expectCallableFailure(
      toggleFeedReactionAsIncomplete,
      { communityId, postId: feedRequestId, reacted: true },
      'permission-denied'
    );
    await expectCallableFailure(
      createFeedCommentAsIncomplete,
      {
        requestId: randomUUID(),
        communityId,
        postId: feedRequestId,
        text: 'Visitante não pode criar outro comentário.',
      },
      'permission-denied'
    );

    // The notification is not a capability to write into the destination.
    // Membership was removed and the real comment callable rejected access.
    await assertNotificationRead(commenterToken, false);
    console.log('[CHAT-R1.9] PASS real community notification ownership and revoked destination write');

    const publicComments = await getFeedCommentsAsIncomplete({
      communityId,
      postId: feedRequestId,
      limit: 12,
    });
    assert.equal(publicComments.data.items.length, 1);
    assert.equal(publicComments.data.items[0].commentId, feedCommentRequestId);
    assert.equal(publicComments.data.items[0].capabilities.canDeleteOwn, true);
    assert.equal(publicComments.data.items[0].capabilities.canModerate, false);
    assert.equal('actorUid' in publicComments.data.items[0], false);

    const managedComments = await getFeedCommentsAsCreator({
      communityId,
      postId: feedRequestId,
      limit: 12,
    });
    assert.equal(managedComments.data.items[0].capabilities.canModerate, true);
    assert.equal(managedComments.data.items[0].capabilities.canReport, true);

    const commentReport = await reportFeedCommentAsCreator({
      communityId,
      postId: feedRequestId,
      commentId: feedCommentRequestId,
      reason: 'harassment',
      details: 'Comentário encaminhado para análise administrativa.',
      route: `/comunidades/${communityId}`,
    });
    feedCommentReportId = commentReport.data.reportId;
    const commentReportDocument = await readData(
      db.doc(`moderation_reports/${feedCommentReportId}`)
    );
    assert.equal(commentReportDocument.targetType, 'community_feed_comment');
    assert.equal(commentReportDocument.targetId, feedCommentRequestId);
    assert.equal(commentReportDocument.parentTargetId, feedRequestId);
    assert.equal(commentReportDocument.containerTargetId, communityId);
    assert.equal(commentReportDocument.targetAuthorUid, incompleteUid);

    feedCommentActionRequestId = randomUUID();
    const removedComment = await moderateFeedCommentAsCreator({
      requestId: feedCommentActionRequestId,
      communityId,
      postId: feedRequestId,
      commentId: feedCommentRequestId,
      action: 'remove',
      reason: 'Viola as regras da Comunidade.',
    });
    assert.equal(removedComment.data.status, 'removed');
    assert.equal(removedComment.data.commentCount, 0);
    assert.equal(removedComment.data.deduplicated, false);
    const repeatedCommentRemoval = await moderateFeedCommentAsCreator({
      requestId: feedCommentActionRequestId,
      communityId,
      postId: feedRequestId,
      commentId: feedCommentRequestId,
      action: 'remove',
      reason: 'Viola as regras da Comunidade.',
    });
    assert.equal(repeatedCommentRemoval.data.deduplicated, true);
    const incompleteNotificationsSnapshot = await db
      .collection('notifications')
      .where('userId', '==', incompleteUid)
      .get();
    const moderationNotifications = incompleteNotificationsSnapshot.docs.filter(
      (document) => {
        const notification = document.data();
        return notification.type === 'community.content.moderated'
          && notification.communityId === communityId
          && notification.postId === feedRequestId
          && notification.commentId === feedCommentRequestId;
      }
    );
    assert.equal(moderationNotifications.length, 1);
    assert.equal(moderationNotifications[0].data().moderationTarget, 'comment');
    assert.equal(moderationNotifications[0].data().actorUid, creatorUid);
    assert.equal(
      moderationNotifications[0].data().body.includes('Viola as regras'),
      false
    );
    communityNotificationIds.push(moderationNotifications[0].id);
    assert.equal(
      (await getFeedCommentsAsCreator({
        communityId,
        postId: feedRequestId,
        limit: 12,
      })).data.items.length,
      0
    );

    const reportWrite = await reportFeedPostAsIncomplete({
      communityId,
      postId: feedRequestId,
      reason: 'harassment',
      details: 'Publicação encaminhada para validação da fila administrativa.',
      route: `/comunidades/${communityId}`,
    });
    feedReportId = reportWrite.data.reportId;
    const feedReport = await readData(
      db.doc(`moderation_reports/${feedReportId}`)
    );
    assert.equal(feedReport.targetType, 'community_feed_post');
    assert.equal(feedReport.targetAuthorUid, creatorUid);
    assert.equal(feedReport.parentTargetId, communityId);
    await expectCallableFailure(
      reportFeedPostAsIncomplete,
      {
        communityId,
        postId: feedRequestId,
        reason: 'harassment',
      },
      'already-exists'
    );

    feedActionRequestId = randomUUID();
    const deletedFeedPost = await moderateFeedPostAsCreator({
      requestId: feedActionRequestId,
      communityId,
      postId: feedRequestId,
      action: 'delete_own',
    });
    assert.equal(deletedFeedPost.data.status, 'deleted');
    assert.equal(deletedFeedPost.data.deduplicated, false);
    const repeatedFeedDeletion = await moderateFeedPostAsCreator({
      requestId: feedActionRequestId,
      communityId,
      postId: feedRequestId,
      action: 'delete_own',
    });
    assert.equal(repeatedFeedDeletion.data.deduplicated, true);

    const [deletedPost, deletedProjection, actionAudit] = await Promise.all([
      readData(db.doc(
        `community_feed_posts/${communityId}/items/${feedRequestId}`
      )),
      readData(db.doc(
        `community_public_feed/${communityId}/items/${feedRequestId}`
      )),
      readData(db.doc(`community_feed_audit/action-${feedActionRequestId}`)),
    ]);
    assert.equal(deletedPost.status, 'deleted');
    assert.equal(deletedProjection, null);
    assert.equal(actionAudit.action, 'community-feed-post-deleted-by-author');
    assert.equal('text' in actionAudit, false);
    assert.equal((await readData(communityRef)).metrics.postCount, 0);
    assert.equal((await readData(discoveryRef)).metrics.postCount, 0);

    // The creation snapshot predates legitimate posts, membership and comments.
    // Compare editorial edits with the actual state immediately before editing.
    const [communityBeforeSettings, discoveryBeforeSettings] = await Promise.all([
      readData(communityRef),
      readData(discoveryRef),
    ]);
    assert.ok(activityMillis(communityBeforeSettings) >= activityMillis(communityAfterComment));
    settingsRequestId = randomUUID();
    const settingsPayload = {
      requestId: settingsRequestId,
      communityId,
      name: `Comunidade Editada ${shortRunId}`,
      description: 'Descrição atualizada pela gestão da Comunidade.',
      rules: 'Respeite todos.\nConvites não autorizam exposição de terceiros.',
      joinPolicy: 'invite_only',
      accessTier: 'all',
      membersCanInvite: true,
      memberLimit: 25,
      tagIds: ['intent:friendship', 'practice:bdsm'],
    };
    const settingsUpdate = await updateSettingsAsCreator(settingsPayload);
    assert.equal(settingsUpdate.data.communityId, communityId);
    assert.equal(settingsUpdate.data.updated, true);
    assert.ok(settingsUpdate.data.changedFields.includes('name'));
    assert.ok(settingsUpdate.data.changedFields.includes('rules'));
    assert.ok(settingsUpdate.data.changedFields.includes('joinPolicy'));

    const repeatedSettingsUpdate = await updateSettingsAsCreator(
      settingsPayload
    );
    assert.equal(repeatedSettingsUpdate.data.communityId, communityId);
    assert.equal(repeatedSettingsUpdate.data.updated, false);
    assert.deepEqual(
      repeatedSettingsUpdate.data.changedFields,
      settingsUpdate.data.changedFields
    );

    const [
      updatedCommunity,
      updatedDiscovery,
      settingsRequest,
      settingsAudit,
    ] = await Promise.all([
      readData(communityRef),
      readData(discoveryRef),
      readData(db.doc(`community_settings_requests/${settingsRequestId}`)),
      readData(db.doc(`community_settings_audit/settings-${settingsRequestId}`)),
    ]);

    assert.equal(updatedCommunity.name, settingsPayload.name);
    assert.equal(updatedCommunity.rules, settingsPayload.rules);
    assert.equal(updatedCommunity.access.join, 'invite_only');
    assert.equal(updatedCommunity.access.invites.membersCanInvite, true);
    assert.deepEqual(
      updatedCommunity.lifecycle.lastMeaningfulActivityAt,
      communityBeforeSettings.lifecycle.lastMeaningfulActivityAt,
      'Edição editorial não deve simular atividade significativa.'
    );

    assert.equal(updatedDiscovery.name, settingsPayload.name);
    assert.equal(updatedDiscovery.access.join, 'invite_only');
    assert.equal(updatedDiscovery.rankScore, discoveryBeforeSettings.rankScore);
    assert.equal(
      updatedCommunity.metrics.interactionCount,
      communityBeforeSettings.metrics.interactionCount,
      'Edição editorial não deve contabilizar interação.'
    );
    console.log('[CHAT-R1.9] PASS editorial settings preserve activity clock, interactions and legacy rank');
    assert.equal('rules' in updatedDiscovery, false);
    assert.equal('invites' in updatedDiscovery.access, false);

    assert.equal(settingsRequest.actorUid, creatorUid);
    assert.equal(settingsRequest.communityId, communityId);
    assert.equal(settingsRequest.status, 'completed');
    assert.equal(settingsAudit.action, 'community_settings_updated');
    assert.equal(settingsAudit.actorUid, creatorUid);
    assert.equal('rules' in settingsAudit, false);

    const updatedPreview = await getPreviewAsCreator({ communityId });
    assert.equal(updatedPreview.data.rules, settingsPayload.rules);
    assert.equal(updatedPreview.data.canManageCommunitySettings, true);
    assert.deepEqual(updatedPreview.data.settings, {
      name: settingsPayload.name,
      description: settingsPayload.description,
      rules: settingsPayload.rules,
      joinPolicy: settingsPayload.joinPolicy,
      accessTier: 'all',
      membersCanInvite: settingsPayload.membersCanInvite,
      memberLimit: settingsPayload.memberLimit,
      tagIds: settingsPayload.tagIds,
    });

    console.log('[CHAT-R1.9] PASS canonical editable settings include normalized access tier');
    const updatedCreatorRecommendations = await getDiscoveryAsCreator({
      sourceType: 'community',
      limit: 12,
    });
    assert.equal(
      updatedCreatorRecommendations.data.items.some((item) => item.communityId === communityId),
      false,
      'Edição não deve reinserir a Comunidade nas recomendações do proprietário.'
    );
    const updatedDiscoveryPage = await getDiscoveryAsVisitor({
      sourceType: 'community',
      limit: 12,
    });
    const updatedDiscovered = updatedDiscoveryPage.data.items.find(
      (item) => item.communityId === communityId
    );
    assert.ok(updatedDiscovered, 'A Comunidade editada deve seguir em Explorar.');
    assert.equal(updatedDiscovered.name, settingsPayload.name);
    assert.equal(updatedDiscovered.access.join, 'invite_only');
    assert.equal('rules' in updatedDiscovered, false);
    assert.equal('settings' in updatedDiscovered, false);
    assert.equal('lifecycleStatus' in updatedDiscovered, false);

    const candidateBeforeInvite = await findInviteCandidateAsCreator({
      communityId,
      nickname: inviteeNickname,
    });
    assert.equal(candidateBeforeInvite.data.candidate.userId, inviteeUid);
    assert.equal(candidateBeforeInvite.data.candidate.nickname, inviteeNickname);
    assert.equal(candidateBeforeInvite.data.candidate.status, 'eligible');

    const inviteeAccount = db.doc(`users/${inviteeUid}`);
    await inviteeAccount.update({ nicknameNormalized: `${inviteeNicknameNormalized}-old` });
    const inconsistentCandidate = await findInviteCandidateAsCreator({ communityId, nickname: inviteeNickname });
    assert.equal(inconsistentCandidate.data.candidate, null);
    await inviteeAccount.update({ nicknameNormalized: inviteeNicknameNormalized });

    const missingCandidate = await findInviteCandidateAsCreator({
      communityId,
      nickname: `Inexistente ${shortRunId}`,
    });
    assert.equal(missingCandidate.data.candidate, null);

    const sentBeforeInvite = await getSentInvitesAsCreator({ communityId });
    assert.deepEqual(sentBeforeInvite.data.items, []);

    const sentInvite = await sendInviteAsCreator({
      communityId,
      receiverId: inviteeUid,
    });
    const communityInviteId = sentInvite.data.inviteId;
    assert.equal(sentInvite.data.status, 'pending');
    assert.equal(sentInvite.data.deduplicated, false);

    const candidateAfterInvite = await findInviteCandidateAsCreator({
      communityId,
      nickname: inviteeNickname,
    });
    assert.equal(candidateAfterInvite.data.candidate.status, 'invite_pending');

    const sentAfterInvite = await getSentInvitesAsCreator({ communityId });
    assert.equal(sentAfterInvite.data.items.length, 1);
    assert.equal(sentAfterInvite.data.items[0].inviteId, communityInviteId);
    assert.equal(sentAfterInvite.data.items[0].receiverId, inviteeUid);
    assert.equal(sentAfterInvite.data.items[0].receiverLabel, inviteeNickname);

    const revokedInvite = await revokeInviteAsCreator({
      inviteId: communityInviteId,
    });
    assert.equal(revokedInvite.data.status, 'revoked');

    const sentAfterRevoke = await getSentInvitesAsCreator({ communityId });
    assert.deepEqual(sentAfterRevoke.data.items, []);

    const inviteAudits = await db
      .collection('community_membership_audit')
      .where('communityId', '==', communityId)
      .get();
    inviteAuditIds = inviteAudits.docs
      .filter((document) => String(document.get('action')).startsWith(
        'community-invite-'
      ))
      .map((document) => document.id);

    await certifyCommunityRecognition(
      db, communityId, creatorUid, incompleteUid, creatorClient, incompleteClient,
      getAdminStorage(adminApp).bucket(PROJECT_ID + '.appspot.com')
    );

    await certifyCreditTransactions(db);
    await certifyCreditScale(db, eligibleUserDocument);

    console.log(
      '[community-creation:e2e] Criação direta de Comunidade validada com sucesso.'
    );
  } finally {
    const cleanup = [];

    if (communityId && creatorUid) {
      const requestId = communityId.slice('community-'.length);
      cleanup.push(
        db.doc(`communities/${communityId}/members/${creatorUid}`).delete(),
        db.doc(`community_discovery_index/${communityId}`).delete(),
        db.doc(`community_user_index/${creatorUid}/items/${communityId}`).delete(),
        db.doc(`community_creation_requests/${requestId}`).delete(),
        db.doc(`community_membership_audit/community-create-${requestId}`).delete(),
        db.doc(`communities/${communityId}`).delete()
      );
    }

    if (settingsRequestId) {
      cleanup.push(
        db.doc(`community_settings_requests/${settingsRequestId}`).delete(),
        db.doc(
          `community_settings_audit/settings-${settingsRequestId}`
        ).delete()
      );
    }

    if (communityId && feedRequestId) {
      cleanup.push(
        db.doc(
          `community_feed_posts/${communityId}/items/${feedRequestId}`
        ).delete(),
        db.doc(
          `community_public_feed/${communityId}/items/${feedRequestId}`
        ).delete(),
        db.doc(`community_feed_requests/${feedRequestId}`).delete(),
        db.doc(`community_feed_audit/post-${feedRequestId}`).delete(),
        db.doc(`community_feed_user_state/${creatorUid}`).delete(),
        db.doc(
          `community_feed_user_posts/${creatorUid}/items/${communityId}:${feedRequestId}`
        ).delete()
      );
    }

    if (feedActionRequestId) {
      cleanup.push(
        db.doc(`community_feed_requests/${feedActionRequestId}`).delete(),
        db.doc(`community_feed_audit/action-${feedActionRequestId}`).delete(),
        db.doc(
          `community_feed_user_actions/${creatorUid}/items/${communityId}:${feedRequestId}`
        ).delete()
      );
    }

    if (feedReportId) {
      cleanup.push(db.doc(`moderation_reports/${feedReportId}`).delete());
    }

    if (communityId && feedRequestId && feedCommentRequestId) {
      cleanup.push(
        db.doc(
          `community_feed_posts/${communityId}/items/${feedRequestId}/comments/${feedCommentRequestId}`
        ).delete(),
        db.doc(`community_feed_requests/${feedCommentRequestId}`).delete(),
        db.doc(`community_feed_audit/comment-${feedCommentRequestId}`).delete(),
        db.doc(
          `community_feed_user_comments/${incompleteUid}/items/${communityId}:${feedRequestId}:${feedCommentRequestId}`
        ).delete()
      );
    }

    if (feedCommentActionRequestId) {
      cleanup.push(
        db.doc(`community_feed_requests/${feedCommentActionRequestId}`).delete(),
        db.doc(
          `community_feed_audit/comment-action-${feedCommentActionRequestId}`
        ).delete()
      );
    }

    if (feedCommentReportId) {
      cleanup.push(db.doc(`moderation_reports/${feedCommentReportId}`).delete());
    }

    for (const notificationId of communityNotificationIds) {
      cleanup.push(db.doc(`notifications/${notificationId}`).delete());
    }

    if (incompleteUid) {
      const reportRateLimitId = createHash('sha256')
        .update(`reportCommunityFeedPost:${incompleteUid}`)
        .digest('hex');
      const reactionRateLimitId = createHash('sha256')
        .update(`toggleCommunityFeedReaction:${incompleteUid}`)
        .digest('hex');
      const commentRateLimitId = createHash('sha256')
        .update(`createCommunityFeedComment:${incompleteUid}`)
        .digest('hex');
      cleanup.push(
        db.doc(
          `backend_rate_limits/backend-rate-limit__${reportRateLimitId}`
        ).delete(),
        db.doc(
          `backend_rate_limits/backend-rate-limit__${reactionRateLimitId}`
        ).delete(),
        db.doc(
          `backend_rate_limits/backend-rate-limit__${commentRateLimitId}`
        ).delete()
      );
    }

    if (creatorUid) {
      const commentReportRateLimitId = createHash('sha256')
        .update(`reportCommunityFeedComment:${creatorUid}`)
        .digest('hex');
      cleanup.push(
        db.doc(
          `backend_rate_limits/backend-rate-limit__${commentReportRateLimitId}`
        ).delete()
      );
    }

    if (communityId && incompleteUid && feedRequestId) {
      cleanup.push(
        db.doc(`communities/${communityId}/members/${incompleteUid}`).delete(),
        db.doc(
          `community_feed_posts/${communityId}/items/${feedRequestId}/reactions/${incompleteUid}`
        ).delete(),
        db.doc(
          `community_feed_user_reactions/${incompleteUid}/items/${communityId}:${feedRequestId}`
        ).delete()
      );
    }

    if (communityId && inviteeUid) {
      cleanup.push(
        db.doc(`invites/community:${communityId}:to:${inviteeUid}`).delete(),
        db.doc(
          `notifications/community_invite_received_${communityId}_${inviteeUid}`
        ).delete()
      );
    }

    for (const auditId of inviteAuditIds) {
      cleanup.push(db.doc(`community_membership_audit/${auditId}`).delete());
    }

    if (creatorUid) {
      cleanup.push(
        db.doc(`entitlements/platform_subscription_${creatorUid}`).delete(),
        db.doc(`users/${creatorUid}`).delete()
      );
    }
    if (incompleteUid) {
      cleanup.push(db.doc(`users/${incompleteUid}`).delete());
    }
    if (inviteeUid) {
      const inviteeIndexSnapshot = await db
        .collection('public_index')
        .where('uid', '==', inviteeUid)
        .get()
        .catch(() => null);
      for (const document of inviteeIndexSnapshot?.docs ?? []) {
        cleanup.push(document.ref.delete());
      }
      cleanup.push(
        db.doc(`public_profiles/${inviteeUid}`).delete(),
        db.doc(`users/${inviteeUid}`).delete()
      );
    }

    await Promise.allSettled(cleanup);

    if (creatorUid) {
      await adminAuth.deleteUser(creatorUid).catch(() => undefined);
    }
    if (incompleteUid) {
      await adminAuth.deleteUser(incompleteUid).catch(() => undefined);
    }
    if (inviteeUid) {
      await adminAuth.deleteUser(inviteeUid).catch(() => undefined);
    }

    await Promise.allSettled([
      deleteClientApp(creatorClient.app),
      deleteClientApp(incompleteClient.app),
      deleteAdminApp(adminApp),
    ]);
  }
}

run().catch((error) => {
  console.error('[community-creation:e2e] Falha:', error);
  process.exitCode = 1;
});
