// functions/src/promotion-boost/run-promotion-boost-lifecycle.schedule.ts
import { onSchedule } from 'firebase-functions/v2/scheduler';

import { FUNCTIONS_REGION } from '../config/functions-region';
import { db } from '../firebaseApp';

import { completePromotionBatch } from './photo-promotion-slot';

const SWEEP_LIMIT = 200;
const BATCH_SIZE = 100;

export const runPromotionBoostLifecycle = onSchedule(
  {
    region: FUNCTIONS_REGION,
    schedule: 'every 60 minutes',
    timeZone: 'America/Sao_Paulo',
  },
  async () => {
    const now = Date.now();
    for (let processed = 0; processed < SWEEP_LIMIT; processed += BATCH_SIZE) {
      if (await completePromotionBatch(db, now, BATCH_SIZE) < BATCH_SIZE) break;
    }
  }
);
