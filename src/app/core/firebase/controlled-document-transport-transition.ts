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

/**
 * Preparation only for explicitly controlled document replacement.
 * Consumers must close their own admissions using canAdmit$ and the existing
 * operational generation. This is not an authentication authority or a
 * global SDK interception. Native navigation is deliberately not intercepted.
 */
export class ControlledDocumentTransportTransition {
  private readonly state = new BehaviorSubject<ControlledDocumentTransportState>('idle');
  readonly state$ = this.state.asObservable();
  readonly canAdmit$ = this.state$.pipe(map(state => state === 'idle'), distinctUntilChanged());

  private cancelled = false;

  constructor(private readonly port: ControlledDocumentTransportPort, private readonly drainTimeoutMs = 3000) {}

  prepare$(isCurrent: () => boolean): Observable<ControlledDocumentTransportResult> {
    return defer(() => {
      if (this.state.value !== 'idle') return of<ControlledDocumentTransportResult>('busy');
      if (!isCurrent()) return of<ControlledDocumentTransportResult>('cancelled');
      this.cancelled = false;
      this.state.next('draining');
      return from(this.prepare(isCurrent));
    });
  }

  /** Cancellation cannot abort an SDK promise that has already started. */
  cancel(): void {
    this.cancelled = true;
  }

  /** The caller must restore if navigation is abandoned after preparation. */
  resume$(): Observable<boolean> {
    return defer(() => {
      if (this.state.value !== 'prepared' && this.state.value !== 'recovery-required') return of(false);
      return from(this.restore());
    });
  }

  private async prepare(isCurrent: () => boolean): Promise<ControlledDocumentTransportResult> {
    let suspensionAttempted = false;
    try {
      await firstValueFrom(from(this.port.drain()).pipe(timeout({ first: this.drainTimeoutMs })));
      if (this.cancelled || !isCurrent()) {
        this.state.next('idle');
        return 'cancelled';
      }
      this.state.next('suspending');
      // Subscribers can synchronously invalidate the generation during emission.
      if (this.cancelled || !isCurrent()) {
        this.state.next('idle');
        return 'cancelled';
      }
      suspensionAttempted = true;
      await this.port.suspend();
      if (this.cancelled || !isCurrent()) return (await this.restore()) ? 'cancelled' : 'failed';
      this.state.next('prepared');
      return 'prepared';
    } catch (error: unknown) {
      this.report(error, 'prepare');
      if (suspensionAttempted) await this.restore();
      else this.state.next('idle');
      return 'failed';
    }
  }

  private async restore(): Promise<boolean> {
    this.state.next('restoring');
    try {
      await this.port.resume();
      this.state.next('idle');
      return true;
    } catch (error: unknown) {
      this.state.next('recovery-required');
      this.report(error, 'resume');
      return false;
    }
  }

  private report(error: unknown, phase: 'prepare' | 'resume'): void {
    try { this.port.report(error, phase); } catch { /* A reporting failure cannot reopen transport. */ }
  }
}
