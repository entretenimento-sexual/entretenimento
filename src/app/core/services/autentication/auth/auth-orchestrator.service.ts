// src/app/core/services/autentication/auth/auth-orchestrator.service.ts
// =============================================================================
// AUTH ORCHESTRATOR (Efeitos colaterais e ciclo de vida)
//
// Objetivo principal deste service:
// - Orquestrar o que roda quando a sessão existe (watchers, bloqueio,
//   navegação defensiva e side-effects pós-login).
// - Garantir que listeners de infraestrutura não iniciem no registro e não
//   iniciem para emailVerified=false.
// - Centralizar encerramento de sessão apenas quando inevitável.
//
// Fonte única:
// - AuthSessionService = sessão Firebase/Auth
// - CurrentUserStoreService = perfil runtime do app
// - AuthAppBlockService = bloqueio do app
// - AuthRouteContextService = contexto canônico de rota/auth-flow
// - AuthUserDocumentWatchService = observação do users/{uid}
// - AuthSessionMonitorService = monitor técnico da sessão
// - AuthPostLoginEffectsService = efeitos pós-login
// - AuthOrchestratorService = coordenação de side-effects
//
// Observação arquitetural:
// - O listener do perfil users/{uid} NÃO é responsabilidade deste service.
//   Ele permanece no fluxo oficial AuthSessionSyncEffects + UserEffects.
// - Aqui ficam apenas side-effects de ciclo de vida.
// - O contexto de rota entra como snapshot atômico via routeContext.context$.
// =============================================================================
import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { PostAuthNavigationService } from 'src/app/register-module/data-access/post-auth-navigation.service';
import { CurrentUserStoreService } from './current-user-store.service';
import { combineLatest, firstValueFrom, Subscription, timer } from 'rxjs';
import {
  distinctUntilChanged,
  filter,
  map,
  retry,
  take,
  tap,
} from 'rxjs/operators';

import type { User } from 'firebase/auth';

import { AuthSessionService } from './auth-session.service';
import { AuthRouteContextService } from './auth-route-context.service';
import {
  AuthUserDocumentWatchService,
  type AuthUserDocumentWatchEvent,
} from './auth-user-document-watch.service';
import { AuthSessionMonitorService } from './auth-session-monitor.service';
import { AuthPostLoginEffectsService } from './auth-post-login-effects.service';
import { AuthAppBlockService } from './auth-app-block.service';
import {
  isRuntimeAccountLifecycleBlocked,
  isRuntimeAccountLifecycleResolved,
  resolveRuntimeAccountLifecycleStatus,
  type RuntimeAccountLifecycleStatus,
} from './account-lifecycle.policy';
import { PrivacyDebugLoggerService } from '@core/services/privacy/privacy-debug-logger.service';

import { ApplicationErrorService } from '@core/services/error-handler/application-error.service';


import {
  inRegistrationFlow as isRegFlow,
  isPublicLegalDocument,
  type TerminateReason,
} from './auth.types';
import { UserRepositoryService } from '../../data-handling/firestore/repositories/user-repository.service';

type OrchestratorContext = {
  ready: boolean;
  routerReady: boolean;
  authUser: User | null;
  uid: string | null;
  url: string;
  navPath: string | null;
  inReg: boolean;
  unverified: boolean;
  blockedReason: TerminateReason | null;

  accountStatus: RuntimeAccountLifecycleStatus;
  lifecycleBlocked: boolean;
};

@Injectable({ providedIn: 'root' })
export class AuthOrchestratorService {
  private userDocWatchSub: Subscription | null = null;
  private postLoginSub: Subscription | null = null;

  private watchersUid: string | null = null;
  private watchersOn = false;

  private sessionUid: string | null = null;
  private sessionUser: User | null = null;
  private sessionGeneration = 0;
  private postLoginUid: string | null = null;

  private terminating = false;
  private freshUntil = 0;
  private sawUserDocOnce = false;
  private started = false;

  private missingDocProbeId: ReturnType<typeof setTimeout> | null = null;


