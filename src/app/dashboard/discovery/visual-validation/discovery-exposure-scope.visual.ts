// Angular file replacement for the three synthetic discovery harnesses only.
import { DOCUMENT } from '@angular/common';
import { InjectionToken, inject } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { Observable, filter, fromEvent, map, merge, share } from 'rxjs';
import type { DiscoveryExposureScope } from '../public-profiles-list/discovery-card-exposure.directive';

interface VisualContext {
  viewer: string | null;
  session: number;
  generation: number;
  blocked: boolean;
  authorized: boolean;
}

// The synthetic promotion belongs exclusively to the original fixture session.
function eligible(value: VisualContext | null): boolean {
  return value?.viewer === 'fixture' && value.session === 1 && value.generation === 1 &&
    value.blocked === false && value.authorized === true;
}

export const DISCOVERY_EXPOSURE_SCOPE = new InjectionToken<Observable<DiscoveryExposureScope | null>>(
  'Synthetic discovery exposure',
  {
    providedIn: 'root',
    factory: () => {
      const doc = inject(DOCUMENT);
      const navigation$ = inject(Router).events.pipe(
        filter(event => event instanceof NavigationStart),
        map(() => null)
      );
      const context$ = fromEvent<CustomEvent<VisualContext | null>>(doc, 'discovery-test-scope')
        .pipe(map(event => event.detail));
      return merge(context$, navigation$).pipe(
        map(value => eligible(value) ? {
          promoted: new Set(['visual-ana']),
          observe$: (_uid: string, host: HTMLElement) => new Observable<void>(() => {
            host.dispatchEvent(new CustomEvent('discovery-test-mount', { bubbles: true }));
            return () => doc.dispatchEvent(new CustomEvent('discovery-test-stop'));
          }),
        } : null),
        share()
      );
    },
  }
);
