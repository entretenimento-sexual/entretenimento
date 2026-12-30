import {
  Observable, catchError, defer, distinctUntilChanged, endWith, map, of,
  shareReplay, startWith, switchMap,
} from 'rxjs';

// Experimental. Only the visual fixture supplies these immutable snapshots.
// A session is the operational identity, not just the account UID.
export interface VisitSession {
  readonly uid: string;
}

export interface VisitEligibility {
  readonly session: VisitSession | null;
  readonly storeUid: string | null;
  readonly canRun: boolean;
  readonly recommended: boolean;
  readonly visible: boolean;
  readonly grant: { readonly session: VisitSession; readonly allowed: boolean } | null;
  readonly history: {
    readonly session: VisitSession;
    readonly generation: number;
    readonly visits: ReadonlySet<string>;
    readonly ready: boolean;
  } | null;
  readonly blocks: {
    readonly session: VisitSession;
    readonly phase: 'loading' | 'ready' | 'error';
    readonly uids: ReadonlySet<string>;
  } | null;
}

export interface VisitRequest {
  readonly session: VisitSession;
  readonly generation: number;
}

export interface VisitPage {
  // Echo the local request object captured before loading the page.
  readonly request: VisitRequest;
  readonly authorized: ReadonlySet<string>;
  readonly advanced: ReadonlySet<string>;
}

function admitted(state: VisitEligibility | null) {
  const session = state?.session;
  const history = state?.history;
  const blocks = state?.blocks;
  if (!session?.uid || state?.storeUid !== session.uid || state.canRun !== true ||
      state.recommended !== true || state.visible !== true ||
      state.grant?.session !== session || state.grant.allowed !== true ||
      history?.session !== session || history.ready !== true || !history.visits.size ||
      !Number.isSafeInteger(history.generation) || history.generation < 0 ||
      blocks?.session !== session || blocks.phase !== 'ready') return null;
  return { session, history, blocks };
}

// Owned by the visual list provider, never by a card instance. The clock
// must be monotonic for the life of this document.
export function visitCooldown(now: () => number) {
  const sessions = new WeakMap<VisitSession, Map<string, number>>();
  const duration = 24 * 60 * 60 * 1000;
  return (session: VisitSession, uid: string): boolean => {
    const at = now();
    if (!Number.isFinite(at)) return false;
    const deadlines = sessions.get(session) ?? new Map<string, number>();
    for (const [target, until] of deadlines) {
      if (at >= until) deadlines.delete(target);
    }
    if (deadlines.has(uid)) return false;
    deadlines.set(uid, at + duration);
    sessions.set(session, deadlines);
    return true;
  };
}

// Capture a single immutable admission. Re-read the authority at delivery,
// even if cancellation of the pending observer has not propagated yet.
export function visitConfirmation(
  uid: string,
  promoted: ReadonlySet<string>,
  current: () => VisitEligibility | null,
  active: () => boolean,
  claim: ReturnType<typeof visitCooldown>
): () => boolean {
  const origin = current();
  let consumed = false;
  return () => {
    if (consumed) return false;
    consumed = true;
    const state = current();
    if (!origin || state !== origin || !active() || !promoted.has(uid)) return false;
    const valid = admitted(state);
    return !!valid && !!uid && uid !== valid.session.uid &&
      valid.history.visits.has(uid) && !valid.blocks.uids.has(uid) && claim(valid.session, uid);
  };
}

export function eligibleVisitPromotions$(
  state$: Observable<VisitEligibility | null>,
  pageFor: (request: VisitRequest) => Observable<VisitPage | null>,
  report: (error: unknown) => void
): Observable<ReadonlySet<string> | null> {
  const fail = (error: unknown) => {
    report(error);
    return of(null);
  };
  return state$.pipe(
    distinctUntilChanged(),
    endWith(null),
    switchMap(state => {
      const valid = admitted(state);
      if (!valid) return of(null);
      const { session, history, blocks } = valid;
      const request: VisitRequest = { session, generation: history.generation };
      return defer(() => pageFor(request)).pipe(
        map(page => {
          if (page?.request !== request) return null;
          const targets = new Set<string>();
          for (const uid of page.advanced) {
            if (uid && uid !== session.uid && history.visits.has(uid) &&
                page.authorized.has(uid) && !blocks.uids.has(uid)) targets.add(uid);
          }
          return targets.size ? targets : null;
        }),
        startWith(null),
        catchError(fail)
      );
    }),
    startWith(null),
    catchError(fail),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );
}
