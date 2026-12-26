// functions/src/community/community-feed-activity.policy.ts
// -----------------------------------------------------------------------------
// COMMUNITY FEED ACTIVITY POLICY
// -----------------------------------------------------------------------------
// A projeção do mural é backend-only. Apenas publicação válida/reativada ou
// crescimento real de comentários renova o relógio de atividade da Comunidade.
// Reações continuam visíveis no card, mas o toggle reversível não compra frescor
// nem momentum de ranking.
// -----------------------------------------------------------------------------

const MAX_INTERACTION_DELTA_PER_WRITE = 1_000;
const ROOT_COMMENT_ORIGIN_PATH = new RegExp([
  '^community_feed_posts/([A-Za-z0-9:_-]{1,128})/items/',
  '([A-Za-z0-9:_-]{1,128})/comments/',
  '([A-Za-z0-9:_-]{1,128})$',
].join(''));

function normalizeCount(value: unknown): number {
  const parsed = Math.trunc(Number(value));
  return Number.isFinite(parsed) ? Math.max(parsed, 0) : 0;
}

function isActiveProjection(raw: unknown): boolean {
  const source = (raw ?? {}) as Record<string, unknown>;
  return (source['kind'] === 'text' || source['kind'] === 'photo' || source['kind'] === 'location')
    && source['status'] === 'active'
    && source['moderationState'] === 'active';
}

export function resolveCommunityFeedInteractionDelta(
  rawBefore: unknown,
  rawAfter: unknown
): number {
  if (!isActiveProjection(rawBefore) || !isActiveProjection(rawAfter)) {
    return 0;
  }

  const before = (rawBefore ?? {}) as Record<string, unknown>;
  const after = (rawAfter ?? {}) as Record<string, unknown>;
  const beforeMetrics = (before['metrics'] ?? {}) as Record<string, unknown>;
  const afterMetrics = (after['metrics'] ?? {}) as Record<string, unknown>;
  const commentGrowth = Math.max(
    normalizeCount(afterMetrics['commentCount'])
      - normalizeCount(beforeMetrics['commentCount']),
    0
  );

  return Math.min(commentGrowth, MAX_INTERACTION_DELTA_PER_WRITE);
}

export function isCommunityFeedTransitionMeaningful(
  rawBefore: unknown,
  rawAfter: unknown
): boolean {
  if (!isActiveProjection(rawAfter)) return false;
  if (!isActiveProjection(rawBefore)) return true;

  return resolveCommunityFeedInteractionDelta(rawBefore, rawAfter) > 0;
}

/**
 * R2.3.3 OBSERVE_ONLY: correlaciona a origem operacional de um comentário
 * raiz com o recibo existente do callable ou, na R2.3.4, com a auditoria
 * de criação existente após expiração do recibo. Não deduz identidade da
 * projeção, não concede elegibilidade e não altera o gatilho produtivo.
 */
export function resolveCommunityRootCommentOrigin(
  sourcePath: string,
  rawSource: unknown,
  evidencePath: string,
  rawEvidence: unknown
): { sourcePath: string; projectionPath: string } | null {
  const match = ROOT_COMMENT_ORIGIN_PATH.exec(sourcePath);
  if (!match) return null;
  const [, communityId, postId, commentId] = match;
  const source = (rawSource ?? {}) as Record<string, unknown>;
  const evidence = (rawEvidence ?? {}) as Record<string, unknown>;
  const actorUid = source['actorUid'];
  if (
    typeof actorUid !== 'string' || !actorUid.trim() || actorUid !== actorUid.trim()
    || actorUid.length > 128 || actorUid.includes('/')
  ) return null;
  if (evidencePath === 'community_feed_requests/' + commentId) {
    if (evidence['kind'] !== 'comment_create' || evidence['requestId'] !== commentId) return null;
  } else if (evidencePath === 'community_feed_audit/comment-' + commentId) {
    const createdAt = source['createdAt'] as { toMillis?: () => number } | undefined;
    const auditedAt = evidence['createdAt'];
    if (
      evidence['action'] !== 'community-feed-comment-created'
      || typeof auditedAt !== 'number' || !Number.isSafeInteger(auditedAt) || auditedAt <= 0
      || typeof createdAt?.toMillis !== 'function' || createdAt.toMillis() !== auditedAt
    ) return null;
  } else {
    return null;
  }
  for (const row of [source, evidence]) {
    if (
      row['communityId'] !== communityId || row['postId'] !== postId
      || row['commentId'] !== commentId || row['actorUid'] !== actorUid
      || row['replyToCommentId'] !== null
    ) return null;
  }
  // A identidade histórica permanece após moderação. Crédito e visibilidade
  // dependem separadamente da situação operacional corrente.
  return { sourcePath, projectionPath: 'community_public_feed/' + communityId + '/items/' + postId };
}
