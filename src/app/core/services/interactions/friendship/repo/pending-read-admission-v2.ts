import { EMPTY, Observable, defer, from, of, switchMap, throwError, timer } from 'rxjs';
import {
  MAX_WAIT_MS, type PendingReadAdmissionDecision, type PendingReadLease, type PendingReadLedgerEvidence,
} from './pending-read-admission';
import { PendingReadTransactionalLedger, type TransactionalReservation } from './pending-read-transactional-ledger';

const RECHECK_MS = 1_000;

function unavailable(): Error {
  return Object.assign(new Error('Não foi possível coordenar as consultas de solicitações.'), {
    code: 'functions/unavailable',
  });
}

/**
 * Candidate adapter with the same wait$ contract as V1. The actual production
 * selection remains V1 until the cutover policy is explicitly decided.
 * Storage failure cannot select V1, bypass admission or start HTTP.
 */
export class PendingReadAdmissionV2 {
  constructor(
    private readonly document?: Document,
    private readonly elapsedClock: () => number = () => performance.now(),
    // Only a future certified cutover may supply a stable legacy snapshot.
    // The normal V2 certification and production V1 selection are unchanged.
    private readonly stableLegacySnapshot?: () => string | null,
  ) {}

  wait$(uid: string, isCurrent: () => boolean, onWait: () => void,
    onDecision: (decision: PendingReadAdmissionDecision) => void = () => {},
    onReservation: (lease: PendingReadLease) => void = () => {},
    onLedger: (evidence: PendingReadLedgerEvidence) => void = () => {}): Observable<void> {
    return defer(() => {
      if (!isCurrent()) return EMPTY;
      const view = this.document?.defaultView;
      const fail = (reason: PendingReadAdmissionDecision): Observable<never> => {
        if (!isCurrent()) return EMPTY;
        onDecision(reason);
        return throwError(unavailable);
      };
      if (!view) return fail('no-window');
      const subtle = view.crypto?.subtle;
      if (!subtle || typeof view.crypto.randomUUID !== 'function') return fail('no-crypto');
      let ledger: PendingReadTransactionalLedger;
      try {
        if (!view.indexedDB) return fail('storage-failed');
        ledger = new PendingReadTransactionalLedger(view.indexedDB);
      } catch { return fail('storage-failed'); }
      const started = this.elapsedClock();
      let waitingReported = false;
      const expired = (delay: number): Observable<never> => throwError(() =>
        Object.assign(new Error('Aguarde a renovação do limite de consultas.'), {
          code: 'functions/resource-exhausted',
          details: { retryAfterMs: Math.max(1, Math.ceil(delay)) },
        }));
      const wait = (delay: number, retry: () => Observable<void>): Observable<void> => {
        if (!isCurrent()) return EMPTY;
        if (!waitingReported) {
          waitingReported = true;
          onDecision('waiting');
          onWait();
        }
        const remaining = MAX_WAIT_MS - (this.elapsedClock() - started);
        if (remaining <= 0) return expired(delay);
        return timer(Math.max(1, Math.min(delay, RECHECK_MS, remaining))).pipe(switchMap(retry));
      };
      const reserve$ = (key: string, id: string): Observable<TransactionalReservation> =>
        new Observable(sink => {
          const controller = new AbortController();
          void ledger.reserve(key, id, controller.signal, this.stableLegacySnapshot).then(result => {
            if (!sink.closed) { sink.next(result); sink.complete(); }
          }, () => {
            if (sink.closed) return;
            if (!isCurrent()) { sink.complete(); return; }
            onDecision('storage-failed');
            sink.error(unavailable());
          });
          return () => controller.abort();
        });
      const attempt = (key: string, id: string): Observable<void> => defer(() => {
        if (!isCurrent()) return EMPTY;
        if (!view.navigator.onLine) return wait(RECHECK_MS, () => attempt(key, id));
        if (this.elapsedClock() - started >= MAX_WAIT_MS) return expired(RECHECK_MS);
        return reserve$(key, id).pipe(switchMap(result => {
          if (!isCurrent()) return EMPTY;
          if (result.mode === 'waiting') {
            if (!waitingReported) onLedger(result.evidence);
            return wait(result.delay, () => attempt(key, id));
          }
          // A committed reservation may expire or become obsolete while the
          // browser schedules this callback. Never undo the conservative charge.
          if (this.elapsedClock() - started >= MAX_WAIT_MS) return expired(RECHECK_MS);
          onLedger(result.evidence);
          onDecision('reserved');
          onReservation({
            settleSuccess: () => { void ledger.settleSuccess(key, result.id).catch(() => {}); },
          });
          return isCurrent() ? of(void 0) : EMPTY;
        }));
      });
      const key$ = defer(() => from(subtle.digest('SHA-256', new TextEncoder().encode(uid))
        .then(bytes => Array.from(new Uint8Array(bytes), v => v.toString(16).padStart(2, '0')).join(''))
        .catch(() => null)));
      return key$.pipe(switchMap(key => {
        if (!isCurrent()) return EMPTY;
        if (!key) return fail('digest-failed');
        let id: string;
        try { id = view.crypto.randomUUID(); } catch { return fail('no-crypto'); }
        return attempt(key, id);
      }));
    });
  }
}
