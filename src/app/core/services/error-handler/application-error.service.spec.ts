// src/app/core/services/error-handler/application-error.service.spec.ts
// -----------------------------------------------------------------------------
// APPLICATION ERROR SERVICE - CONTRACT TESTS
// -----------------------------------------------------------------------------

import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ApplicationErrorService } from './application-error.service';
import { NotificationSessionLifecycleService, type ErrorSessionOrigin } from './notification-session-lifecycle.service';
import { ErrorNotificationService } from './error-notification.service';
import { GlobalErrorHandlerService } from './global-error-handler.service';
import { NetworkStatusService } from '../network/network-status.service';
import { OFFLINE_USER_MESSAGE } from '../network/network-user-feedback.policy';

describe('ApplicationErrorService', () => {
  const notifier = {
    showApplicationError: vi.fn(),
  };
  const globalError = {
    handleError: vi.fn(),
  };

  const origin = Object.freeze({}) as ErrorSessionOrigin;
  const scope = { captureSessionOrigin: vi.fn(() => origin), isCurrentOrigin: vi.fn() };
  let service: ApplicationErrorService;
  let online = true;

  beforeEach(() => {
    vi.clearAllMocks();
    online = true;
    scope.isCurrentOrigin.mockReturnValue(true);

    TestBed.configureTestingModule({
      providers: [
        ApplicationErrorService,
        { provide: NotificationSessionLifecycleService, useValue: scope },
        { provide: ErrorNotificationService, useValue: notifier },
        { provide: GlobalErrorHandlerService, useValue: globalError },
        { provide: NetworkStatusService, useValue: { isOnlineSnapshot: () => online } },
      ],
    });

    service = TestBed.inject(ApplicationErrorService);
  });

  it('preserva recuperabilidade operacional e apresentação silenciosa online e offline', () => {
    const options = { feature: 'friendship', operation: 'read', fallbackMessage: 'Falha.' };
    for (const connected of [true, false]) {
      online = connected;
      const descriptor = service.report({
        code: 'functions/unavailable',
        details: { reason: 'pending-read-admission-draining', retryAfterMs: 735000 },
      }, options);
      expect(descriptor.retryable).toBe(true);
      expect(descriptor.presentation.surface).toBe('none');
    }
  });

  it('preserva diagnóstico sem apresentação para origem obsoleta ou ausente', () => {
    const captured = service.captureSessionOrigin();
    scope.isCurrentOrigin.mockReturnValue(false);
    const options = { feature: 'chat', operation: 'send', fallbackMessage: 'Falha.' };
    const stale = service.report(new Error('old'), { ...options, sessionOrigin: captured });
    const unavailable = service.report(new Error('missing'), { ...options, sessionOrigin: null });
    expect(stale.presentation.surface).toBe('none');
    expect(unavailable.presentation.surface).toBe('none');
    expect(notifier.showApplicationError).not.toHaveBeenCalled();
    expect(globalError.handleError).toHaveBeenCalledTimes(2);
    const diagnostic = globalError.handleError.mock.calls[0][0];
    expect(diagnostic.skipUserNotification).toBe(true);
    expect(diagnostic.context).not.toHaveProperty('sessionOrigin');
  });

  it('preserva feedback de origem válida e o contrato legado sem origem', () => {
    const options = { feature: 'chat', operation: 'send', fallbackMessage: 'Falha.' };
    service.report(new Error('active'), { ...options, sessionOrigin: service.captureSessionOrigin() });
    expect(scope.isCurrentOrigin).toHaveBeenCalledWith(origin);
    service.report(new Error('public'), options);
    expect(scope.isCurrentOrigin).toHaveBeenCalledTimes(1);
    expect(notifier.showApplicationError).toHaveBeenCalledTimes(2);
    expect(globalError.handleError).toHaveBeenCalledTimes(2);
  });

  it('normaliza código de Functions e prioriza reason de domínio conhecido', () => {
    const descriptor = service.report(
      {
        code: 'functions/resource-exhausted',
        message: 'backend internal detail that must not reach the UI',
        details: {
          reason: 'community_feed_rate_limited',
          recommendedAction: 'wait',
        },
      },
      {
        feature: 'community',
        operation: 'createPost',
        fallbackMessage: 'Não foi possível enviar a mensagem agora.',
        reasonMessages: {
          community_feed_rate_limited:
            'Você atingiu o limite temporário de mensagens. Tente mais tarde.',
        },
      }
    );

    expect(descriptor).toEqual({
      code: 'resource-exhausted',
      reason: 'community_feed_rate_limited',
      recommendedAction: 'wait',
      userMessage:
        'Você atingiu o limite temporário de mensagens. Tente mais tarde.',
      retryable: true,
      presentation: {
        surface: 'snackbar',
        severity: 'info',
      },
    });
    expect(notifier.showApplicationError).toHaveBeenCalledWith(
      'Você atingiu o limite temporário de mensagens. Tente mais tarde.',
      {
        surface: 'snackbar',
        severity: 'info',
      }
    );
    expect(notifier.showApplicationError.mock.calls[0]?.[0]).not.toContain(
      'backend internal'
    );
  });

  it('aplica presentation canônica bloqueante de Comunidades sem mapa local', () => {
    const descriptor = service.normalize(
      {
        code: 'functions/failed-precondition',
        details: { reason: 'membership_status_invalid' },
      },
      {
        feature: 'community-membership',
        operation: 'join',
        fallbackMessage: 'Não foi possível alterar a participação.',
      }
    );

    expect(descriptor.userMessage).toContain('participação');
    expect(descriptor.presentation).toMatchObject({
      surface: 'modal',
      severity: 'warning',
      title: 'Participação inconsistente',
    });
  });

  it('mantém rate limit de Comunidades como snackbar', () => {
    const descriptor = service.normalize(
      {
        code: 'functions/resource-exhausted',
        details: { reason: 'community_feed_rate_limited' },
      },
      {
        feature: 'community-feed',
        operation: 'createPost',
        fallbackMessage: 'Não foi possível publicar.',
      }
    );

    expect(descriptor.presentation).toEqual({
      surface: 'snackbar',
      severity: 'info',
    });
  });

  it('prioriza recommendedAction conhecida quando não há reason mapeado', () => {
    const descriptor = service.normalize(
      {
        code: 'functions/permission-denied',
        details: {
          recommendedAction: 'upgrade_subscription',
        },
      },
      {
        feature: 'community',
        operation: 'createPost',
        fallbackMessage: 'Não foi possível publicar agora.',
        codeMessages: {
          'permission-denied':
            'Sua conta não pode publicar neste espaço agora.',
        },
        recommendedActionMessages: {
          upgrade_subscription:
            'Seu plano atual não permite publicar neste espaço.',
        },
      }
    );

    expect(descriptor.userMessage).toBe(
      'Seu plano atual não permite publicar neste espaço.'
    );
    expect(descriptor.recommendedAction).toBe('upgrade_subscription');
  });

  it('resolve apresentação por reason antes de fallback legado', () => {
    const descriptor = service.normalize(
      {
        code: 'functions/failed-precondition',
        details: { reason: 'recent-authentication-required' },
      },
      {
        feature: 'community',
        operation: 'updateSettings',
        fallbackMessage: 'Não foi possível salvar.',
        notification: 'warning',
        reasonPresentations: {
          'recent-authentication-required': {
            surface: 'modal',
            severity: 'warning',
            title: 'Confirme sua identidade',
          },
        },
      }
    );

    expect(descriptor.presentation).toEqual({
      surface: 'modal',
      severity: 'warning',
      title: 'Confirme sua identidade',
    });
  });

  it('resolve reason canônico de Comunidade Oficial sem expor detalhe técnico', () => {
    const descriptor = service.normalize(
      {
        code: 'functions/failed-precondition',
        message: 'internal KYB detail',
        details: { reason: 'official_claim_verification_inactive' },
      },
      {
        feature: 'community',
        operation: 'submitCommunityOfficialClaim',
        fallbackMessage: 'Não foi possível enviar a solicitação.',
      }
    );

    expect(descriptor.userMessage).toBe(
      'A verificação usada para comprovar este vínculo está inativa ou vencida.'
    );
    expect(descriptor.userMessage).not.toContain('internal');
    expect(descriptor.presentation).toEqual({
      surface: 'modal',
      severity: 'warning',
      title: 'Verificação inativa',
      detail:
        'Regularize a verificação do vínculo antes de reenviar a solicitação.',
      dismissLabel: 'Entendi',
    });
  });

  it('centraliza bloqueio de revalidação da representação da Organização', () => {
    const descriptor = service.normalize(
      {
        code: 'functions/failed-precondition',
        details: {
          reason: 'official_claim_evidence_organization_authority_mismatch',
        },
      },
      {
        feature: 'community',
        operation: 'reviewCommunityOfficialClaim',
        fallbackMessage: 'Não foi possível revisar o vínculo.',
      }
    );

    expect(descriptor.userMessage).toBe(
      'A representação autorizada da Organização não pôde ser revalidada.'
    );
    expect(descriptor.presentation).toMatchObject({
      surface: 'modal',
      severity: 'warning',
      title: 'Representação não confirmada',
    });
  });

  it('remove rota externa de uma apresentação acionável', () => {
    const descriptor = service.normalize(
      { code: 'functions/permission-denied' },
      {
        feature: 'community',
        operation: 'updateSettings',
        fallbackMessage: 'Não foi possível salvar.',
        presentation: {
          surface: 'modal',
          severity: 'info',
          primaryAction: {
            label: 'Continuar',
            route: 'https://example.com/fora',
          },
        },
      }
    );

    expect(descriptor.presentation.primaryAction).toEqual({
      label: 'Continuar',
    });
  });

  it('centraliza incompatibilidade de admissão sem retry automático ou detalhe técnico', () => {
    const descriptor = service.report(
      { code: 'functions/failed-precondition', message: 'internal',
        details: { reason: 'pending-read-admission-upgrade-required', minimumAdmissionVersion: 2 } },
      { feature: 'friendship', operation: 'pendingRead', fallbackMessage: 'Falha.' }
    );
    expect(descriptor).toMatchObject({
      userMessage: 'Atualize a página para continuar consultando solicitações.',
      retryable: false, presentation: { surface: 'modal', severity: 'warning', primaryAction: { label: 'Atualizar agora', reload: true } },
    });
    expect(notifier.showApplicationError).toHaveBeenCalledTimes(1);
    expect(globalError.handleError).toHaveBeenCalledTimes(1);
    expect(globalError.handleError.mock.calls[0]?.[0]).toMatchObject({ skipUserNotification: true });
  });

  it('mantém indisponibilidade de transição recuperável e sem toast repetitivo', () => {
    const descriptor = service.report(
      { code: 'functions/unavailable', message: 'internal',
        details: { reason: 'pending-read-admission-draining', retryAfterMs: 1000 } },
      { feature: 'friendship', operation: 'pendingRead', fallbackMessage: 'Falha.' }
    );
    expect(descriptor).toMatchObject({
      userMessage: 'As consultas de solicitações estão temporariamente indisponíveis durante uma atualização.',
      retryable: true, presentation: { surface: 'none', severity: 'info' },
    });
    expect(notifier.showApplicationError).toHaveBeenCalledTimes(1);
    expect(globalError.handleError).toHaveBeenCalledTimes(1);
  });

  it('usa mensagem canônica para indisponibilidade transitória', () => {

    const descriptor = service.normalize(
      { code: 'functions/unavailable' },
      {
        feature: 'community',
        operation: 'loadPage',
        fallbackMessage: 'Não foi possível carregar o Mural.',
      }
    );

    expect(descriptor.userMessage).toBe(
      'O serviço está temporariamente indisponível. Tente novamente em instantes.'
    );
    expect(descriptor.retryable).toBe(true);
  });

  it('mantém fallback contextual para erro sem código reconhecido', () => {
    const descriptor = service.normalize(
      new Error('detalhe técnico'),
      {
        feature: 'community',
        operation: 'loadPage',
        fallbackMessage: 'Não foi possível carregar o mural da Comunidade agora.',
      }
    );

    expect(descriptor.userMessage).toBe(
      'Não foi possível carregar o mural da Comunidade agora.'
    );
    expect(descriptor.code).toBeNull();
    expect(descriptor.retryable).toBe(false);
  });

  it('preserva feedback warning legado sem duplicar pelo global handler', () => {
    service.report(
      { code: 'functions/not-found' },
      {
        feature: 'community',
        operation: 'navigateReference',
        fallbackMessage: 'A publicação original não está disponível.',
        notification: 'warning',
        codeMessages: {
          'not-found': 'A publicação original não está disponível neste momento.',
        },
        metadata: { view: 'feed' },
      }
    );

    expect(notifier.showApplicationError).toHaveBeenCalledWith(
      'A publicação original não está disponível neste momento.',
      {
        surface: 'snackbar',
        severity: 'warning',
      }
    );
    expect(globalError.handleError).toHaveBeenCalledTimes(1);

    const diagnostic = globalError.handleError.mock.calls[0]?.[0] as Error & {
      context?: Record<string, unknown>;
      skipUserNotification?: boolean;
      userFacingSurface?: string;
    };
    expect(diagnostic.skipUserNotification).toBe(true);
    expect(diagnostic.userFacingSurface).toBe('snackbar');
    expect(diagnostic.context).toMatchObject({
      feature: 'community',
      operation: 'navigateReference',
      view: 'feed',
    });
  });

  it('preserva diagnóstico silencioso para streams realtime', () => {
    const descriptor = service.report(
      { code: 'functions/unavailable' },
      {
        feature: 'community',
        operation: 'watchRealtime',
        fallbackMessage: 'Atualizações em tempo real indisponíveis.',
        notification: 'none',
      }
    );

    expect(descriptor.presentation).toEqual({
      surface: 'none',
      severity: 'error',
    });
    expect(notifier.showApplicationError).toHaveBeenCalledWith(
      'O serviço está temporariamente indisponível. Tente novamente em instantes.',
      {
        surface: 'none',
        severity: 'error',
      }
    );
    expect(globalError.handleError).toHaveBeenCalledTimes(1);
  });
  it('prioriza conectividade canônica em falha transitória de vídeo offline', () => {
    online = false;
    const descriptor = service.report(
      { code: 'functions/unavailable', message: 'internal video worker detail' },
      {
        feature: 'media',
        operation: 'video.library.load',
        fallbackMessage: 'Não foi possível carregar seus vídeos agora.',
        codeMessages: { unavailable: 'Serviço de vídeo indisponível.' },
      }
    );
    expect(descriptor.userMessage).toBe(OFFLINE_USER_MESSAGE);
    expect(descriptor.retryable).toBe(true);
    expect(descriptor.presentation).toEqual({
      surface: 'snackbar', severity: 'warning',
    });
    expect(notifier.showApplicationError).toHaveBeenCalledTimes(1);
    expect(notifier.showApplicationError).toHaveBeenCalledWith(
      OFFLINE_USER_MESSAGE,
      { surface: 'snackbar', severity: 'warning' }
    );
    expect(globalError.handleError).toHaveBeenCalledTimes(1);
    expect(globalError.handleError.mock.calls[0]?.[0]).toMatchObject({
      skipUserNotification: true,
      code: 'unavailable',
      context: { feature: 'media', operation: 'video.library.load' },
    });
  });

  it('não oculta reason de suspensão, autorização ou domínio quando offline', () => {
    online = false;
    const descriptor = service.normalize(
      {
        code: 'functions/unavailable',
        details: { reason: 'ACCOUNT_UNAVAILABLE' },
      },
      {
        feature: 'media',
        operation: 'video.access',
        fallbackMessage: 'Falha na mídia.',
        reasonMessages: {
          ACCOUNT_UNAVAILABLE: 'A conta está temporariamente indisponível.',
        },
      }
    );
    expect(descriptor.userMessage).toBe(
      'A conta está temporariamente indisponível.'
    );
    expect(descriptor.userMessage).not.toBe(OFFLINE_USER_MESSAGE);
  });

  it('conserva motivo específico de vídeo quando há rede', () => {
    const descriptor = service.normalize(
      { code: 'functions/unavailable' },
      {
        feature: 'media',
        operation: 'video.upload',
        fallbackMessage: 'Falha no upload do vídeo.',
        codeMessages: { unavailable: 'O serviço de vídeo está indisponível.' },
      }
    );
    expect(descriptor.userMessage).toBe(
      'O serviço de vídeo está indisponível.'
    );
  });

  it('não transforma erros de permissão em erro de internet offline', () => {
    online = false;
    const descriptor = service.normalize(
      { code: 'functions/permission-denied' },
      {
        feature: 'media',
        operation: 'video.delete',
        fallbackMessage: 'Não foi possível excluir o vídeo.',
      }
    );
    expect(descriptor.userMessage).toBe(
      'Sua conta não tem permissão para realizar esta ação.'
    );
  });

  it('respeita feedback silencioso offline e mantém diagnóstico único', () => {
    online = false;
    service.report(
      { code: 'functions/unavailable' },
      {
        feature: 'media',
        operation: 'video.feed.listen',
        fallbackMessage: 'Atualizações indisponíveis.',
        notification: 'none',
      }
    );
    expect(notifier.showApplicationError).toHaveBeenCalledWith(
      OFFLINE_USER_MESSAGE, { surface: 'none', severity: 'error' }
    );
    expect(globalError.handleError).toHaveBeenCalledTimes(1);
  });

  it('reconhece falha sem código por transporte HTTP offline', () => {
    online = false;
    const descriptor = service.normalize(
      { status: 0 },
      {
        feature: 'media',
        operation: 'video.upload',
        fallbackMessage: 'Não foi possível enviar o vídeo.',
      }
    );
    expect(descriptor.userMessage).toBe(OFFLINE_USER_MESSAGE);
    expect(descriptor.retryable).toBe(true);
  });

});
