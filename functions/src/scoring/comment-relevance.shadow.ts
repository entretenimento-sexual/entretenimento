// R1.6.24 OBSERVE_ONLY. Only canonical, currently eligible snapshots enter
// this reducer. Rebuild the affected target on revocation or late evidence.
export const COMMENT_RELEVANCE_VERSION = 1;
export const COMMENT_DAY_MS = 86_400_000;
export const MEDIA_COMMENT_HALF_LIFE_DAYS = 30;

export interface CommentEvidence {
  readonly target: string;
  readonly id: string;
  readonly actor: string;
  readonly createdAt: number;
  readonly eligible: boolean;
}

export interface CommentPulse {
  readonly at: number;
  readonly count: number;
}

// Scope by the full target path, including the owner and the media domain.
// One contribution per participant per UTC day. An edit cannot move its date.
export function commentPulses(
  target: string, owner: string, events: readonly CommentEvidence[], now: number
): CommentPulse[] {
  if (!target || !owner || !Number.isSafeInteger(now) || now <= 0) throw new Error('Invalid comment scope');
  const byId = new Map<string, CommentEvidence>();
  for (const event of events) {
    if (event.target !== target || !event.id || !event.actor) continue;
    const prior = byId.get(event.id);
    if (prior && (prior.actor !== event.actor || prior.createdAt !== event.createdAt ||
        prior.eligible !== event.eligible)) throw new Error('Conflicting comment snapshot');
    byId.set(event.id, event);
  }
  const first = new Map<string, number>();
  for (const event of byId.values()) {
    if (event.eligible !== true || event.actor === owner || !Number.isSafeInteger(event.createdAt) ||
        event.createdAt <= 0 || event.createdAt > now) continue;
    const key = Math.floor(event.createdAt / COMMENT_DAY_MS) + '/' + event.actor;
    first.set(key, Math.min(first.get(key) ?? event.createdAt, event.createdAt));
  }
  const counts = new Map<number, number>();
  for (const at of first.values()) counts.set(at, (counts.get(at) ?? 0) + 1);
  return [...counts].sort(([a], [b]) => a - b).map(([at, count]) => ({ at, count }));
}

export interface CommentMomentum {
  readonly at: number;
  readonly units: number;
}

// Decay in score space. Cap before aging so a large burst cannot leave an
// invisible reserve above saturation. One new pulse adds only its own units.
export function projectCommentUnits(
  state: CommentMomentum, now: number, days: number, weight = 1
): number {
  if (!Number.isSafeInteger(now) || now < state.at || !Number.isFinite(state.units) || state.units < 0 ||
      !Number.isFinite(days) || days <= 0 || !Number.isFinite(weight) || weight <= 0) {
    throw new Error('Invalid comment projection');
  }
  if (now === state.at) return state.units;
  const remaining = 2 ** (-(now - state.at) / (COMMENT_DAY_MS * days));
  return Math.expm1(Math.log1p(weight * state.units) * remaining) / weight;
}

export function accumulateComments(
  pulses: readonly CommentPulse[], days: number, cap: number, weight = 1,
  initial: CommentMomentum = { at: 0, units: 0 },
): CommentMomentum {
  if (!Number.isFinite(cap) || cap <= 0) throw new Error('Invalid comment cap');
  let state = initial;
  for (const pulse of pulses) {
    if (!Number.isSafeInteger(pulse.count) || pulse.count <= 0 || pulse.at <= 0) throw new Error('Invalid pulse');
    const previous = projectCommentUnits(state, pulse.at, days, weight);
    state = { at: pulse.at, units: Math.min(cap, previous + pulse.count) };
  }
  return state;
}
