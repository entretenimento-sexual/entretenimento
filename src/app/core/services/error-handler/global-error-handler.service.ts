// Serviço global de tratamento de erros
// Intercepta erros, formata mensagens para o usuário e loga detalhes para o desenvolvedor
// Em produção, não despeja erro bruto no console para evitar exposição de dados sensíveis.
import { ErrorHandler, Injectable, Injector } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';

import { environment } from 'src/environments/environment';

import { ErrorNotificationService } from './error-notification.service';
import { NotificationSessionLifecycleService, type ErrorSessionOrigin } from './notification-session-lifecycle.service';
import {
  isTransientNetworkError,
} from '../network/network-retry.policy';
import { NetworkStatusService } from '../network/network-status.service';
import {
  OFFLINE_USER_MESSAGE,
  isOfflineTransportFailure,
} from '../network/network-user-feedback.policy';

interface SanitizedErrorLog {
  name: string;
  message: string;
  code?: string;
  status?: number;
}

// Only known, non-user-controlled diagnostic identifiers may leave the app.
const SAFE_DIAGNOSTIC_CODES = new Set([
  'cancelled', 'unknown', 'invalid-argument', 'deadline-exceeded',
  'not-found', 'already-exists', 'permission-denied', 'resource-exhausted',
  'failed-precondition', 'aborted', 'out-of-range', 'unimplemented',
  'internal', 'unavailable', 'data-loss', 'unauthenticated',
  'auth/network-request-failed', 'auth/user-token-expired',
  'auth/requires-recent-login', 'auth/session-changed',
  'auth/post-login-navigation', 'storage/retry-limit-exceeded',
]);

@Injectable({ providedIn: 'root' })
export class GlobalErrorHandlerService implements ErrorHandler {
  private sentryInitialized = false;

  constructor(private injector: Injector) { }

  /**
   * Lida com erros globais da aplicação sem duplicar feedback já emitido por
   * handlers locais. O contexto técnico é sanitizado antes de log/monitoramento.
   */
  handleError(error: Error | HttpErrorResponse, sessionOrigin?: ErrorSessionOrigin | null): void {
    try {
      this.logError(error);
    } catch {
      // Falha do diagnóstico local não deve impedir os demais canais.
    }

    try {
      const skipUserNotification =
        (error as any)?.skipUserNotification === true ||
        (error as any)?.silent === true;

      // Não resolver dependências visuais ou de rede para erros silenciosos.
      // Se a origem explícita não puder ser verificada, falhar fechado.
      if (!skipUserNotification && (
        sessionOrigin === undefined ||
        this.injector.get(NotificationSessionLifecycleService).isCurrentOrigin(sessionOrigin)
      )) {
        const userFacingMessage = this.formatErrorMessage(error);
        const details = this.extractDetails(error);
        this.injector.get(ErrorNotificationService).showError(userFacingMessage, details);
      }
    } catch {
      // Falha de DI, formatação, validação de origem ou overlay não pode
      // impedir o diagnóstico técnico nem causar nova notificação recursiva.
    }

    try {
      this.sendToExternalLoggingService(error);
    } catch {
      // O tratador global não deve propagar falha síncrona do monitoramento.
    }
  }

  /**
   * Mantém feedback de rede consistente e evita expor detalhes Firebase brutos.
   * Mensagens explicitamente marcadas como userFacingMessage podem ser usadas
   * por fluxos que precisam de orientação específica e segura.
   */
  public formatErrorMessage(error: Error | HttpErrorResponse): string {
    const networkStatus = this.injector.get(NetworkStatusService);

    if (isOfflineTransportFailure(
      error, networkStatus.isOnlineSnapshot()
    )) {
      return OFFLINE_USER_MESSAGE;
    }

    if (isTransientNetworkError(error)) {
      return 'O serviço está temporariamente indisponível. Tente novamente em instantes.';
    }

    const explicitUserMessage = this.safeString(
      (error as any)?.userFacingMessage
    );
    if (explicitUserMessage) {
      return explicitUserMessage;
    }

    if (error instanceof HttpErrorResponse) {
      return `Erro de rede (${error.status}). Por favor, tente novamente.`;
    }

    if (error instanceof TypeError) {
      return 'Ocorreu um problema na aplicação. Atualize a página e tente novamente.';
    }

    if (error instanceof SyntaxError) {
      return 'Ocorreu um erro na aplicação. Por favor, tente novamente mais tarde.';
    }

    return 'Ocorreu um erro inesperado. Por favor, tente novamente mais tarde.';
  }

  /**
   * Encaminha somente a categoria técnica canônica; nunca o payload original.
   * ErrorNotificationService mantém details apenas por compatibilidade.
   */
  private extractDetails(error: Error | HttpErrorResponse): string {
    const safe = this.sanitizeError(error);
    return safe.code ?? (safe.status !== undefined ? `HTTP ${safe.status}` : safe.name);
  }

  /**
   * Nenhum ambiente imprime o erro bruto; produção não imprime diagnóstico.
   */
  private logError(error: Error | HttpErrorResponse): void {
    if (environment.production) {
      return;
    }

    console.warn(
      'Erro capturado pelo GlobalErrorHandler:',
      this.sanitizeError(error)
    );
  }

  private sendToExternalLoggingService(error: Error | HttpErrorResponse): void {
    if (!this.isCriticalError(error)) {
      return;
    }

    const sanitized = this.sanitizeError(error);

    if (!environment.production && environment.enableDebugTools) {
      console.warn('Erro crítico pronto para serviço externo:', sanitized);
    }

    void this.captureWithSentry(sanitized);
  }

