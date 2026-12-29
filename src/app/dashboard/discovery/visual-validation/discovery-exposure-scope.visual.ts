// Angular file replacement for the three synthetic discovery harnesses only.
import { DOCUMENT } from '@angular/common';
import { InjectionToken, inject } from '@angular/core';
import { Observable, fromEvent, map, share } from 'rxjs';
import type { DiscoveryExposureScope } from '../public-profiles-list/discovery-card-exposure.directive';

export const DISCOVERY_EXPOSURE_SCOPE = new InjectionToken<Observable<DiscoveryExposureScope | null>>(
  'Synthetic discovery exposure',
  {
    providedIn: 'root',
    factory: () => {
      const doc = inject(DOCUMENT);
      return fromEvent(doc, 'discovery-test-scope').pipe(
        map(event => (event as CustomEvent<boolean>).detail === true ? {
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
