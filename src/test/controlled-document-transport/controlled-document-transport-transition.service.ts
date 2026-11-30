import { DestroyRef, Injectable, InjectionToken, inject } from '@angular/core';
import { Firestore } from '@angular/fire/firestore';
import { disableNetwork, enableNetwork, waitForPendingWrites } from 'firebase/firestore';
import { combineLatest, defer, distinctUntilChanged, finalize, map, Observable, of, Subscription, tap } from 'rxjs';

import { ApplicationErrorService } from '../../app/core/services/error-handler/application-error.service';
import {
  NotificationSessionLifecycleService,
  type ErrorSessionOrigin,
} from '../../app/core/services/error-handler/notification-session-lifecycle.service';
import {
  ControlledDocumentTransportTransition,
  type ControlledDocumentTransportPort,
  type ControlledDocumentTransportResult,
} from './controlled-document-transport-transition';

type FirestoreTransport = Pick<ControlledDocumentTransportPort, 'drain' | 'suspend' | 'resume'>;

/** Uses only supported modular Firestore APIs and the canonical instance. */
export const CONTROLLED_DOCUMENT_FIRESTORE_TRANSPORT = new InjectionToken<FirestoreTransport>(
  'CONTROLLED_DOCUMENT_FIRESTORE_TRANSPORT',
  {
    providedIn: 'root',
    factory: () => {
      const firestore = inject(Firestore);
      return {
        drain: () => waitForPendingWrites(firestore),
        suspend: () => disableNetwork(firestore),
        resume: () => enableNetwork(firestore),
      };
    },
  }
);

interface ActivePreparation {
  readonly origin: ErrorSessionOrigin;
  readonly subscription: Subscription;
}

/**
 * Adapter for future explicit, authenticated document transitions.
 * Not started by the application: all affected admissions must be wired
 * and certified before a caller can use this to replace a real document.
 * Never changes auth identity, logs out, or intercepts native navigation.
 */
@Injectable({ providedIn: 'root' })
export class ControlledDocumentTransportTransitionService {
  private readonly lifecycle = inject(NotificationSessionLifecycleService);
  private readonly applicationError = inject(ApplicationErrorService);
  private readonly transport = inject(CONTROLLED_DOCUMENT_FIRESTORE_TRANSPORT);
  private readonly destroyRef = inject(DestroyRef);
  private active: ActivePreparation | null = null;
  private destroyed = false;

  private readonly transition = new ControlledDocumentTransportTransition({
    drain: () => this.transport.drain(),
    suspend: () => this.transport.suspend(),
    resume: () => this.transport.resume(),
    report: (error, phase) => this.report(error, phase, this.active?.origin ?? null),
  });

  readonly state$ = this.transition.state$;
  /** Transport availability is not permission to access any particular resource. */
  readonly canAdmit$ = combineLatest([
    this.transition.canAdmit$,
    this.lifecycle.observeOperationalUser$(),
  ]).pipe(map(([available, user]) => available && user !== null), distinctUntilChanged());

  constructor() {
    const stateSubscription = this.state$.subscribe(state => {
      if (state === 'idle' && this.active) this.release(this.active);
    });
    this.destroyRef.onDestroy(() => {
      this.destroyed = true;
      const active = this.active;
      this.transition.cancel();
      // Keep the origin attached to unresolved compensation for diagnostics.
      active?.subscription.unsubscribe();
      stateSubscription.unsubscribe();
    });
  }

  prepare$(): Observable<ControlledDocumentTransportResult> {
    return defer(() => {
      if (this.destroyed) return of<ControlledDocumentTransportResult>('cancelled');
      if (this.active) return of<ControlledDocumentTransportResult>('busy');
      const origin = this.lifecycle.captureSessionOrigin();
      if (!origin || !this.lifecycle.isCurrentOrigin(origin)) {
        return of<ControlledDocumentTransportResult>('cancelled');
      }
      const active: ActivePreparation = { origin, subscription: new Subscription() };
      this.active = active;
      let delivered = false;
      let revoked = false;
      active.subscription.add(this.lifecycle.observeOriginRevocation$(origin).subscribe({
        next: () => {
          revoked = true;
          if (this.active === active) this.transition.cancel();
        },
        error: (error: unknown) => {
          revoked = true;
          this.report(error, 'prepare', origin);
          if (this.active === active) this.transition.cancel();
        },
      }));
      if (revoked || !this.lifecycle.isCurrentOrigin(origin)) {
        this.release(active);
        return of<ControlledDocumentTransportResult>('cancelled');
      }
      return this.transition.prepare$(() =>
        !this.destroyed && !revoked && this.active === active && this.lifecycle.isCurrentOrigin(origin)
      ).pipe(
        tap(result => {
          delivered = true;
          // Initial validation may fail before the coordinator ever leaves idle.
          // The usual release occurs synchronously on its idle state emission.
          if (result === 'busy' || this.transition.stateSnapshot === 'idle') this.release(active);
        }),
        finalize(() => {
          if (!delivered && this.active === active) this.transition.cancel();
        })
      );
    });
  }

  cancel(): void {
    this.transition.cancel();
  }

  /** Compensation restores document transport even if the original session was revoked. */
  resume$(): Observable<boolean> {
    return this.transition.resume$();
  }

  private release(active: ActivePreparation): void {
    if (this.active !== active) return;
    this.active = null;
    active.subscription.unsubscribe();
  }

  private report(error: unknown, phase: 'prepare' | 'resume', origin: ErrorSessionOrigin | null): void {
    this.applicationError.report(error, {
      feature: 'document-transport',
      operation: phase,
      fallbackMessage: 'Não foi possível preparar ou restaurar a conexão. Tente novamente.',
      presentation: { surface: 'inline', severity: 'error' },
      sessionOrigin: origin,
    });
  }
}