  constructor(
    private readonly authSession: AuthSessionService,
    private readonly routeContext: AuthRouteContextService,
    private readonly userDocumentWatch: AuthUserDocumentWatchService,
    private readonly sessionMonitor: AuthSessionMonitorService,
    private readonly postLoginEffects: AuthPostLoginEffectsService,
    private readonly userRepo: UserRepositoryService,
    private readonly router: Router,
    private readonly applicationError: ApplicationErrorService,
    private readonly appBlock: AuthAppBlockService,
    private readonly currentUserStore: CurrentUserStoreService,
    private readonly privacyDebug: PrivacyDebugLoggerService,
    private readonly postAuthNavigation: PostAuthNavigationService
  ) {}

  /**
   * Debug seguro do orquestrador de autenticação.
   *
   * Canal:
   * localStorage.setItem('DEBUG_AUTH_ORCHESTRATOR', '1');
   *
   * O AuthOrchestrator revela dados sensíveis:
   * - UID da sessão;
   * - rota atual;
   * - navPath;
   * - estado de bloqueio;
   * - ciclo de vida da conta;
   * - início/parada de watchers.
   *
   * Por isso, o log passa pelo PrivacyDebugLoggerService.
   */
  private dbg(message: string, extra?: unknown): void {
    this.privacyDebug.log('auth-orchestrator', message, extra);
  }

  private navigateToAccountStatus(replaceUrl = true): void {
    const target = '/conta/status';

    if ((this.router.url || '').startsWith(target)) return;

    this.router.navigate([target], { replaceUrl }).catch(() => {});
  }

  /**
   * Liga o orquestrador uma única vez.
   */
  start(): void {
    if (this.started) return;
    this.started = true;

    combineLatest([
      this.authSession.ready$,
      this.authSession.authUser$,
      this.appBlock.reason$,
      this.routeContext.context$,
      this.currentUserStore.user$,
    ])
      .pipe(
        filter(() => typeof window !== 'undefined' && typeof document !== 'undefined'),

        map(([ready, authUser, blockedReason, routeCtx, appUser]): OrchestratorContext => {
          const uid = authUser?.uid ?? null;
          const accountStatus = resolveRuntimeAccountLifecycleStatus({
            authReady: ready,
            authUid: uid,
            userResolved: appUser !== undefined,
            user: appUser,
          });

          return {
            ready,
            routerReady: routeCtx.routerReady,
            authUser,
            uid,
            url: routeCtx.currentUrl,
            navPath: routeCtx.navPath,
            inReg: routeCtx.inRegistrationFlow,
            unverified: authUser ? authUser.emailVerified !== true : false,
            blockedReason,
            accountStatus,
            lifecycleBlocked: isRuntimeAccountLifecycleBlocked(accountStatus),
          };
        }),

        distinctUntilChanged((prev, curr) => this.isSameContext(prev, curr)),

        tap((ctx) => {
          try {
            this.handleContext(ctx);
          } catch (error: unknown) {
            this.reportSilent(error, { phase: 'start.context', uid: ctx.uid });
          }
        }),
        retry({
          delay: (error: unknown) => {
            this.reportSilent(error, { phase: 'start.pipeline' });
            return timer(1_000);
          },
        })
      )
      .subscribe();
  }

  private handleContext(ctx: OrchestratorContext): void {
    this.dbg('context', {
      ready: ctx.ready,
      routerReady: ctx.routerReady,
      uid: ctx.uid,
      navPath: ctx.navPath,
      inReg: ctx.inReg,
      unverified: ctx.unverified,
      blockedReason: ctx.blockedReason,
      accountStatus: ctx.accountStatus,
      lifecycleBlocked: ctx.lifecycleBlocked,
    });

    if (this.terminating || !ctx.ready || !ctx.routerReady) return;

    if (!ctx.authUser || !ctx.uid) {
      this.handleNoAuthUser();
      return;
    }

    if (this.sessionUid !== ctx.uid || this.sessionUser !== ctx.authUser) {
      this.handleUidChange(ctx.uid, ctx.authUser);
    }

    this.refreshGraceWindow(ctx.authUser);

    // A leitura jurídica é pública, mesmo durante o cadastro ou um bloqueio.
    if (ctx.blockedReason === 'auth-invalid' || isPublicLegalDocument(ctx.navPath)) {
      this.stopRuntimeSideEffects();
      return;
    }

    /**
     * Perfil autenticado ainda não reconciliado não é interpretado como
     * conta ativa nem como punição. Paramos infraestrutura dependente do
     * usuário e aguardamos a hidratação canônica Firestore -> Store.
     */
    if (this.appBlock.domainBlockFor(ctx.uid)) {
      this.stopRuntimeSideEffects();
      if (!ctx.inReg) this.navigateToAccountStatus(true);
      return;
    }

    if (!isRuntimeAccountLifecycleResolved(ctx.accountStatus)) {
      this.stopRuntimeSideEffects();
      return;
    }

    if (ctx.lifecycleBlocked) {
      this.stopRuntimeSideEffects();

      if (!ctx.inReg) {
        if (ctx.accountStatus === 'registration_pending' && !ctx.blockedReason) {
          this.resumeRegistration(ctx);
        } else {
          this.navigateToAccountStatus(true);
        }
      }

      return;
    }

    this.syncAppModeInfra(ctx);
  }

