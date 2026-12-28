// functions/src/community/sync-community-feed-realtime.trigger.ts
// -----------------------------------------------------------------------------
// SYNC COMMUNITY FEED REALTIME
// -----------------------------------------------------------------------------
// Espelha somente um evento mínimo e não sensível de cada publicação. O cliente
// usa esse documento como sinal incremental; conteúdo/capacidades continuam
// vindo de callable autorizada. Tombstones permitem remover itens legados que
// nunca haviam sido espelhados antes desta versão.
//
// O estado canônico da Comunidade sempre é relido antes de persistir. Em
// Comunidades arquivadas, agendadas para exclusão ou já inexistentes, inclusive
// quando um evento antigo chega atrasado, o realtime é apagado e nunca recriado.
// -----------------------------------------------------------------------------

import { logger } from 'firebase-functions';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';

import { FUNCTIONS_REGION } from '../config/functions-region';
import { db } from '../firebaseApp';
import {
  buildProductCalibrationRuntimeObservation,
} from '../shared/observability/product-calibration-observation.policy';
import { shouldDeleteCommunityFeedRealtimeProjection } from './community-feed-realtime-cleanup.policy';
import { buildCommunityFeedRealtimeProjection } from './community-feed-realtime.projection';

export const syncCommunityFeedRealtime = onDocumentWritten(
  {
    document: 'community_public_feed/{communityId}/items/{postId}',
    region: FUNCTIONS_REGION,
  },
  async (event) => {
    const communityId = String(event.params['communityId'] ?? '').trim();
    const postId = String(event.params['postId'] ?? '').trim();
    if (!communityId || !postId) return;

    const before = event.data?.before.exists
      ? event.data.before.data()
      : null;
    const after = event.data?.after;
    if (!after) return;
    const realtimeRef = db
      .collection('community_feed_realtime')
      .doc(communityId)
      .collection('items')
      .doc(postId);
    const communityRef = db.collection('communities').doc(communityId);
    const sourceRef = db.collection('community_public_feed').doc(communityId)
      .collection('items').doc(postId);
    const result = await db.runTransaction(async tx => {
      const [communitySnapshot, source] = await tx.getAll(communityRef, sourceRef);
      if (shouldDeleteCommunityFeedRealtimeProjection(source.exists, communitySnapshot.data())) {
        tx.delete(realtimeRef);
        return 'deleted' as const;
      }

      // R2.34. The event may predate moderation, deletion or recreation.
      // Read the source in the write transaction so a concurrent change retries.
      const version = after.updateTime;
      if (source.exists !== after.exists ||
          (source.exists && (!version || source.updateTime?.seconds !== version.seconds ||
            source.updateTime?.nanoseconds !== version.nanoseconds))) {
        return null;
      }
      const current = buildCommunityFeedRealtimeProjection(
        postId, before, source.data() ?? null, Date.now()
      );
      if (current) tx.set(realtimeRef, current);
      return current;
    });

    if (result === 'deleted') {
      logger.debug('community_feed_realtime_deleted_for_terminal_state', {
        communityId,
        postId,
        calibrationObservation: buildProductCalibrationRuntimeObservation({
          metric: 'community.projection.derived_writes_per_source_event',
          value: 1,
          source: 'community_feed_realtime',
        }),
      });
      return;
    }

    const projection = result;

    if (!projection) {
      logger.debug('community_feed_realtime_no_projection', {
        communityId,
        postId,
        calibrationObservation: buildProductCalibrationRuntimeObservation({
          metric: 'community.projection.derived_writes_per_source_event',
          value: 0,
          source: 'community_feed_realtime',
        }),
      });
      return;
    }

    logger.debug('community_feed_realtime_synced', {
      communityId,
      postId,
      state: projection.state,
      calibrationObservation: buildProductCalibrationRuntimeObservation({
        metric: 'community.projection.derived_writes_per_source_event',
        value: 1,
        source: 'community_feed_realtime',
      }),
    });
  }
);
