// Angular file replacement for the three synthetic discovery harnesses only.
import { DOCUMENT } from '@angular/common';
import { ErrorHandler, InjectionToken, inject } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { Observable, filter, fromEvent, map, merge, of, shareReplay, tap } from 'rxjs';
import type { DiscoveryExposureScope } from '../public-profiles-list/discovery-card-exposure.directive';

import { eligibleVisitPromotions$, visitConfirmation, visitCooldown, type VisitEligibility } from '../application/discovery-visit-eligibility';

interface VisualContext {
  viewer: string | null;
  session: number;
  generation: number;
  blocked: boolean;
  authorized: boolean;
}

const owner = { uid: 'fixture' };
const target = 'visual-ana';

function snapshot(value: VisualContext | null): VisitEligibility | null {
  if (!value?.viewer) return null;
  return {
    session: value.viewer === owner.uid && value.session === 1 ? owner : { uid: value.viewer },
    storeUid: value.viewer, canRun: true, recommended: true, visible: true,
    grant: { session: owner, allowed: value.authorized },
    history: {
      session: owner, generation: value.generation, ready: true,
      visits: new Set(value.generation === 1 ? [target] : []),
    },
    blocks: {
      session: owner, phase: 'ready',
      uids: new Set(value.blocked === false ? [] : [target]),
    },
  };
}

export const DISCOVERY_EXPOSURE_SCOPE = new InjectionToken<Observable<DiscoveryExposureScope | null>>(
  'Synthetic discovery exposure',
  {
    providedIn: 'root',
    factory: () => {
      const doc = inject(DOCUMENT);
      const claim = visitCooldown(() => performance.now());
      const navigation$ = inject(Router).events.pipe(
        filter(event => event instanceof NavigationStart),
        map(() => null)
      );
      const context$ = fromEvent<CustomEvent<VisualContext | null>>(doc, 'discovery-test-scope')
        .pipe(map(event => event.detail));
      const errors = inject(ErrorHandler);
      let current: VisitEligibility | null = null;
      return eligibleVisitPromotions$(
        merge(context$, navigation$).pipe(map(snapshot), tap(state => { current = state; })),
        request => of({ request, authorized: new Set([target]), advanced: new Set([target]) }),
        error => errors.handleError(error)
      ).pipe(
        map(promoted => promoted ? {
          promoted,
          observe$: (uid: string, host: HTMLElement) => new Observable<void>(subscriber => {
            const confirm = visitConfirmation(uid, promoted, () => current, () =>
              !subscriber.closed && host.isConnected && doc.visibilityState === 'visible', claim
            );
            host.dispatchEvent(new CustomEvent('discovery-test-mount', { bubbles: true, detail: confirm }));
            return () => doc.dispatchEvent(new CustomEvent('discovery-test-stop'));
          }),
        } : null),
        shareReplay({ bufferSize: 1, refCount: true })
      );
    },
  }
);