  /**
   * Evita trabalho redundante quando o contexto efetivo não mudou.
   *
   * Regras:
   * - se ready mudou => contexto mudou
   * - se routerReady mudou => contexto mudou
   * - se uid ou objeto User mudou => contexto mudou
   * - se blockedReason mudou => contexto mudou
   * - com uid presente, rota e estado do auth-flow também entram na comparação
   */
  private isSameContext(prev: OrchestratorContext, curr: OrchestratorContext): boolean {
    if (prev.ready !== curr.ready) return false;
    if (prev.routerReady !== curr.routerReady) return false;

    if (!curr.ready) return true;
    if (!curr.routerReady) return true;

    if (prev.uid !== curr.uid || prev.authUser !== curr.authUser) return false;
    if (prev.blockedReason !== curr.blockedReason) return false;
    if (prev.accountStatus !== curr.accountStatus) return false;
    if (prev.lifecycleBlocked !== curr.lifecycleBlocked) return false;

    if (!curr.uid) return true;

    return (
      prev.url === curr.url &&
      prev.navPath === curr.navPath &&
      prev.inReg === curr.inReg &&
      prev.unverified === curr.unverified
    );
  }

  /**
   * "app-mode" é o estado em que infraestrutura técnica pode rodar:
   * - há authUser
   * - há uid
   * - não estamos no fluxo de registro
   * - email já está verificado
   * - app não está bloqueado
   */
  private shouldRunAppMode(ctx: OrchestratorContext): boolean {
    return (
      !!ctx.uid &&
      !!ctx.authUser &&
      !ctx.inReg &&
      !ctx.unverified &&
      !ctx.blockedReason &&
      !ctx.lifecycleBlocked
    );
  }

  /**
   * Sincroniza toda a infraestrutura que só deve existir em "app-mode".
   *
   * Regras:
   * - NÃO roda no fluxo de registro;
   * - NÃO roda para emailVerified=false;
   * - para tudo quando sair de app-mode.
   */
  private syncAppModeInfra(ctx: OrchestratorContext): void {
    if (!ctx.uid || !ctx.authUser) {
      this.stopRuntimeSideEffects();
      return;
    }

    const shouldRun = this.shouldRunAppMode(ctx);

    if (shouldRun) {
      this.sessionMonitor.start();
    } else {
      this.sessionMonitor.stop();
    }

    this.syncWatchers(ctx.uid, shouldRun);
    this.syncPostLoginEffects(ctx.authUser, shouldRun);

    this.dbg('syncAppModeInfra()', {
      uid: ctx.uid,
      shouldRun,
      inReg: ctx.inReg,
      unverified: ctx.unverified,
      blockedReason: ctx.blockedReason,
      accountStatus: ctx.accountStatus,
      lifecycleBlocked: ctx.lifecycleBlocked,
    });
  }

  /**
   * Sem authUser:
   * - limpa bloqueio de app
   * - para side-effects técnicos
   * - reseta estado transitório interno
   *
   * Importante:
   * - este service NÃO limpa o CurrentUserStore.
   * - o runtime do perfil continua sob a fonte única:
   *   AuthSessionSyncEffects + UserEffects + CurrentUserStoreService
   */
  private handleNoAuthUser(): void {
    this.sessionUid = null;
    this.sessionUser = null;
    this.appBlock.clear();
    this.stopRuntimeSideEffects();
    this.resetTransientSessionState();

    this.dbg('handleNoAuthUser()');
  }

