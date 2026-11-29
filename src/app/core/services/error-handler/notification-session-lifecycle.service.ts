import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { combineLatest, distinctUntilChanged, filter, map, skip } from 'rxjs';

import { AuthSessionService } from '../autentication/auth/auth-session.service';
import { AuthAppBlockService } from '../autentication/auth/auth-app-block.service';
import { ErrorNotificationService } from './error-notification.service';

/**
 * Vincula o feedback global à identidade operacional já observada pelo app.
 * Não cria listener Firebase nem uma segunda fonte de autenticação.
 */
@Injectable({ providedIn: 'root' })
export class NotificationSessionLifecycleService {
  private readonly session = inject(AuthSessionService);
  private readonly appBlock = inject(AuthAppBlockService);
  private readonly notifications = inject(ErrorNotificationService);
  private readonly destroyRef = inject(DestroyRef);
  private started = false;

  start(): void {
    if (this.started) return;
    this.started = true;

    combineLatest([
      this.session.ready$,
      this.session.authUser$,
      this.session.isTerminating$,
      this.appBlock.reason$,
      this.appBlock.invalidation$,
    ]).pipe(
      filter(([ready]) => ready),
      map(([, user, terminating, reason, invalidation]) =>
        terminating || this.session.isTerminatingSnapshot ||
        (reason === 'auth-invalid' && user !== null && invalidation?.uid === user.uid)
          ? null : user
      ),
      // O objeto User é a identidade operacional canônica. Não comparar
      // apenas UID: a mesma conta pode adquirir uma nova sessão.
      distinctUntilChanged(),
      // A primeira observação pronta é baseline, não troca de sessão.
      skip(1),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.notifications.invalidateSessionPresentations());
  }
}
