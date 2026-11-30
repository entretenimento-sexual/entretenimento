// src/app/store/effects/effects.user/auth-session-sync.effects.ts
// Não esqueça os comentários
// Ferramentas de debug podem ser úteis aqui, pois lidam com a sincronização entre
// o estado real da sessão (AuthSession) e o estado do Store.
import { Injectable } from '@angular/core';
import type { User } from 'firebase/auth';
import { Actions, createEffect, ofType } from '@ngrx/effects';
import { of, combineLatest, concat, timer } from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  switchMap,
  filter,
  map,
  take,
} from 'rxjs/operators';

import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { GlobalErrorHandlerService } from 'src/app/core/services/error-handler/global-error-handler.service';
import { NotificationSessionLifecycleService } from 'src/app/core/services/error-handler/notification-session-lifecycle.service';
import { PrivacyDebugLoggerService } from 'src/app/core/services/privacy/privacy-debug-logger.service';
import { CacheService } from 'src/app/core/services/general/cache/cache.service';
import { authSessionChanged } from 'src/app/store/actions/actions.user/auth.actions';
import {
  observeUserChanges,
  stopObserveUserChanges,
} from 'src/app/store/actions/actions.user/user.actions';

@Injectable()
export class AuthSessionSyncEffects {
  private previousOperationalUser: User | null | undefined;

  constructor(
    private readonly authSession: AuthSessionService,
    private readonly globalErrorHandler: GlobalErrorHandlerService,
    private readonly privacyDebug: PrivacyDebugLoggerService,
    private readonly cache: CacheService,
    private readonly lifecycle: NotificationSessionLifecycleService,
    private readonly actions$: Actions
  ) {}

  /**
   * O reset NgRx ocorre no meta-reducer da action canônica. CacheService
   * mantém entradas efêmeras/persistidas fora do NgRx: precisamos invalidá-las
   * na MESMA transição de UID, inclusive A→B sem logout explícito.
   *
   * A purga de memória é síncrona e a do IndexedDB é best-effort assíncrona;
   * não atrasamos a publicação de authSessionChanged nem abrimos um watcher
   * de sessão independente.
   */
  private purgeAuxiliarySessionCache(user: User | null): void {
    if (this.previousOperationalUser === user) return;
    this.previousOperationalUser = user;

    this.cache.clearSensitiveSessionCache$().pipe(take(1)).subscribe({
      error: (error: unknown) => {
        this.globalErrorHandler.handleError(
          Object.assign(new Error('Falha ao limpar cache de sessão.'), {
            original: error,
            silent: true,
            skipUserNotification: true,
          })
        );
      },
    });
  }

  /**
   * Debug seguro da sincronização entre AuthSession e NgRx Store.
   *
   * Canal:
   * localStorage.setItem('DEBUG_AUTH', '1');
   *
   * Este effect lida com UID e estado de verificação de e-mail.
   * Por isso, não deve usar console.log direto.
   */
  private dbg(message: string, extra?: unknown): void {
    this.privacyDebug.log('auth', `SYNC_EFFECT: ${message}`, extra);
  }

  /**
   * Mantém o store sincronizado com a sessão real do Firebase/AuthSession.
   *
   * Regra importante:
   * - Só decidimos depois de ready$ === true
   * - Isso evita emitir "uid:null" cedo demais no bootstrap
   */
  syncAuthSession$ = createEffect(() =>
    combineLatest([
      this.authSession.ready$,
      this.authSession.authUser$,
      this.lifecycle.observeOperationalUser$(),
    ]).pipe(
      // A autoridade operacional pode revogar o User técnico sem signOut.
      // Não admitir o novo User enquanto os dois observáveis não convergirem.
      filter(([ready, technical, operational]) => ready === true &&
        (operational === null || technical === operational)),
      map(([, , user]) => ({
        user,
        uid: user?.uid ?? null,
        emailVerified: user?.emailVerified === true,
      })),

      distinctUntilChanged(
        (a, b) => a.user === b.user && a.uid === b.uid && a.emailVerified === b.emailVerified
      ),

      map(({ user, uid, emailVerified }) => {
        const previous = this.previousOperationalUser;
        const replaced = !!user && !!previous && previous !== user && previous.uid === uid;
        this.purgeAuxiliarySessionCache(user);
        const action = authSessionChanged({ uid, emailVerified, ...(replaced ? { sessionReplaced: true as const } : {}) });
        this.dbg('authSessionChanged()', { uid, emailVerified, sessionReplaced: replaced });
        return action;
      }),

      catchError((err, source) => {
        const error =
          err instanceof Error
            ? err
            : new Error('Falha ao sincronizar sessão (AuthSession).');

        (error as any).silent = true;
        (error as any).original = err;
        (error as any).context = 'AuthSessionSyncEffects.syncAuthSession$';

        try { this.globalErrorHandler.handleError(error); } catch { /* Telemetria não pode derrubar a observação. */ }

        // O fallback uid:null também precisa purgar o cache auxiliar,
        // não apenas os slices NgRx. A leitura anterior pode ter pertencido
        // a outra identidade quando o stream falhou.
        this.purgeAuxiliarySessionCache(null);

        // Recadastra os observadores após falha; sem isso o effect morre.
        return concat(
          of(authSessionChanged({ uid: null, emailVerified: false })),
          timer(1_000).pipe(switchMap(() => source))
        );
      })
    )
  );

  /**
   * Garante que o listener do documento do usuário (users/{uid}) acompanhe
   * fielmente a sessão real:
   *
   * - ready=true + uid => observeUserChanges({ uid })
   * - ready=true + uid=null => stopObserveUserChanges()
   *
   * Isso mantém o CurrentUserStore e o NgRx alimentados sem depender
   * de um fluxo manual de login/logout dentro do store.
   */
  ensureCurrentUserListener$ = createEffect(() =>
    this.actions$.pipe(
      ofType(authSessionChanged),
      // O meta-reducer já processou a action. Não reidratar antes do reset.
      distinctUntilChanged((previous, current) =>
        previous.uid === current.uid && current.sessionReplaced !== true
      ),
      map(({ uid }) => {
        this.dbg('ensureCurrentUserListener$', { uid });
        return uid ? observeUserChanges({ uid }) : stopObserveUserChanges();
      }),
      catchError((err, source) => {
        const error =
          err instanceof Error
            ? err
            : new Error('ensureCurrentUserListener$ falhou');

        (error as any).silent = true;
        (error as any).original = err;
        (error as any).context =
          'AuthSessionSyncEffects.ensureCurrentUserListener$';

        try { this.globalErrorHandler.handleError(error); } catch { /* Telemetria best-effort. */ }

        return concat(
          of(stopObserveUserChanges()),
          timer(1_000).pipe(switchMap(() => source))
        );
      })
    )
  );
}