  private isCriticalError(error: Error | HttpErrorResponse): boolean {
    if (error instanceof HttpErrorResponse) {
      return error.status >= 500;
    }
    return error instanceof TypeError || error instanceof SyntaxError;
  }

  private async captureWithSentry(sanitized: SanitizedErrorLog): Promise<void> {
    const sentry = environment.monitoring?.sentry;
    const dsn = String(sentry?.dsn ?? '').trim();

    if (sentry?.enabled !== true || !dsn) {
      return;
    }

    try {
      const Sentry = await import('@sentry/angular');

      if (!this.sentryInitialized) {
        Sentry.init({
          dsn,
          environment: environment.env,
          // Apenas os eventos explícitos deste handler; não coletar navegação,
          // sessão, console, requisições, replay ou exceções automáticas.
          defaultIntegrations: false,
          sendDefaultPii: false,
          maxBreadcrumbs: 0,
          tracesSampleRate: 0,
          sendClientReports: false,
          beforeSendTransaction: () => null,
          beforeSend: (event, hint) => {
            hint.attachments = [];
            return this.buildExternalErrorEvent(event);
          },
        });
        this.sentryInitialized = true;
      }

      Sentry.withScope((scope) => {
        scope.setTag('app_env', environment.env);
        if (sanitized.code) scope.setTag('error_code', sanitized.code);
        if (sanitized.status !== undefined) {
          scope.setTag('http_status', String(sanitized.status));
        }
        scope.setExtra('sanitized', sanitized);
        Sentry.captureException(
          new Error(`[${sanitized.name}] ${sanitized.message}`)
        );
      });
    } catch {
      // Falha do monitoramento nunca deve quebrar a UX.
    }
  }

  /**
   * Última fronteira de saída: reconstrói o evento, sem preservar campos
   * acrescentados por SDK, escopo, navegador ou outros consumidores.
   */
  private buildExternalErrorEvent(event: { event_id?: string; extra?: Record<string, unknown> }) {
    const raw = event.extra?.['sanitized'] as Partial<SanitizedErrorLog> | null | undefined;
    if (!raw || !['HttpErrorResponse', 'TypeError', 'SyntaxError', 'RangeError',
      'ApplicationError', 'FirebaseError', 'Error'].includes(raw.name ?? '')) return null;

    const name = raw.name!;
    const code = typeof raw.code === 'string' && SAFE_DIAGNOSTIC_CODES.has(raw.code)
      ? raw.code : undefined;
    const status = name === 'HttpErrorResponse' && typeof raw.status === 'number' &&
      Number.isInteger(raw.status) && raw.status >= 0 && raw.status <= 599 ? raw.status : undefined;
    const safe: SanitizedErrorLog = {
      name,
      message: name === 'HttpErrorResponse' ? 'HTTP transport failure' : 'Application failure',
      ...(code ? { code } : {}),
      ...(status !== undefined ? { status } : {}),
    };
    return {
      ...(typeof event.event_id === 'string' && /^[a-f0-9]{32}$/i.test(event.event_id)
        ? { event_id: event.event_id } : {}),
      type: undefined,
      level: 'error' as const,
      environment: environment.env,
      message: `[${safe.name}] ${safe.message}`,
      tags: {
        app_env: environment.env,
        ...(code ? { error_code: code } : {}),
        ...(status !== undefined ? { http_status: String(status) } : {}),
      },
      extra: { sanitized: safe },
      fingerprint: [safe.name, code ?? 'no-code', String(status ?? 'no-status')],
    };
  }

  /**
   * O diagnóstico externo usa apenas categorias estáticas e códigos conhecidos.
   * Limitar o tamanho de texto bruto não remove dados pessoais ou credenciais.
   * Contexto livre, URL, payload e mensagem original ficam fora deste contrato.
   */
  private sanitizeError(error: Error | HttpErrorResponse): SanitizedErrorLog {
    const rawCode = (error as { code?: unknown } | null)?.code;
    const normalizedCode = typeof rawCode === 'string'
      ? rawCode.replace(/^(functions|firestore)\//, '')
      : undefined;
    const code = normalizedCode && SAFE_DIAGNOSTIC_CODES.has(normalizedCode)
      ? normalizedCode
      : undefined;

    if (error instanceof HttpErrorResponse) {
      const status = Number.isInteger(error.status)
        && error.status >= 0 && error.status <= 599
        ? error.status
        : undefined;
      return {
        name: 'HttpErrorResponse',
        message: 'HTTP transport failure',
        ...(code ? { code } : {}),
        ...(status !== undefined ? { status } : {}),
      };
    }

    const name = error instanceof TypeError ? 'TypeError'
      : error instanceof SyntaxError ? 'SyntaxError'
      : error instanceof RangeError ? 'RangeError'
      : error?.name === 'ApplicationError' ? 'ApplicationError'
      : error?.name === 'FirebaseError' ? 'FirebaseError'
      : 'Error';

    return {
      name,
      message: 'Application failure',
      ...(code ? { code } : {}),
    };
  }

  private safeString(value: unknown): string | undefined {
    const normalized = String(value ?? '').trim();
    return normalized ? normalized.slice(0, 120) : undefined;
  }
}
/*
src/app/core/services/error-handler/global-error-handler.service.ts
→ fallback “última linha” (erros não tratados)

src/app/core/services/error-handler/error-notification.service.ts
→ único ponto para notificar usuário (toast/snackbar/modal)

src/app/core/services/error-handler/firestore-error-handler.service.ts
→ padronizar erro do Firebase/Firestore (mapear codes, contextos)
*/
