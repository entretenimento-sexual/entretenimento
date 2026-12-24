// src/app/core/services/error-handler/error-notification.service.ts
// -----------------------------------------------------------------------------
// ERROR NOTIFICATION SERVICE
// -----------------------------------------------------------------------------
//
// Ponto central de feedback visual para o usuário.
//
// Responsabilidade:
// - exibir snackbars de sucesso, erro, informação e aviso;
// - exibir modais somente para falhas explicitamente marcadas como bloqueantes;
// - evitar mensagens/modais repetidos;
// - preservar API atual utilizada em vários módulos da aplicação;
// - impedir exposição de detalhes técnicos, stack traces ou mensagens internas
//   vindas de Firebase, Functions, Storage, billing ou moderação.
//
// Segurança:
// - `details` permanece na assinatura apenas por compatibilidade;
// - `details` nunca é exibido em alerta, modal ou snackbar;
// - detalhes técnicos livres nunca são enviados ao console;
// - ações de modal aceitam somente rotas internas validadas pela política canônica;
// - a interface recebe apenas mensagens previamente definidas como seguras.
// -----------------------------------------------------------------------------

import { DOCUMENT } from '@angular/common';
import { DestroyRef, ErrorHandler, Injectable, Injector, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NavigationStart, Router } from '@angular/router';
import { defer, filter, finalize, from, take } from 'rxjs';

import {
  ConfirmationDialogComponent,
  type ConfirmationDialogTone,
} from 'src/app/shared/components-globais/confirmation-dialog/confirmation-dialog.component';
import { environment } from 'src/environments/environment';

import {
  type ApplicationErrorPresentation,
  type ApplicationErrorSeverity,
} from './application-error-presentation.model';
import {
  normalizeApplicationErrorInternalRoute,
} from './application-error-presentation.policy';

export type NotificationType = 'success' | 'error' | 'info' | 'warning';