  /**
   * Troca de identidade operacional (inclusive novo User com mesmo UID):
   * - zera bloqueio local do ciclo anterior
   * - reinicia watchers/efeitos que dependem do usuário
   * - preserva a responsabilidade do perfil runtime fora deste service
   */
  private handleUidChange(uid: string, authUser = this.authSession.currentAuthUser): void {
    const previousUid = this.sessionUid;
    const previousUser = this.sessionUser;
    this.sessionUid = uid;
    this.sessionUser = authUser ?? null;
    if (previousUser && previousUser !== this.sessionUser) this.sessionMonitor.stop();
    if (this.appBlock.invalidationSnapshot && this.appBlock.invalidationSnapshot.uid !== uid) {
      this.appBlock.forgetInvalidation();
    }

    // Preserva bloqueio da restauracao inicial.
    // Uma troca real de conta libera o bloqueio anterior.
    if (previousUid && previousUid !== uid && this.appBlock.invalidationSnapshot?.uid !== uid) {
      this.appBlock.clear();
    }

    this.stopPostLoginEffects();
    this.stopWatchers();
    this.resetTransientSessionState();

    this.dbg('handleUidChange()', { uid });
  }

  private resetTransientSessionState(): void {
    this.sessionGeneration++;
    this.sawUserDocOnce = false;
    this.freshUntil = 0;
    this.clearMissingDocProbe();
  }

  /**
   * Para side-effects técnicos associados ao app-mode.
   *
   * Não mexe em CurrentUserStore.
   */
  private stopRuntimeSideEffects(): void {
    this.sessionMonitor.stop();
    this.stopWatchers();
    this.stopPostLoginEffects();
  }

  /**
   * Janela de proteção para evitar conclusões precipitadas logo após login/criação.
   *
   * Uso:
   * - tolerar propagação assíncrona do documento users/{uid}
   * - evitar ações fortes cedo demais
   */
  private refreshGraceWindow(authUser: User): void {
    const now = Date.now();
    const createdAt = authUser.metadata?.creationTime
      ? new Date(authUser.metadata.creationTime).getTime()
      : now;

    const graceNewUser = createdAt + 30_000;
    const graceAnyLogin = now + 6_000;

    this.freshUntil = Math.max(this.freshUntil, graceNewUser, graceAnyLogin);
  }

  private clearMissingDocProbe(): void {
    if (!this.missingDocProbeId) return;
    clearTimeout(this.missingDocProbeId);
    this.missingDocProbeId = null;
  }

  /**
   * Agenda uma confirmação posterior para documento ausente.
   *
   * Motivo:
   * - impedir reação definitiva antes da janela de grace
   * - manter o fluxo totalmente concentrado aqui
   */
  private scheduleMissingDocConfirm(
    uid: string,
    reason: Extract<TerminateReason, 'deleted' | 'doc-missing-confirmed'>
  ): void {
    this.clearMissingDocProbe();

    const delay = Math.max(this.freshUntil - Date.now(), 0) + 150;
    const generation = this.sessionGeneration;
    const termination = this.authSession.terminationVersionSnapshot;

    this.missingDocProbeId = setTimeout(() => {
      if (generation !== this.sessionGeneration ||
          termination !== this.authSession.terminationVersionSnapshot) return;
      this.missingDocProbeId = null;
      if (!this.isCurrentSession(uid)) return;

      this.confirmAndSignOutIfMissing(uid, reason).catch((err) => {
        this.reportSilent(err, {
          phase: 'missingDocProbe',
          uid,
          reason,
        });
      });
    }, delay);
  }

