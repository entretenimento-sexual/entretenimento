import { recoverDirectChatListener$ } from './direct-chat-listener-recovery';
// Projeção privada derivada. Nunca substitui Rules ou Cloud Functions.
import { EnvironmentInjector, Injectable, inject, runInInjectionContext } from '@angular/core';
import { doc, Firestore } from '@angular/fire/firestore';
import { onSnapshot } from 'firebase/firestore';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { combineLatest, defer, from, Observable, of } from 'rxjs';
import { catchError, distinctUntilChanged, map, shareReplay, startWith, switchMap, take, takeWhile } from 'rxjs/operators';
import { DirectChatOperationalPairScope } from './direct-chat-operational-pair-scope';
import { NotificationSessionLifecycleService } from '@core/services/error-handler/notification-session-lifecycle.service';

import { AccessControlService } from '@core/services/autentication/auth/access-control.service';

interface DirectChatAccessProjection {
  available?: unknown;
  version?: unknown;
}

@Injectable({ providedIn: 'root' })
export class DirectChatAvailabilityService {
  private readonly accessControl = inject(AccessControlService);
  private readonly lifecycle = inject(NotificationSessionLifecycleService);
  private activeScope: DirectChatOperationalPairScope | null = null;
  private readonly operationalScope$ = this.lifecycle.observeOperationalUser$().pipe(
    map(user => {
      if (user) return this.scopeForOwner(user.uid);
      this.activeScope = null;
      return null;
    }),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  private scopeForOwner(owner: string): DirectChatOperationalPairScope | null {
    if (this.activeScope?.owner === owner && this.activeScope.isCurrent()) return this.activeScope;
    const origin = this.lifecycle.captureSessionOrigin();
    if (!origin || this.lifecycle.getOperationalUidSnapshot() !== owner ||
      !this.lifecycle.isCurrentOrigin(origin)) return null;
    this.activeScope = new DirectChatOperationalPairScope(
      owner, () => this.lifecycle.isCurrentOrigin(origin), this.lifecycle.observeOriginRevocation$(origin)
    );
    return this.activeScope;
  }

  private reconcile$(owner: string, peer: string, scope: DirectChatOperationalPairScope): Observable<boolean> {
    return defer(() => {
      if (!scope.isCurrent()) return of(false);
      const reconcile = runInInjectionContext(this.injector, () =>
        httpsCallable<{ peerUid: string }, { reconciled: boolean }>(
          this.functions, 'reconcileDirectChatAccess'
        )
      );
      return from(scope.coordinator.run(owner, peer, () =>
        scope.isCurrent() ? reconcile({ peerUid: peer }) : Promise.resolve())).pipe(
        switchMap(() => of(false))
      );
    });
  }

  constructor(
    private readonly firestore: Firestore,
    private readonly injector: EnvironmentInjector,
    private readonly functions: Functions
  ) {}

  /** A one-shot interaction binds the operational generation, never only the UID. */
  observeSessionOwner$(expectedOwnerUid: string): Observable<boolean> {
    return this.operationalScope$.pipe(
      take(1),
      switchMap(scope => scope && scope.owner === expectedOwnerUid ? combineLatest([
        this.operationalScope$, this.accessControl.authUid$,
      ]).pipe(
        map(([current, uid]) => current === scope && uid === scope.owner && scope.isCurrent()),
        takeWhile(matches => matches, true)
      ) : of(false)),
      distinctUntilChanged(),
      catchError(() => of(false))
    );
  }

  /** Persistent surfaces may revalidate; a dialog binds to its opening generation. */
  observeForCurrentUser$(peerUid: string, expectedOwnerUid?: string, sessionBound = false): Observable<boolean> {
    const access$ = combineLatest([
      this.operationalScope$, this.accessControl.authUid$, this.accessControl.canRunChatRealtime$,
    ]).pipe(distinctUntilChanged(([a, ownerA, allowedA], [b, ownerB, allowedB]) =>
      a === b && ownerA === ownerB && allowedA === allowedB));
    const observe = (scope: DirectChatOperationalPairScope | null, owner: string | null, allowed: boolean) =>
      scope && owner === scope.owner && allowed && scope.isCurrent() &&
      (expectedOwnerUid === undefined || expectedOwnerUid === owner)
        ? this.observe$(owner, peerUid).pipe(startWith(false)) : of(false);
    if (expectedOwnerUid === undefined || sessionBound) {
      return this.operationalScope$.pipe(
        take(1),
        switchMap(scope => scope && (expectedOwnerUid === undefined || scope.owner === expectedOwnerUid)
          ? access$.pipe(
              takeWhile(([current, owner]) => current === scope && owner === scope.owner && scope.isCurrent(), true),
              switchMap(([current, owner, allowed]) => current === scope && owner === scope.owner && scope.isCurrent()
                ? observe(scope, owner, allowed) : of(false))
            ) : of(false)),
        startWith(false),
        distinctUntilChanged(),
        catchError(() => of(false))
      );
    }
    return access$.pipe(
      switchMap(([scope, owner, allowed]) => observe(scope, owner, allowed)),
      distinctUntilChanged(),
      catchError(() => of(false))
    );
  }

  observe$(ownerUid: string, peerUid: string): Observable<boolean> {
    const owner = String(ownerUid ?? '').trim();
    const peer = String(peerUid ?? '').trim();
    if (!owner || !peer || owner === peer || owner.includes('/') || peer.includes('/')) {
      return of(false);
    }

    return defer(() => {
      const scope = this.scopeForOwner(owner);
      return scope ? scope.watch$(peer, () => this.readProjection$(owner, peer, scope)) : of(false);
    });
  }

  private readProjection$(owner: string, peer: string, scope: DirectChatOperationalPairScope): Observable<boolean> {
    return recoverDirectChatListener$<{ confirmed: boolean; projection?: DirectChatAccessProjection }>(() => defer(() => runInInjectionContext(this.injector, () => {
      const reference = doc(this.firestore, 'direct_chat_access', owner, 'peers', peer);
      return new Observable<{ confirmed: boolean; projection?: DirectChatAccessProjection }>(sink =>
        onSnapshot(reference, { includeMetadataChanges: true }, snapshot => sink.next({
          confirmed: !snapshot.metadata.fromCache && !snapshot.metadata.hasPendingWrites,
          projection: snapshot.data() as DirectChatAccessProjection | undefined,
        }), error => sink.error(error))
      );
    })), () => ({ confirmed: false }), undefined, undefined, {
      isConfirmed: snapshot => snapshot.confirmed,
    }).pipe(
      switchMap(({ confirmed, projection }) => {
        // Cache misses must not trigger reconciliation or grant permission.
        if (!confirmed) return of(false);
        if (projection?.version === 1 && typeof projection.available === 'boolean') {
          return of(projection.available);
        }
        // Apenas a ausência ou formato legado solicita reconciliação.
        // A chamada não libera acesso; aguardamos o novo snapshot validado.
        return this.reconcile$(owner, peer, scope).pipe(catchError(() => of(false)));
      }),
      catchError(() => of(false))
    );
  }
}
