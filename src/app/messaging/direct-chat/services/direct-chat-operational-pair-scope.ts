import { Observable, defer, of } from 'rxjs';
import { distinctUntilChanged, endWith, finalize, map, shareReplay, takeUntil } from 'rxjs/operators';
import { DirectChatReconciliationCoordinator } from './direct-chat-reconciliation-coordinator';

/** A registry is owned by one operational generation, never by a reusable UID. */
export class DirectChatOperationalPairScope {
  readonly coordinator = new DirectChatReconciliationCoordinator();
  private readonly pairs = new Map<string, Observable<boolean>>();

  constructor(
    readonly owner: string,
    readonly isCurrent: () => boolean,
    private readonly revoked$: Observable<unknown>
  ) {}

  watch$(peer: string, observe: () => Observable<boolean>): Observable<boolean> {
    return defer(() => {
      if (!this.isCurrent()) return of(false);
      const existing = this.pairs.get(peer);
      if (existing) return existing;
      const shared$ = defer(() => this.isCurrent() ? observe() : of(false)).pipe(
        takeUntil(this.revoked$),
        endWith(false),
        map(available => this.isCurrent() && available),
        distinctUntilChanged(),
        finalize(() => {
          if (this.pairs.get(peer) === shared$) this.pairs.delete(peer);
        }),
        shareReplay({ bufferSize: 1, refCount: true })
      );
      this.pairs.set(peer, shared$);
      return shared$;
    });
  }
}