  /**
   * Confirma em reconsulta se o documento realmente segue ausente.
   *
   * Regras:
   * - se ainda estamos na grace window, reprograma
   * - se o doc reapareceu, não faz nada
   * - se continua ausente, bloqueia a sessão que iniciou a consulta
   */
  private async confirmAndSignOutIfMissing(
    uid: string,
    reason: Extract<TerminateReason, 'deleted' | 'doc-missing-confirmed'>
  ): Promise<void> {
    if (!this.isCurrentSession(uid)) return;
    const generation = this.sessionGeneration;
    const termination = this.authSession.terminationVersionSnapshot;
    const allowAct = this.sawUserDocOnce || Date.now() > this.freshUntil;

    if (!allowAct) {
      this.scheduleMissingDocConfirm(uid, reason);
      return;
    }

    const stillMissing = await firstValueFrom(this.userRepo.confirmUserDocMissing$(uid));
    if (
      !stillMissing ||
      this.sessionGeneration !== generation ||
      termination !== this.authSession.terminationVersionSnapshot ||
      !this.isCurrentSession(uid)
    ) return;

    this.blockAppSession(reason);
  }

  private isCurrentSession(uid: string): boolean {
    return this.sessionUid === uid &&
      this.sessionUser === this.authSession.currentAuthUser &&
      this.authSession.currentAuthUser?.uid === uid &&
      !this.authSession.isTerminatingSnapshot;
  }

  private stopPostLoginEffects(): void {
    this.postLoginSub?.unsubscribe();
    this.postLoginSub = null;
    this.postLoginUid = null;
  }

  /**
   * Efeitos pós-login:
   * - só rodam em app-mode
   * - reiniciam quando muda o uid efetivo
   */
  private syncPostLoginEffects(authUser: User, shouldRun: boolean): void {
    if (!shouldRun) {
      if (this.postLoginSub) {
        this.stopPostLoginEffects();
      }
      return;
    }

    if (this.postLoginUid === authUser.uid) return;

    this.stopPostLoginEffects();
    this.postLoginUid = authUser.uid;

    this.postLoginSub = this.postLoginEffects
      .run$(authUser)
      .pipe(take(1))
      .subscribe({
        next: () => {
          this.postLoginSub = null;
        },
        error: () => {
          this.postLoginSub = null;
        },
        complete: () => {
          this.postLoginSub = null;
        },
      });
  }

  /**
   * Relato silencioso para observabilidade/diagnóstico.
   *
   * Não notifica o usuário diretamente.
   */
  private reportSilent(err: unknown, context: Record<string, unknown>): void {
    const phase =
      typeof context['phase'] === 'string' && context['phase'].trim()
        ? context['phase'].trim()
        : 'internal';

    try {
      this.applicationError.report(err, {
        feature: 'auth-orchestrator',
        operation: phase,
        fallbackMessage: 'Não foi possível concluir uma verificação interna da sessão.',
        presentation: { surface: 'none', severity: 'error' },
        metadata: {
          scope: 'AuthOrchestratorService',
          ...context,
        },
      });
    } catch {
      // Uma falha de diagnóstico não encerra a observação da sessão.
    }
  }

  /**
   * Notifica visualmente que a sessão está bloqueada no domínio do app.
   *
   * Importante:
   * - não mostra mensagem se já estamos no flow de registro/onboarding
   */
  private notifyAppBlocked(reason: TerminateReason): void {
    const url = this.router.url || '';
    if (this.isRegistrationFlowUrl(url) || isPublicLegalDocument(url)) return;

    this.applicationError.report(new Error('App session blocked'), {
      feature: 'auth-orchestrator',
      operation: 'blockAppSession',
      fallbackMessage:
        'Sua conta precisa de atenção. Finalize as etapas para continuar.',
      presentation: { surface: 'snackbar', severity: 'error' },
      metadata: {
        scope: 'AuthOrchestratorService',
        reason,
      },
    });
  }

  private resumeRegistration(ctx: OrchestratorContext): void {
    const uid = ctx.uid;
    if (!uid || this.router.currentNavigation()) return;
    const redirectTo = ctx.navPath === '/conta/status' ? null : ctx.url;
    const generation = this.sessionGeneration;
    const termination = this.authSession.terminationVersionSnapshot;

    firstValueFrom(this.postAuthNavigation.resolveForCurrentSession$(uid, redirectTo))
      .then((target) => {
        if (this.router.url !== ctx.url || this.router.currentNavigation() ||
            generation !== this.sessionGeneration ||
            termination !== this.authSession.terminationVersionSnapshot ||
            !this.isCurrentSession(uid)) return;
        return this.router.navigateByUrl(target, { replaceUrl: true });
      })
      .catch((error: unknown) => {
        if ((error as { code?: string } | null)?.code !== 'auth/session-changed') {
          this.reportSilent(error, { phase: 'resumeRegistration' });
        }
      });
  }

