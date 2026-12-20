// R1.6.25. Experimental calibration. Neither lifetime counters nor public
// scores are written from these projections.
export const SIGNAL_RELEVANCE_VERSION = 1;
export const SIGNAL_DAY_MS = 86_400_000;
export const HALF_LIFE_DAYS = Object.freeze({
  view: 7, reaction: 14, comment: 30, retention: 60, rating: 90,
});

export interface SignalMomentum {
  readonly at: number;
  readonly units: number;
}

export function remainingSignal(at: number, now: number, days: number): number {
  if (!Number.isSafeInteger(at) || at < 0 || !Number.isSafeInteger(now) || now < at ||
      !Number.isFinite(days) || days <= 0) throw new Error('Invalid signal clock');
  return 2 ** (-(now - at) / (SIGNAL_DAY_MS * days));
}

// Apply age in score space so excess activity cannot delay the start of cooling.
export function projectSignal(state: SignalMomentum, now: number, days: number, weight = 1): number {
  if (!Number.isFinite(state.units) || state.units < 0 || !Number.isFinite(weight) || weight <= 0) {
    throw new Error('Invalid signal projection');
  }
  const remaining = remainingSignal(state.at, now, days);
  return remaining === 1 ? state.units : Math.expm1(Math.log1p(weight * state.units) * remaining) / weight;
}

export function signalSnapshot(
  values: ReadonlyMap<number, number>, days: number, cap: number, weight = 1,
  initial: SignalMomentum = { at: 0, units: 0 }
): SignalMomentum {
  if (!Number.isFinite(cap) || cap <= 0) throw new Error('Invalid signal cap');
  let state = initial;
  for (const [at, amount] of [...values].sort(([a], [b]) => a - b)) {
    if (!Number.isFinite(amount) || amount < 0 || at <= state.at) throw new Error('Invalid signal amount');
    state = { at, units: Math.min(cap, projectSignal(state, at, days, weight) + amount) };
  }
  return state;
}
