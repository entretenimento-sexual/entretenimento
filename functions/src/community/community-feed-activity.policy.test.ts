// functions/src/community/community-feed-activity.policy.test.ts
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isCommunityFeedTransitionMeaningful,
  resolveCommunityFeedInteractionDelta,
  resolveCommunityRootCommentOrigin,
} from './community-feed-activity.policy';

function projection(overrides: Record<string, unknown> = {}) {
  return {
    kind: 'text',
    status: 'active',
    moderationState: 'active',
    metrics: { commentCount: 0, reactionCount: 0 },
    ...overrides,
  };
}

test('nova publicação ativa é atividade significativa', () => {
  assert.equal(
    isCommunityFeedTransitionMeaningful(null, projection()),
    true
  );
  assert.equal(resolveCommunityFeedInteractionDelta(null, projection()), 0);
});

test('reativação de publicação moderada é atividade significativa sem fabricar interação', () => {
  const before = projection({ status: 'hidden' });
  const after = projection();

  assert.equal(isCommunityFeedTransitionMeaningful(before, after), true);
  assert.equal(resolveCommunityFeedInteractionDelta(before, after), 0);
});

test('crescimento de comentário renova atividade e ignora reação reversível', () => {
  const before = projection({
    metrics: { commentCount: 3, reactionCount: 4 },
  });
  const after = projection({
    metrics: { commentCount: 5, reactionCount: 7 },
  });

  assert.equal(isCommunityFeedTransitionMeaningful(before, after), true);
  assert.equal(resolveCommunityFeedInteractionDelta(before, after), 2);
});

test('crescimento isolado de reação não renova atividade nem interactionCount', () => {
  const before = projection({
    metrics: { commentCount: 3, reactionCount: 4 },
  });
  const after = projection({
    metrics: { commentCount: 3, reactionCount: 5 },
  });

  assert.equal(isCommunityFeedTransitionMeaningful(before, after), false);
  assert.equal(resolveCommunityFeedInteractionDelta(before, after), 0);
});

test('redução de métricas não vira atividade positiva', () => {
  const before = projection({
    metrics: { commentCount: 8, reactionCount: 9 },
  });
  const after = projection({
    metrics: { commentCount: 7, reactionCount: 5 },
  });

  assert.equal(isCommunityFeedTransitionMeaningful(before, after), false);
  assert.equal(resolveCommunityFeedInteractionDelta(before, after), 0);
});

test('limita saltos anormais de comentário antes de atualizar o agregado', () => {
  const before = projection();
  const after = projection({
    metrics: { commentCount: 50_000, reactionCount: 50_000 },
  });

  assert.equal(resolveCommunityFeedInteractionDelta(before, after), 1_000);
});

test('edição sem novo engajamento não renova o relógio', () => {
  assert.equal(
    isCommunityFeedTransitionMeaningful(
      projection({ text: 'Antes' }),
      projection({ text: 'Depois' })
    ),
    false
  );
});

test('conteúdo oculto ou sem moderação ativa não conta como atividade', () => {
  assert.equal(
    isCommunityFeedTransitionMeaningful(
      null,
      projection({ moderationState: 'pending' })
    ),
    false
  );
});

test('correlaciona cada origem raiz com o recibo sem deduzir identidade pelo saldo', () => {
  const sourcePath = 'community_feed_posts/group/items/post/comments/comment';
  const receiptPath = 'community_feed_requests/comment';
  const source = {
    communityId: 'group', postId: 'post', commentId: 'comment', actorUid: 'peer',
    replyToCommentId: null, status: 'active',
  };
  const receipt = { ...source, kind: 'comment_create', requestId: 'comment', commentCount: 3 };
  const expected = { sourcePath, projectionPath: 'community_public_feed/group/items/post' };
  assert.deepEqual(resolveCommunityRootCommentOrigin(sourcePath, source, receiptPath, receipt), expected);
  assert.deepEqual(resolveCommunityRootCommentOrigin(
    sourcePath, { ...source, status: 'removed' }, receiptPath, { ...receipt, commentCount: 1_000 }
  ), expected, 'histórico não equivale a elegibilidade ou saldo');
  assert.deepEqual(resolveCommunityRootCommentOrigin(
    'community_feed_posts/group/items/post/comments/other',
    { ...source, commentId: 'other' }, 'community_feed_requests/other',
    { ...receipt, commentId: 'other', requestId: 'other' }
  ), { ...expected, sourcePath: 'community_feed_posts/group/items/post/comments/other' });
});

test('rejeita origem cruzada, recibo ausente, moderação e resposta não raiz', () => {
  const sourcePath = 'community_feed_posts/group/items/post/comments/comment';
  const receiptPath = 'community_feed_requests/comment';
  const source = {
    communityId: 'group', postId: 'post', commentId: 'comment', actorUid: 'peer',
    replyToCommentId: null, status: 'active',
  };
  const receipt = { ...source, kind: 'comment_create', requestId: 'comment' };
  for (const [path, doc, receiptRef, rawReceipt] of [
    ['community_public_feed/group/items/post', source, receiptPath, receipt],
    [sourcePath + '/replies/reply', source, receiptPath, receipt],
    [sourcePath, { ...source, communityId: 'other' }, receiptPath, receipt],
    [sourcePath, { ...source, postId: 'other' }, receiptPath, receipt],
    [sourcePath, source, 'community_feed_requests/other', receipt],
    [sourcePath, source, receiptPath, null],
    [sourcePath, null, receiptPath, receipt],
    [sourcePath, source, receiptPath, { ...receipt, kind: 'comment_action' }],
    [sourcePath, source, receiptPath, { ...receipt, actorUid: 'other' }],
    [sourcePath, source, receiptPath, { ...receipt, requestId: 'other' }],
    [sourcePath, source, receiptPath, { ...receipt, commentId: 'other' }],
    [sourcePath, { ...source, replyToCommentId: 'parent' }, receiptPath, { ...receipt, replyToCommentId: 'parent' }],
  ] as const) {
    assert.equal(resolveCommunityRootCommentOrigin(path, doc, receiptRef, rawReceipt), null);
  }
});

test('reconcilia origem pela auditoria durável sem depender do recibo operacional', () => {
  const sourcePath = 'community_feed_posts/group/items/post/comments/comment';
  const auditPath = 'community_feed_audit/comment-comment';
  const createdAt = 1_700_000_000_000;
  const source = {
    communityId: 'group', postId: 'post', commentId: 'comment', actorUid: 'peer',
    replyToCommentId: null, status: 'removed', createdAt: { toMillis: () => createdAt },
  };
  const audit = { ...source, action: 'community-feed-comment-created', createdAt };
  assert.deepEqual(resolveCommunityRootCommentOrigin(sourcePath, source, auditPath, audit), {
    sourcePath, projectionPath: 'community_public_feed/group/items/post',
  });
  for (const [path, doc, evidence] of [
    [auditPath, source, { ...audit, action: 'community-feed-comment-removed' }],
    [auditPath, source, { ...audit, createdAt: createdAt + 1 }],
    [auditPath, source, { ...audit, actorUid: 'other' }],
    [auditPath, source, { ...audit, communityId: 'other' }],
    ['community_feed_audit/comment-other', source, audit],
    ['community_feed_requests/comment', source, audit],
    [auditPath, { ...source, createdAt: null }, audit],
    [auditPath, null, audit],
    [auditPath, source, null],
  ] as const) {
    assert.equal(resolveCommunityRootCommentOrigin(sourcePath, doc, path, evidence), null);
  }
});
