import { BehaviorSubject, defer, distinctUntilChanged, firstValueFrom, from, map, Observable, of, timeout } from 'rxjs';

export type ControlledDocumentTransportState =
  'idle' | 'draining' | 'suspending' | 'prepared' | 'restoring' | 'recovery-required';
export type ControlledDocumentTransportResult = 'prepared' | 'cancelled' | 'busy' | 'failed';

export interface ControlledDocumentTransportPort {
  drain(): Promise<void>;
  suspend(): Promise<void>;
  resume(): Promise<void>;
  report(error: unknown, phase: 'prepare' | 'resume'): void;
}

type Settlement = { kind: 'ok' } | { kind: 'error'; error: unknown };
type DeadlineResult = Settlement | { kind: 'timeout' };
interface TransitionAttempt { cancelled: boolean; }

/**
 * Preparation only for explicitly controlled document replacement.
 * Consumers must close their own admissions using canAdmit$ and the existing
 * operational generation. This is not an authentication authority or a
 * global SDK interception. Native navigation is deliberately not intercepted.
 *
 * SDK promises are not abortable. A deadline bounds the caller's wait, not
 * the underlying operation. Admission stays closed until compensation settles.
 */
export class ControlledDocumentTransportTransition {
  private readonly state = new BehaviorSubject<ControlledDocumentTransportState>('idle');
  // Read the latest snapshot, not an outer emission superseded by a reentrant observer.
  readonly state$ = this.state.pipe(map(() => this.state.value), distinctUntilChanged());
  readonly canAdmit$ = this.state$.pipe(map(state => state === 'idle'), distinctUntilChanged());

  private active: TransitionAttempt | null = null;

  get stateSnapshot(): ControlledDocumentTransportState { return this.state.value; }

  constructor(
    private readonly port: ControlledDocumentTransportPort,
    private readonly drainTimeoutMs = 3000,
    private readonly suspendTimeoutMs = 3000,
    private readonly resumeTimeoutMs = 3000
  ) {}

  prepare$(isCurrent: () => boolean): Observable<ControlledDocumentTransportResult> {
    return defer(() => {
      if (this.active) return of<ControlledDocumentTransportResult>('busy');
      try {
        if (!isCurrent()) return of<ControlledDocumentTransportResult>('cancelled');
      } catch (error: unknown) {
        this.report(error, 'prepare');
        return of<ControlledDocumentTransportResult>('failed');
      }
      if (this.active) return of<ControlledDocumentTransportResult>('busy');
      const attempt: TransitionAttempt = { cancelled: false };
      this.active = attempt;
      this.state.next('draining');
      return from(this.prepare(attempt, isCurrent));
    });
  }

  /** Cancellation cannot abort an SDK promise that has already started. */
  cancel(): void {
    const attempt = this.active;
    if (!attempt) return;
    attempt.cancelled = true;
    if (this.state.value === 'prepared') void this.restore(attempt);
  }

  /** The caller must restore if navigation is abandoned after preparation. */
  resume$(): Observable<boolean> {
    return defer(() => {
      const attempt = this.active;
      if (!attempt || (this.state.value !== 'prepared' && this.state.value !== 'recovery-required')) {
        return of(false);
      }
      return from(this.restore(attempt));
    });
  }