@Injectable({
  providedIn: 'root',
})
export class ErrorNotificationService {
  private readonly document = inject(DOCUMENT);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private readonly defaultDuration = 5000;
  private readonly recentMessages = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();
  private readonly activeModalKeys = new Map<string, { close?: () => void }>();
  private readonly activeMessageKeys = new Map<string, { dismiss?: () => void }>();
  private presentationGeneration = 0;
  private readonly actionNavigationGenerations = new Map<object, number>();

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.presentationGeneration++;
      this.abortObsoleteActionNavigation();
      this.clearMessageReservations();
      this.activeModalKeys.clear();
    });
  }

  /**
   * Exibe confirmação de operação concluída.
   */
  showSuccess(message: string, duration: number = 3000): void {
    this.openUniqueMessage(
      this.normalizeUserMessage(message, 'Ação concluída com sucesso.'),
      'success-snackbar',
      duration
    );
  }

  /**
   * Exibe falha em linguagem segura para o usuário.
   *
   * `details` é mantido para compatibilidade com os chamadores atuais, mas
   * nunca é exposto na interface. Isso evita revelar mensagens internas do
   * Firebase, rotas, regras, identificadores financeiros ou stack traces.
   */
  showError(
    message: string,
    details?: string,
    duration: number = this.defaultDuration
  ): void {
    this.logTechnicalDetailsForDeveloper(details);

    this.openUniqueMessage(
      this.normalizeUserMessage(
        message,
        'Não foi possível concluir a ação. Tente novamente.'
      ),
      'error-snackbar',
      duration
    );
  }

  /**
   * Exibe informação operacional não crítica.
   */
  showInfo(message: string, duration: number = 4000): void {
    this.openUniqueMessage(
      this.normalizeUserMessage(message, 'Informação indisponível.'),
      'info-snackbar',
      duration
    );
  }

  /**
   * Exibe alerta que exige atenção, mas não representa falha fatal.
   */
  showWarning(
    message: string,
    duration: number = this.defaultDuration
  ): void {
    this.openUniqueMessage(
      this.normalizeUserMessage(message, 'Verifique os dados informados.'),
      'warning-snackbar',
      duration
    );
  }

  /**
   * Exibe uma informação persistente, fechada manualmente pelo usuário.
   *
   * Útil para estados que exigem decisão, como indisponibilidade prolongada
   * ou orientação de segurança.
   */
  showPersistent(message: string): void {
    this.openUniqueMessage(
      this.normalizeUserMessage(message, 'Atenção necessária.'),
      'persistent-snackbar',
      undefined
    );
  }

  /**
   * Executa a superfície declarada pelo pipeline canônico de erros.
   * `inline`, `page` e `none` não geram feedback global para evitar duplicidade.
   */
  showApplicationError(
    message: string,
    presentation: Readonly<ApplicationErrorPresentation>
  ): void {
    const safeMessage = this.normalizeUserMessage(
      message,
      'Não foi possível concluir a ação agora.'
    );

    switch (presentation.surface) {
      case 'modal':
        this.openApplicationErrorModal(safeMessage, presentation);
        return;
      case 'snackbar':
        this.showBySeverity(safeMessage, presentation.severity);
        return;
      case 'inline':
      case 'page':
      case 'none':
        return;
    }
  }

  /**
   * Exibe erro genérico sem detalhes técnicos.
   */
  showGenericError(): void {
    this.showError(
      'Ocorreu um erro inesperado. Por favor, tente novamente mais tarde.'
    );
  }

  /**
   * Fecha a notificação atual e libera novamente as mensagens deduplicadas.
   */
  clearError(): void {
    // Libera antes de fechar: callbacks síncronos podem abrir outra mensagem.
    this.clearMessageReservations();
    this.snackBar.dismiss();
  }

  /**
   * Invalida somente as apresentações administradas por este serviço.
   * A geração muda antes do fechamento: callbacks antigos não podem atuar
   * sobre o novo contexto, mesmo durante a animação de saída do overlay.
   */
  invalidateSessionPresentations(): void {
    this.presentationGeneration++;
    const messages = [...this.activeMessageKeys.values()];
    const modals = [...this.activeModalKeys.values()];
    this.clearMessageReservations();
    this.activeModalKeys.clear();

    // Isolar a limpeza de cada recurso, inclusive de callbacks síncronos.
    this.releaseSessionPresentation(() => this.abortObsoleteActionNavigation());
    for (const message of messages) {
      this.releaseSessionPresentation(() => message.dismiss?.());
    }
    for (const modal of modals) {
      this.releaseSessionPresentation(() => modal.close?.());
    }
  }

  private releaseSessionPresentation(release: () => void): void {
    try {
      release();
    } catch {
      // Diagnóstico canônico e silencioso: não recriar overlays na revogação.
      try {
        this.injector.get(ErrorHandler).handleError(Object.assign(
          new Error('Notification session cleanup failed'),
          { code: 'internal', skipUserNotification: true }
        ));
      } catch {
        // Uma falha do diagnóstico não pode interromper a limpeza restante.
      }
    }
  }

  private clearMessageReservations(): void {
    for (const timeoutId of this.recentMessages.values()) {
      clearTimeout(timeoutId);
    }

    this.recentMessages.clear();
    this.activeMessageKeys.clear();
  }

  /**
   * Entrada genérica preservada para consumidores atuais.
   */
  showNotification(
    type: NotificationType,
    message: string,
    duration?: number
  ): void {
    switch (type) {
      case 'success':
        this.showSuccess(message, duration);
        return;

      case 'error':
        this.showError(message, undefined, duration);
        return;

      case 'info':
        this.showInfo(message, duration);
        return;

      case 'warning':
        this.showWarning(message, duration);
        return;
    }
  }

  private showBySeverity(
    message: string,
    severity: ApplicationErrorSeverity
  ): void {
    switch (severity) {
      case 'warning':
        this.showWarning(message);
        return;
      case 'info':
        this.showInfo(message);
        return;
      case 'error':
      default:
        this.showError(message);
    }
  }

  private openApplicationErrorModal(
    message: string,
    presentation: Readonly<ApplicationErrorPresentation>
  ): void {
    const title = this.normalizeUserMessage(
      presentation.title,
      this.defaultModalTitle(presentation.severity)
    );
    const actionRoute = normalizeApplicationErrorInternalRoute(
      presentation.primaryAction?.route
    );
    const reload = presentation.primaryAction?.reload === true && presentation.primaryAction?.route === undefined;
    const hasNavigableAction = actionRoute !== null || reload;
    const detail = this.normalizeOptionalUserMessage(presentation.detail);
    const confirmLabel = this.normalizeUserMessage(
      presentation.primaryAction?.label, 'Entendi'
    );
    const cancelLabel = this.normalizeUserMessage(
      presentation.dismissLabel, 'Agora não'
    );
    const modalKey = JSON.stringify([
      presentation.severity, title, message, detail,
      confirmLabel, cancelLabel, actionRoute, reload,
    ]);

    if (this.activeModalKeys.has(modalKey)) return;
    const generation = this.presentationGeneration;
    const reservation: { close?: () => void } = {};
    this.activeModalKeys.set(modalKey, reservation);
    const release = () => {
      if (this.activeModalKeys.get(modalKey) === reservation) {
        this.activeModalKeys.delete(modalKey);
      }
    };

    try {
      const dialogRef = this.dialog.open(ConfirmationDialogComponent, {
        panelClass: 'confirmation-dialog-panel',
        width: 'min(92vw, 480px)',
        maxWidth: '92vw',
        autoFocus: 'first-tabbable',
        restoreFocus: true,
        ariaModal: true,
        ariaDescribedBy: detail ? 'confirmation-dialog-message confirmation-dialog-detail' : 'confirmation-dialog-message',
        data: {
          eyebrow: 'Atenção',
          title,
          message,
          detail,
          tone: this.resolveDialogTone(presentation.severity),
          confirmLabel,
          cancelLabel,
          showCancel: hasNavigableAction,
        },
      });

      reservation.close = () => dialogRef.close(false);
      if (generation !== this.presentationGeneration) {
        reservation.close();
        return;
      }

      dialogRef.afterClosed().pipe(
        take(1),
        takeUntilDestroyed(this.destroyRef),
        finalize(release)
      ).subscribe((confirmed) => {
        if (generation !== this.presentationGeneration || !confirmed) return;
        if (reload) {
          this.reloadApplication();
        } else if (actionRoute) {
          this.navigateForPresentation(actionRoute, generation);
        }
      });
    } catch {
      release();
      if (generation === this.presentationGeneration) {
        this.showBySeverity(message, presentation.severity);
      }
    }
  }

  /**
   * Identifica a navegação sem persistir contexto no histórico do navegador.
   * O observador de NavigationStart também cobre uma navegação agendada ou
   * redirecionada que só comece após a invalidação da apresentação.
   */
  private navigateForPresentation(route: string, generation: number): void {
    if (generation !== this.presentationGeneration) return;
    const info = {};
    this.actionNavigationGenerations.set(info, generation);

    const starts = this.router.events.pipe(
      filter(event => event instanceof NavigationStart),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => this.abortObsoleteActionNavigation());

    defer(() => from(this.router.navigateByUrl(route, { info }))).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => {
        starts.unsubscribe();
        this.actionNavigationGenerations.delete(info);
      })
    ).subscribe({
      error: () => {
        if (generation !== this.presentationGeneration) return;
        this.showError('Não foi possível abrir a próxima etapa. Tente novamente.');
      },
    });
  }

  private reloadApplication(): void {
    try {
      this.document.defaultView?.location.reload();
    } catch (error) {
      this.injector.get(ErrorHandler).handleError(error);
    }
  }

  private abortObsoleteActionNavigation(): void {
    if (!this.actionNavigationGenerations.size) return;
    const navigation = this.router.currentNavigation();
    const info = navigation?.extras.info;
    if (!navigation || !info || typeof info !== 'object') return;
    const generation = this.actionNavigationGenerations.get(info);
    // Nunca abortar navegações de login, logout, guards ou outras features
    // apenas por coincidirem com o destino de uma ação de modal.
    if (generation !== undefined && generation !== this.presentationGeneration) {
      navigation.abort();
    }
  }

  private resolveDialogTone(
    severity: ApplicationErrorSeverity
  ): ConfirmationDialogTone {
    switch (severity) {
      case 'info':
        return 'info';
      case 'warning':
        return 'warning';
      case 'error':
      default:
        return 'danger';
    }
  }

  private defaultModalTitle(severity: ApplicationErrorSeverity): string {
    switch (severity) {
      case 'info':
        return 'Informação importante';
      case 'warning':
        return 'Atenção necessária';
      case 'error':
      default:
        return 'Não foi possível continuar';
    }
  }

  /**
   * Exibe uma mensagem apenas se ela não tiver sido apresentada recentemente.
   *
   * Deduplica o texto seguro na mesma categoria visual, sem permitir
   * que um aviso informativo oculte um erro ou aviso persistente.
   */
  private openUniqueMessage(
    message: string,
    panelClass: string,
    duration: number | undefined
  ): void {
    const messageKey = JSON.stringify([panelClass, message]);
    if (this.activeMessageKeys.has(messageKey) || !this.reserveMessage(messageKey)) return;

    const reservationTimeoutId = this.recentMessages.get(messageKey);

    // The cooldown does not replace the actual presentation lifecycle.
    // A persistent or long-duration snackbar must not reopen while visible.
    const generation = this.presentationGeneration;
    const presentation: { dismiss?: () => void } = {};
    this.activeMessageKeys.set(messageKey, presentation);
    const releasePresentation = () => {
      if (this.activeMessageKeys.get(messageKey) === presentation) {
        this.activeMessageKeys.delete(messageKey);
      }
    };

    try {
      const snackRef = this.snackBar.open(message, 'Fechar', {
        duration,
        panelClass: [panelClass],
      });
      presentation.dismiss = () => snackRef.dismiss();
      if (generation !== this.presentationGeneration ||
          this.activeMessageKeys.get(messageKey) !== presentation) {
        presentation.dismiss();
        return;
      }
      snackRef.afterDismissed().pipe(
        take(1),
        takeUntilDestroyed(this.destroyRef),
        finalize(releasePresentation)
      ).subscribe();
    } catch (error) {
      releasePresentation();
      // Uma tentativa antiga não pode consumir a reserva de outra apresentação.
      if (reservationTimeoutId !== undefined &&
          this.recentMessages.get(messageKey) === reservationTimeoutId) {
        clearTimeout(reservationTimeoutId);
        this.recentMessages.delete(messageKey);
      }
      throw error;
    }
  }

  /**
   * Reserva temporariamente uma mensagem para impedir repetições rápidas.
   */
  private reserveMessage(message: string): boolean {
    if (this.recentMessages.has(message)) {
      return false;
    }

    const timeoutId = setTimeout(() => {
      if (this.recentMessages.get(message) === timeoutId) {
        this.recentMessages.delete(message);
      }
    }, this.defaultDuration);

    this.recentMessages.set(message, timeoutId);

    return true;
  }

  /**
   * Impede que objetos, erros ou valores inesperados sejam renderizados como
   * mensagem na interface.
   */
  private normalizeUserMessage(
    message: unknown,
    fallback: string
  ): string {
    if (typeof message !== 'string') {
      return fallback;
    }

    const normalized = message.trim();

    return normalized || fallback;
  }

  private normalizeOptionalUserMessage(message: unknown): string | undefined {
    if (typeof message !== 'string') return undefined;
    const normalized = message.trim();
    return normalized || undefined;
  }

  /**
   * O diagnóstico técnico pertence ao tratamento central de erros.
   * Mantém apenas um marcador local sem imprimir details.
   */
  private logTechnicalDetailsForDeveloper(details?: string): void {
    if (
      environment.production ||
      !environment.enableDebugTools ||
      !details?.trim()
    ) {
      return;
    }

    console.debug(
      '[ErrorNotificationService][debug] Detalhe técnico omitido por privacidade.'
    );
  }
}
