import { isPlatformBrowser } from '@angular/common';
import { Directive, ElementRef, ErrorHandler, PLATFORM_ID, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { EMPTY, Observable, catchError, combineLatest, defer, switchMap } from 'rxjs';
import { UserCardComponent } from 'src/app/shared/user-card/user-card.component';

import { DISCOVERY_EXPOSURE_SCOPE } from './discovery-exposure-scope';
export { DISCOVERY_EXPOSURE_SCOPE };

/**
 * The list owner supplies a new immutable scope for each authorized order.
 * Emit null on invalidation. The adapter owns geometry, dwell and the final
 * session check. Unsubscription must disconnect all pending observations.
 */
export interface DiscoveryExposureScope {
  readonly promoted: ReadonlySet<string>;
  readonly observe$: (uid: string, host: HTMLElement) => Observable<void>;
}

@Directive({
  selector: 'app-user-card[appDiscoveryExposure]',
  standalone: true,
})
export class DiscoveryCardExposureDirective {
  constructor() {
    const scope$ = inject(DISCOVERY_EXPOSURE_SCOPE, { optional: true });
    if (!scope$ || !isPlatformBrowser(inject(PLATFORM_ID))) return;

    const errors = inject(ErrorHandler);
    const card = inject(UserCardComponent, { self: true });
    const host = inject(ElementRef<HTMLElement>).nativeElement;
    const uid$ = toObservable(computed(() => card.user()?.uid));
    combineLatest([scope$, uid$]).pipe(
      switchMap(([scope, uid]) => scope && uid && scope.promoted.has(uid)
        ? defer(() => scope.observe$(uid, host)).pipe(
            catchError((error: unknown) => {
              errors.handleError(error);
              return EMPTY;
            })
          )
        : EMPTY),
      takeUntilDestroyed()
    ).subscribe();
  }
}