  private async prepare(attempt: TransitionAttempt, isCurrent: () => boolean): Promise<ControlledDocumentTransportResult> {
    let suspensionAttempted = false;
    try {
      if (!this.isEligible(attempt, isCurrent)) {
        this.release(attempt);
        return 'cancelled';
      }
      const drain = await this.withDeadline(this.settle(() => this.port.drain()), this.drainTimeoutMs);
      if (drain.kind !== 'ok') {
        this.report(this.failure(drain, 'drain'), 'prepare');
        this.release(attempt);
        return 'failed';
      }
      if (!this.isEligible(attempt, isCurrent)) {
        this.release(attempt);
        return 'cancelled';
      }
      this.state.next('suspending');
      // Subscribers can synchronously invalidate the generation during emission.
      if (!this.isEligible(attempt, isCurrent)) {
        this.release(attempt);
        return 'cancelled';
      }
      suspensionAttempted = true;
      const suspension = this.settle(() => this.port.suspend());
      const result = await this.withDeadline(suspension, this.suspendTimeoutMs);
      if (result.kind === 'timeout') {
        attempt.cancelled = true;
        this.report(this.failure(result, 'suspend'), 'prepare');
        // Do not resume before the outstanding suspension actually settles.
        // Keep the same attempt exclusively responsible for compensation.
        void suspension.then(late => {
          if (late.kind === 'error') this.report(late.error, 'prepare');
          return this.restore(attempt);
        });
        return 'failed';
      }
      if (result.kind === 'error') {
        this.report(result.error, 'prepare');
        await this.restore(attempt);
        return 'failed';
      }
      if (!this.isEligible(attempt, isCurrent)) return (await this.restore(attempt)) ? 'cancelled' : 'failed';
      this.state.next('prepared');
      // An observer may synchronously cancel or resume on the prepared event.
      if (this.active !== attempt || this.state.value !== 'prepared') return 'cancelled';
      if (!this.isEligible(attempt, isCurrent)) return (await this.restore(attempt)) ? 'cancelled' : 'failed';
      return 'prepared';
    } catch (error: unknown) {
      this.report(error, 'prepare');
      if (suspensionAttempted) await this.restore(attempt);
      else this.release(attempt);
      return 'failed';
    }
  }

  private isEligible(attempt: TransitionAttempt, isCurrent: () => boolean): boolean {
    return this.active === attempt && !attempt.cancelled && isCurrent();
  }

  private async restore(attempt: TransitionAttempt): Promise<boolean> {
    if (this.active !== attempt || this.state.value === 'restoring') return false;
    this.state.next('restoring');
    const restoration = this.settle(() => this.port.resume());
    const result = await this.withDeadline(restoration, this.resumeTimeoutMs);
    if (result.kind === 'timeout') {
      this.report(this.failure(result, 'resume'), 'resume');
      // A second enableNetwork or a new suspension must not race this promise.
      void restoration.then(late => this.finishRestore(attempt, late));
      return false;
    }
    return this.finishRestore(attempt, result);
  }

  private finishRestore(attempt: TransitionAttempt, result: Settlement): boolean {
    if (this.active !== attempt) return false;
    if (result.kind === 'ok') {
      this.release(attempt);
      return true;
    }
    this.report(result.error, 'resume');
    this.state.next('recovery-required');
    return false;
  }

  private release(attempt: TransitionAttempt): void {
    if (this.active !== attempt) return;
    this.active = null;
    this.state.next('idle');
  }

  private settle(operation: () => Promise<void>): Promise<Settlement> {
    // Attach both terminal handlers even if the caller's deadline expires.
    try {
      return Promise.resolve(operation()).then(
        (): Settlement => ({ kind: 'ok' }),
        (error: unknown): Settlement => ({ kind: 'error', error })
      );
    } catch (error: unknown) {
      return Promise.resolve({ kind: 'error', error });
    }
  }

  private withDeadline(settlement: Promise<Settlement>, milliseconds: number): Promise<DeadlineResult> {
    return firstValueFrom(from(settlement).pipe(
      timeout({ first: milliseconds, with: () => of<DeadlineResult>({ kind: 'timeout' }) })
    ));
  }

  private failure(result: Exclude<DeadlineResult, { kind: 'ok' }>, operation: string): unknown {
    return result.kind === 'error' ? result.error : new Error('Document transport deadline: ' + operation);
  }

  private report(error: unknown, phase: 'prepare' | 'resume'): void {
    try { this.port.report(error, phase); } catch { /* A reporting failure cannot reopen transport. */ }
  }
}
