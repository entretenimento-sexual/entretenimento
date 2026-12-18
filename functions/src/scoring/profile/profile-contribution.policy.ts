import { summarizeProfileVisitReciprocity } from '../../discovery/profile-visit-event.policy';
import { PRIVATE_VISIT_HISTORY_MAX_AGE_MS } from '../../discovery/private-visit-history.policy';

// Server-side experiment only. Supply a current, authorized snapshot, never client payloads.
export interface AuthorEvidence {
  readonly eventId: string;
  readonly authorUid: string;
  readonly actorUid: string;
  readonly kind: 'photo-rating' | 'video-completion' | 'community-reply';
  readonly occurredAtMs: number;
  readonly publicAndEligible: boolean;
  readonly alreadyCredited: boolean;
}

const DOMAINS = {
  'photo-rating': 'photo',
  'video-completion': 'video',
  'community-reply': 'community',
} as const;

// R1.4.21 sensitivity parameter, not a production threshold.
const PARTICIPANTS_PER_DOMAIN = 5;

function validUid(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

function summarizeAuthorship(ownerUid: string, events: readonly AuthorEvidence[], nowMs: number) {
  const participants = {
    photo: new Set<string>(),
    video: new Set<string>(),
    community: new Set<string>(),
  };
  const seen = new Map<string, AuthorEvidence>();
  for (const event of events) {
    if (!event || typeof event.eventId !== 'string' || !event.eventId.trim() ||
        event.authorUid !== ownerUid || !validUid(event.actorUid) ||
        typeof event.kind !== 'string' || !Object.hasOwn(DOMAINS, event.kind) ||
        !Number.isSafeInteger(event.occurredAtMs) || event.occurredAtMs <= 0) {
      throw new Error('Invalid author evidence.');
    }
    const previous = seen.get(event.eventId);
    if (previous) {
      if (previous.actorUid !== event.actorUid || previous.kind !== event.kind ||
          previous.occurredAtMs !== event.occurredAtMs || previous.publicAndEligible !== event.publicAndEligible ||
          previous.alreadyCredited !== event.alreadyCredited) {
        throw new Error('Conflicting author evidence.');
      }
      continue;
    }
    seen.set(event.eventId, event);
    if (event.publicAndEligible !== true || event.alreadyCredited !== false || event.actorUid === ownerUid ||
        event.occurredAtMs > nowMs || nowMs - event.occurredAtMs >= PRIVATE_VISIT_HISTORY_MAX_AGE_MS) continue;
    participants[DOMAINS[event.kind]].add(event.actorUid);
  }

  const normalized = (actors: Set<string>) => Math.min(1, actors.size / PARTICIPANTS_PER_DOMAIN);
  const photo = normalized(participants.photo);
  const video = normalized(participants.video);
  const community = normalized(participants.community);
  return { photo, video, community, contribution: (photo + video + community) / 3 };
}

function summarizeIncomingVisits(ownerUid: string, buckets: readonly unknown[], nowMs: number) {
  const byVisitor = new Map<string, unknown[]>();
  for (const bucket of buckets) {
    const entry = bucket as { visitorUid?: unknown; targetUid?: unknown } | null;
    if (!entry || entry.targetUid !== ownerUid || !validUid(entry.visitorUid) || entry.visitorUid === ownerUid) {
      throw new Error('Invalid incoming profile visit.');
    }
    const group = byVisitor.get(entry.visitorUid) ?? [];
    group.push(bucket);
    byVisitor.set(entry.visitorUid, group);
  }

  let uniqueVisitors = 0;
  let qualifiedVisits = 0;
  let returningVisitors = 0;
  for (const [visitorUid, group] of byVisitor) {
    const { incoming } = summarizeProfileVisitReciprocity(ownerUid, visitorUid, group, nowMs);
    if (!incoming.qualifiedVisitCount) continue;
    uniqueVisitors++;
    qualifiedVisits += incoming.qualifiedVisitCount;
    if (incoming.qualifiedVisitCount > 1) returningVisitors++;
  }
  return { uniqueVisitors, qualifiedVisits, returningVisitors };
}

/** Recompute from scratch. No identifiers, ranking writes or visit bonus in the result. */
export function summarizeProfileContribution(
  ownerUid: string,
  events: readonly AuthorEvidence[],
  visitBuckets: readonly unknown[],
  nowMs: number
) {
  if (!validUid(ownerUid) || !Number.isSafeInteger(nowMs) || nowMs <= 0 ||
      !Number.isSafeInteger(nowMs + PRIVATE_VISIT_HISTORY_MAX_AGE_MS)) {
    throw new Error('Invalid profile contribution context.');
  }
  return {
    version: 1 as const,
    mode: 'OBSERVE_ONLY' as const,
    authorship: summarizeAuthorship(ownerUid, events, nowMs),
    visits: summarizeIncomingVisits(ownerUid, visitBuckets, nowMs),
  };
}
