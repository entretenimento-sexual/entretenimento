import { DestroyRef, Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

// Counts mounted lists only. No session, profile or authorization is retained.
@Injectable({ providedIn: 'root' })
export class OnlineUsersDemandService {
  private consumers = 0;
  private readonly active = new BehaviorSubject(false);
  readonly active$ = this.active.asObservable();

  attach(lifetime: DestroyRef): void {
    lifetime.onDestroy(() => {
      if (--this.consumers === 0) this.active.next(false);
    });
    if (++this.consumers === 1) this.active.next(true);
  }
}
