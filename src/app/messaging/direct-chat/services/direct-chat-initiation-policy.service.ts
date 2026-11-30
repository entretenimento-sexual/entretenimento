import { EnvironmentInjector, Injectable, inject, runInInjectionContext } from '@angular/core';
import { Firestore, doc } from '@angular/fire/firestore';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { onSnapshot } from 'firebase/firestore';
import { Observable, defer, from, of } from 'rxjs';
import { catchError, distinctUntilChanged, map, shareReplay, startWith, switchMap, takeUntil } from 'rxjs/operators';
import { NotificationSessionLifecycleService } from '@core/services/error-handler/notification-session-lifecycle.service';
import { ApplicationErrorService } from '@core/services/error-handler/application-error.service';
import {
  AdminDirectChatInitiationSettings, DirectChatInitiationChange, DirectChatInitiationPolicyProjection,
  parseAdminDirectChatInitiationSettings, parseDirectChatInitiationProjection,
} from '../models/direct-chat-initiation-policy.model';
import { recoverDirectChatListener$ } from './direct-chat-listener-recovery';

@Injectable({ providedIn: 'root' })
export class DirectChatInitiationPolicyService {
  private readonly firestore = inject(Firestore);
  private readonly functions = inject(Functions);
  private readonly injector = inject(EnvironmentInjector);
  private readonly lifecycle = inject(NotificationSessionLifecycleService);
  private readonly applicationError = inject(ApplicationErrorService);

  /** Advisory configured mode only. It is not consent or the effective backend decision. */
  readonly configuredPolicy$: Observable<DirectChatInitiationPolicyProjection | null> =
    this.lifecycle.observeOperationalUser$().pipe(
      switchMap(user => {
        const origin = this.lifecycle.captureSessionOrigin();
        if (!user || !origin || !this.lifecycle.isCurrentOrigin(origin)) return of(null);
        return recoverDirectChatListener$<DirectChatInitiationPolicyProjection | null>(
          () => new Observable(sink => runInInjectionContext(this.injector, () => {
            const ref = doc(this.firestore, 'platform_chat_policy_projection', 'direct_chat_initiation');
            return onSnapshot(ref, { includeMetadataChanges: true }, snapshot => {
              sink.next(parseDirectChatInitiationProjection(snapshot.data(),
                this.lifecycle.isCurrentOrigin(origin) && !snapshot.metadata.fromCache
                && !snapshot.metadata.hasPendingWrites));
            }, error => sink.error(error));
          })),
          error => {
            this.applicationError.report(error, {
              feature: 'direct-chat', operation: 'observeInitiationPolicy',
              fallbackMessage: 'Não foi possível consultar a política de conversas.',
              presentation: { surface: 'none', severity: 'warning' }, sessionOrigin: origin,
            });
            return null;
          }, undefined, undefined, { isConfirmed: value => value !== null }
        ).pipe(
          catchError(error => {
            this.applicationError.report(error, {
              feature: 'direct-chat', operation: 'observeInitiationPolicy',
              fallbackMessage: 'Não foi possível consultar a política de conversas.',
              presentation: { surface: 'none', severity: 'warning' }, sessionOrigin: origin,
            });
            return of(null);
          }),
          takeUntil(this.lifecycle.observeOriginRevocation$(origin)),
          startWith(null)
        );
      }),
      startWith(null),
      distinctUntilChanged((a, b) => a?.revision === b?.revision && a?.mode === b?.mode),
      shareReplay({ bufferSize: 1, refCount: true })
    );

  getAdminSettings$(): Observable<AdminDirectChatInitiationSettings> {
    return this.adminCall$('getAdminDirectChatInitiationSettings', {});
  }

  updateAdminSettings$(change: DirectChatInitiationChange): Observable<AdminDirectChatInitiationSettings> {
    return this.adminCall$('updateAdminDirectChatInitiationSettings', change);
  }

  private adminCall$(name: string, input: object): Observable<AdminDirectChatInitiationSettings> {
    return defer(() => {
      const origin = this.lifecycle.captureSessionOrigin();
      if (!origin || !this.lifecycle.isCurrentOrigin(origin)) {
        throw Object.assign(new Error('Sessão operacional indisponível.'), { code: 'functions/unauthenticated' });
      }
      return from(runInInjectionContext(this.injector, () =>
        httpsCallable<object, unknown>(this.functions, name)(input)
      )).pipe(
        takeUntil(this.lifecycle.observeOriginRevocation$(origin)),
        map(result => parseAdminDirectChatInitiationSettings(result.data))
      );
    });
  }
}
