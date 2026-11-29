// src/app/core/services/error-handler/application-error.service.ts
// -----------------------------------------------------------------------------
// APPLICATION ERROR SERVICE
// -----------------------------------------------------------------------------
// Camada canônica entre erros de transporte/domínio e a experiência do usuário.
//
// Responsabilidades:
// - normalizar códigos de Firebase/Functions sem expor mensagens técnicas;
// - extrair `reason` e `recommendedAction` de detalhes estruturados;
// - resolver mensagens seguras por motivo, ação recomendada ou código;
// - resolver a superfície visual canônica: snackbar/modal/inline/page/none;
// - indicar se a falha pode ser tentada novamente;
// - delegar feedback visual ao ErrorNotificationService;
// - delegar diagnóstico sanitizado ao GlobalErrorHandlerService.
//
// O serviço não substitui regras de negócio e não confia em `error.message` como
// texto de interface. Mensagens e apresentações específicas devem ser declaradas
// pelo chamador por código/motivo/ação, mantendo o domínio testável e previsível.
// -----------------------------------------------------------------------------

import { Injectable, Injector, inject } from '@angular/core';
import type { Observable } from 'rxjs';

import { NetworkStatusService } from '../network/network-status.service';
import {
  OFFLINE_USER_MESSAGE,
  isOfflineTransportFailure,
} from '../network/network-user-feedback.policy';

import {
  resolveCommunityPublicErrorMessage,
  resolveCommunityPublicErrorPresentation,
} from 'src/app/community/presentation/community-error.catalog';

import {
  COMMON_APPLICATION_ERROR_CODE_PRESENTATIONS,
  COMMON_APPLICATION_ERROR_REASON_MESSAGES,
  COMMON_APPLICATION_ERROR_REASON_PRESENTATIONS,
  COMMON_APPLICATION_ERROR_RECOMMENDED_ACTION_PRESENTATIONS,
} from './application-error-presentation.catalog';
import {
  DEFAULT_APPLICATION_ERROR_PRESENTATION,
  type ApplicationErrorPresentation,
  type ApplicationErrorPresentationMap,
  type ApplicationErrorSurface,
} from './application-error-presentation.model';
import {
  normalizeApplicationErrorPresentation,
} from './application-error-presentation.policy';
import { ErrorNotificationService } from './error-notification.service';
import { GlobalErrorHandlerService } from './global-error-handler.service';
import { NotificationSessionLifecycleService, type ErrorSessionOrigin } from './notification-session-lifecycle.service';

type UnknownRecord = Record<string, unknown>;

export type ApplicationErrorNotification =
  | 'error'
  | 'warning'
  | 'info'
  | 'none';

export interface ApplicationErrorDescriptor {
  readonly code: string | null;
  readonly reason: string | null;
  readonly recommendedAction: string | null;
  readonly userMessage: string;
  readonly retryable: boolean;
  readonly presentation: ApplicationErrorPresentation;
}

export interface ApplicationErrorReportOptions {
  readonly feature: string;
  readonly operation: string;
  readonly fallbackMessage: string;
  /** API legada preservada; `presentation`/catálogos têm precedência. */
  readonly notification?: ApplicationErrorNotification;
  readonly presentation?: ApplicationErrorPresentation;
  readonly codeMessages?: Readonly<Record<string, string>>;
  readonly reasonMessages?: Readonly<Record<string, string>>;
  readonly recommendedActionMessages?: Readonly<Record<string, string>>;
  readonly codePresentations?: ApplicationErrorPresentationMap;
  readonly reasonPresentations?: ApplicationErrorPresentationMap;
  readonly recommendedActionPresentations?: ApplicationErrorPresentationMap;
  readonly metadata?: Readonly<Record<string, unknown>>;
  /** undefined = legado/público; null = origem autenticada indisponível. */
  readonly sessionOrigin?: ErrorSessionOrigin | null;
}

const COMMON_CODE_MESSAGES: Readonly<Record<string, string>> = Object.freeze({
  unauthenticated: 'Sua sessão expirou. Entre novamente para continuar.',
  'auth/user-token-expired': 'Sua sessão expirou. Entre novamente para continuar.',
  'auth/session-changed': 'A conta ativa mudou durante esta operação. Confira a sessão e continue com a conta desejada.',
  'auth/post-login-navigation': 'A próxima tela não abriu. Tente continuar com sua sessão atual.',
  'auth/requires-recent-login': 'Confirme sua identidade novamente para continuar.',
  'permission-denied': 'Sua conta não tem permissão para realizar esta ação.',
  'not-found': 'O conteúdo solicitado não está mais disponível.',
  'already-exists': 'Esta ação já foi concluída ou o conteúdo já existe.',
  'resource-exhausted': 'Muitas solicitações foram feitas em pouco tempo. Tente novamente mais tarde.',
  'failed-precondition': 'Esta ação não está disponível nas condições atuais.',
  'invalid-argument': 'Revise os dados informados e tente novamente.',
  'deadline-exceeded': 'A operação demorou mais que o esperado. Tente novamente.',
  unavailable: 'O serviço está temporariamente indisponível. Tente novamente em instantes.',
  aborted: 'A operação encontrou um conflito temporário. Tente novamente.',
  cancelled: 'A operação foi interrompida antes de ser concluída.',
  'out-of-range': 'Um dos valores informados está fora do limite permitido.',
  unimplemented: 'Esta funcionalidade ainda não está disponível.',
  'data-loss': 'Não foi possível validar a integridade dos dados recebidos.',
  internal: 'O serviço encontrou um erro interno. Tente novamente mais tarde.',
  unknown: 'Não foi possível concluir a ação agora. Tente novamente.',
});