  private isRegistrationFlowUrl(url: string): boolean {
    return isRegFlow(url);
  }

  private stopWatchers(): void {
    this.userDocWatchSub?.unsubscribe();
    this.userDocWatchSub = null;
    this.watchersOn = false;
    this.watchersUid = null;
  }

  /**
   * Watchers de documento do usuário:
   * - só existem em app-mode
   * - reiniciam quando troca o uid
   */
  private syncWatchers(uid: string, shouldRun: boolean): void {
    if (!shouldRun) {
      if (this.watchersOn) this.stopWatchers();
      return;
    }

    if (this.watchersOn && this.watchersUid === uid) return;

    this.stopWatchers();
    this.startUserDocumentWatch(uid);

    this.watchersOn = true;
    this.watchersUid = uid;

    this.dbg('syncWatchers()', { uid, shouldRun });
  }

  private startUserDocumentWatch(uid: string): void {
    this.userDocWatchSub = this.userDocumentWatch.watch$(uid).subscribe({
      next: (event) => this.handleUserDocumentWatchEvent(event),
      error: (err) => {
        this.reportSilent(err, {
          phase: 'userDocumentWatch.subscribe',
          uid,
        });
      },
    });
  }

  /**
   * Trata eventos vindos do watcher do users/{uid}.
   *
   * Regras gerais:
   * - exists => confirma que o doc já apareceu ao menos uma vez
   * - missing/deleted => reconsulta antes de agir forte
   * - deleted/forbidden => bloqueio da sessão atual
   */
  private handleUserDocumentWatchEvent(event: AuthUserDocumentWatchEvent): void {
    if (!this.isCurrentSession(event.uid)) return;

    switch (event.type) {
      case 'exists': {
        this.clearMissingDocProbe();
        this.sawUserDocOnce = true;
        return;
      }

      case 'missing': {
        this.confirmAndSignOutIfMissing(event.uid, 'doc-missing-confirmed').catch((err) => {
          this.reportSilent(err, {
            phase: 'userDocumentWatch.missing',
            uid: event.uid,
          });
        });
        return;
      }

      case 'deleted': {
        if (event.source === 'deleted-flag') {
          this.confirmAndSignOutIfMissing(event.uid, 'deleted').catch((err) => {
            this.reportSilent(err, {
              phase: 'userDocumentWatch.deletedFlag',
              uid: event.uid,
            });
          });
          return;
        }

        this.blockAppSession('deleted');
        return;
      }

      case 'forbidden': {
        this.reportSilent(event.error, {
          phase: 'userDocumentWatch.forbidden',
          uid: event.uid,
          source: event.source,
          code: event.code,
        });

        const url = this.router.url || '';
        if (this.isRegistrationFlowUrl(url) || isPublicLegalDocument(url)) return;

        const allowAct = this.sawUserDocOnce || Date.now() > this.freshUntil;
        if (!allowAct) return;

        this.blockAppSession('forbidden');
        return;
      }

      case 'error': {
        this.reportSilent(event.error, {
          phase: 'userDocumentWatch.error',
          uid: event.uid,
          source: event.source,
          code: event.code,
        });
        return;
      }
    }
  }

  /**
   * Bloqueio de domínio do app.
   *
   * Importante:
   * - NÃO mexe no CurrentUserStore
   * - o bloqueio efetivo fica em AuthAppBlockService
   * - a UI/guards decidem acesso a partir desse estado
   */
  private blockAppSession(reason: TerminateReason): void {
    if (this.terminating) return;
    this.terminating = true;

    try {
      this.appBlock.set(reason, this.sessionUid ?? undefined);
      this.stopRuntimeSideEffects();
      this.clearMissingDocProbe();

      this.notifyAppBlocked(reason);
      this.navigateToAccountStatus(true);
    } finally {
      this.terminating = false;
    }
  }
}// Linha 758, fim do gigantesco auth-orchestrator.service.ts