const RETRYABLE_CODES = new Set([
  'resource-exhausted',
  'deadline-exceeded',
  'unavailable',
  'aborted',
  'cancelled',
  'internal',
]);

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : null;
}

function safeString(value: unknown, maxLength = 160): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim();
  return normalized ? normalized.slice(0, maxLength) : null;
}

function normalizeTransportCode(value: unknown): string | null {
  const rawCode = safeString(value);
  if (!rawCode) return null;

  return rawCode
    .replace(/^functions\//, '')
    .replace(/^firestore\//, '');
}

function safeMessage(value: unknown, fallback: string): string {
  const normalized = safeString(value, 280);
  return normalized ?? fallback;
}

@Injectable({ providedIn: 'root' })
export class ApplicationErrorService {
  private readonly notifier = inject(ErrorNotificationService);
  private readonly globalError = inject(GlobalErrorHandlerService);
  private readonly networkStatus = inject(NetworkStatusService);
  private readonly injector = inject(Injector);

  captureSessionOrigin(): ErrorSessionOrigin | null {
    return this.injector.get(NotificationSessionLifecycleService).captureSessionOrigin();
  }

  isCurrentSessionOrigin(origin: ErrorSessionOrigin | null): boolean {
    return this.injector.get(NotificationSessionLifecycleService).isCurrentOrigin(origin);
  }

  observeOperationalUid$(): Observable<string | null> {
    return this.injector.get(NotificationSessionLifecycleService).observeOperationalUid$();
  }

  observeSessionChanges$(): Observable<void> {
    return this.injector.get(NotificationSessionLifecycleService).observeSessionChanges$();
  }

  observeSessionOriginRevocation$(origin: ErrorSessionOrigin): Observable<void> {
    return this.injector.get(NotificationSessionLifecycleService).observeOriginRevocation$(origin);
  }

  normalize(
    error: unknown,
    options: ApplicationErrorReportOptions
  ): ApplicationErrorDescriptor {
    const source = asRecord(error);
    const details = asRecord(source?.['details']);
    const code = normalizeTransportCode(source?.['code']);
    const reason = safeString(
      details?.['reason'] ?? source?.['reason']
    );
    const recommendedAction = safeString(
      details?.['recommendedAction'] ?? source?.['recommendedAction']
    );
    const fallbackMessage = safeMessage(
      options.fallbackMessage,
      'Não foi possível concluir a ação agora.'
    );
    const communityFeature = this.isCommunityFeature(options.feature);
    // Conserva decisões explícitas de domínio (acesso, moderação, termos).
    // Somente uma falha de transporte transitória durante offline usa o
    // feedback comum, inclusive quando Media informa fallback específico.
    const offlineTransport = isOfflineTransportFailure(
      error,
      this.networkStatus.isOnlineSnapshot(),
      !!reason || !!recommendedAction
    );
    const userMessage = offlineTransport
      ? OFFLINE_USER_MESSAGE
      :
      (reason ? safeString(options.reasonMessages?.[reason], 280) : null)
      ?? (communityFeature && reason
        ? safeString(resolveCommunityPublicErrorMessage(reason), 280)
        : null)
      ?? (reason
        ? safeString(COMMON_APPLICATION_ERROR_REASON_MESSAGES[reason], 280)
        : null)
      ?? (recommendedAction
        ? safeString(
            options.recommendedActionMessages?.[recommendedAction],
            280
          )
        : null)
      ?? (code ? safeString(options.codeMessages?.[code], 280) : null)
      ?? (code ? COMMON_CODE_MESSAGES[code] : null)
      ?? fallbackMessage;
    // Erros silenciosos/inline/page continuam sem toast duplicado.
    const declaredPresentation = this.resolvePresentation(
      code,
      reason,
      recommendedAction,
      options
    );
    const presentation = offlineTransport
      && declaredPresentation.surface !== 'none'
      && declaredPresentation.surface !== 'inline'
      && declaredPresentation.surface !== 'page'
      ? normalizeApplicationErrorPresentation({
          surface: 'snackbar',
          severity: 'warning',
        })
      : declaredPresentation;

    return {
      code,
      reason,
      recommendedAction,
      userMessage,
      retryable: offlineTransport || (code ? RETRYABLE_CODES.has(code) : false),
      presentation,
    };
  }

  report(
    error: unknown,
    options: ApplicationErrorReportOptions
  ): ApplicationErrorDescriptor {
    const normalized = this.normalize(error, options);
    let allowed = options.sessionOrigin === undefined;
    if (!allowed) {
      try {
        allowed = this.isCurrentSessionOrigin(options.sessionOrigin ?? null);
      } catch {
        // Escopo explícito não verificável: fail closed para a apresentação.
      }
    }
    const descriptor: ApplicationErrorDescriptor = allowed ? normalized : {
      ...normalized,
      presentation: { surface: 'none', severity: normalized.presentation.severity },
    };

    if (allowed) this.notify(descriptor);
    this.reportTechnicalError(error, descriptor, options);

    return descriptor;
  }

  private resolvePresentation(
    code: string | null,
    reason: string | null,
    recommendedAction: string | null,
    options: ApplicationErrorReportOptions
  ): ApplicationErrorPresentation {
    const communityPresentation =
      this.isCommunityFeature(options.feature) && reason
        ? resolveCommunityPublicErrorPresentation(reason)
        : null;
    const canonicalCommunityPresentation =
      communityPresentation?.surface === 'modal'
      || options.notification === undefined
        ? communityPresentation ?? undefined
        : undefined;
    const mappedPresentation = options.presentation
      ?? (reason ? options.reasonPresentations?.[reason] : undefined)
      ?? (recommendedAction
        ? options.recommendedActionPresentations?.[recommendedAction]
        : undefined)
      ?? (code ? options.codePresentations?.[code] : undefined)
      ?? canonicalCommunityPresentation
      ?? (reason
        ? COMMON_APPLICATION_ERROR_REASON_PRESENTATIONS[reason]
        : undefined)
      ?? (recommendedAction
        ? COMMON_APPLICATION_ERROR_RECOMMENDED_ACTION_PRESENTATIONS[
            recommendedAction
          ]
        : undefined)
      ?? (code ? COMMON_APPLICATION_ERROR_CODE_PRESENTATIONS[code] : undefined)
      ?? this.presentationFromLegacyNotification(options.notification);

    return normalizeApplicationErrorPresentation(mappedPresentation);
  }

  private isCommunityFeature(feature: string): boolean {
    return feature.trim().toLowerCase().startsWith('community');
  }

  private presentationFromLegacyNotification(
    notification: ApplicationErrorNotification | undefined
  ): ApplicationErrorPresentation {
    switch (notification) {
      case 'warning':
        return { surface: 'snackbar', severity: 'warning' };
      case 'info':
        return { surface: 'snackbar', severity: 'info' };
      case 'none':
        return { surface: 'none', severity: 'error' };
      case 'error':
      default:
        return DEFAULT_APPLICATION_ERROR_PRESENTATION;
    }
  }

  private notify(descriptor: ApplicationErrorDescriptor): void {
    try {
      const showApplicationError = this.notifier.showApplicationError;
      if (typeof showApplicationError === 'function') {
        showApplicationError.call(
          this.notifier,
          descriptor.userMessage,
          descriptor.presentation
        );
        return;
      }

      this.notifyLegacy(descriptor);
    } catch {
      // A observabilidade técnica abaixo continua independente do feedback visual.
    }
  }

  private notifyLegacy(descriptor: ApplicationErrorDescriptor): void {
    const { surface, severity } = descriptor.presentation;
    if (surface === 'none' || surface === 'inline' || surface === 'page') return;

    if (surface === 'modal') {
      this.notifier.showError(descriptor.userMessage);
      return;
    }

    switch (severity) {
      case 'warning':
        this.notifier.showWarning(descriptor.userMessage);
        return;
      case 'info':
        this.notifier.showInfo(descriptor.userMessage);
        return;
      case 'error':
      default:
        this.notifier.showError(descriptor.userMessage);
    }
  }

  private reportTechnicalError(
    original: unknown,
    descriptor: ApplicationErrorDescriptor,
    options: ApplicationErrorReportOptions
  ): void {
    try {
      const diagnostic = new Error(
        `Falha em ${options.feature}/${options.operation}.`
      ) as Error & {
        code?: string;
        reason?: string;
        recommendedAction?: string;
        original?: unknown;
        context?: Readonly<Record<string, unknown>>;
        skipUserNotification?: boolean;
        userFacingMessage?: string;
        userFacingSurface?: ApplicationErrorSurface;
      };

      diagnostic.name = 'ApplicationError';
      if (descriptor.code) diagnostic.code = descriptor.code;
      if (descriptor.reason) diagnostic.reason = descriptor.reason;
      if (descriptor.recommendedAction) {
        diagnostic.recommendedAction = descriptor.recommendedAction;
      }
      diagnostic.original = original;
      diagnostic.context = {
        feature: options.feature,
        operation: options.operation,
        ...(options.metadata ?? {}),
      };
      diagnostic.userFacingMessage = descriptor.userMessage;
      diagnostic.userFacingSurface = descriptor.presentation.surface;
      diagnostic.skipUserNotification = true;

      this.globalError.handleError(diagnostic);
    } catch {
      // Falha do pipeline de diagnóstico nunca deve interromper a UX.
    }
  }
}
