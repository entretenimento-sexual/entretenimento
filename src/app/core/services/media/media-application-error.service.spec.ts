import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';

import { ApplicationErrorService, type ApplicationErrorReportOptions } from 'src/app/core/services/error-handler/application-error.service';
import type { ErrorSessionOrigin } from 'src/app/core/services/error-handler/notification-session-lifecycle.service';

import { MediaApplicationErrorService } from './media-application-error.service';
import {
  MEDIA_ERROR_CODE_MESSAGES,
  MEDIA_ERROR_CODE_PRESENTATIONS,
  MEDIA_ERROR_MESSAGES,
  MEDIA_ERROR_PRESENTATIONS,
} from './media-error.catalog';

describe('MediaApplicationErrorService', () => {
  function configure() {
    const descriptor = {
      code: null,
      reason: null,
      recommendedAction: null,
      userMessage: 'teste',
      retryable: false,
      presentation: {
        surface: 'snackbar' as const,
        severity: 'error' as const,
      },
    };
    const origin = Object.freeze({}) as ErrorSessionOrigin;
    const applicationErrorMock = {
      report: vi.fn((_error: unknown, _options: ApplicationErrorReportOptions) => descriptor),
      captureSessionOrigin: vi.fn(() => origin),
      isCurrentSessionOrigin: vi.fn((candidate: ErrorSessionOrigin | null) => candidate === origin),
    };

    TestBed.configureTestingModule({
      providers: [
        MediaApplicationErrorService,
        {
          provide: ApplicationErrorService,
          useValue: applicationErrorMock,
        },
      ],
    });

    return {
      service: TestBed.inject(MediaApplicationErrorService),
      applicationErrorMock,
      descriptor,
      origin,
    };
  }

  it('entrega os catálogos canônicos de Media à fronteira global', () => {
    const { service, applicationErrorMock } = configure();

    service.report(
      { code: 'functions/unavailable' },
      {
        operation: 'photo.load',
        reasonHint: 'media_discovery_load_failed',
      }
    );

    expect(applicationErrorMock.report).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        feature: 'media',
        codeMessages: MEDIA_ERROR_CODE_MESSAGES,
        codePresentations: MEDIA_ERROR_CODE_PRESENTATIONS,
        reasonMessages: MEDIA_ERROR_MESSAGES,
        reasonPresentations: MEDIA_ERROR_PRESENTATIONS,
      })
    );
  });

  it('preserva presentation de código de transporte conhecido acima do reasonHint', () => {
    const { service, applicationErrorMock } = configure();

    service.report(
      { code: 'functions/unauthenticated' },
      {
        operation: 'photo.upload',
        reasonHint: 'photo_upload_failed',
      }
    );

    expect(applicationErrorMock.report).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        presentation: undefined,
        fallbackMessage: MEDIA_ERROR_MESSAGES.photo_upload_failed,
      })
    );
  });

  it('usa presentation do reason canônico real acima do código de transporte', () => {
    const { service, applicationErrorMock } = configure();

    service.report(
      {
        code: 'functions/unavailable',
        details: { reason: 'ACCOUNT_UNAVAILABLE' },
      },
      {
        operation: 'photo.load',
        reasonHint: 'media_discovery_load_failed',
      }
    );

    expect(applicationErrorMock.report).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        presentation: undefined,
        fallbackMessage: MEDIA_ERROR_MESSAGES.ACCOUNT_UNAVAILABLE,
      })
    );
  });

  it('usa presentation do reasonHint quando não há reason nem code conhecidos', () => {
    const { service, applicationErrorMock } = configure();

    service.report(
      new Error('falha local'),
      {
        operation: 'photoEditor.launch',
        reasonHint: 'photo_editor_failed',
      }
    );

    expect(applicationErrorMock.report).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        presentation: MEDIA_ERROR_PRESENTATIONS.photo_editor_failed,
        fallbackMessage: MEDIA_ERROR_MESSAGES.photo_editor_failed,
      })
    );
  });

  it('delega captura e validação da origem à autoridade canônica', () => {
    const { service, applicationErrorMock, origin } = configure();
    expect(service.captureSessionOrigin()).toBe(origin);
    expect(service.isCurrentSessionOrigin(origin)).toBe(true);
    expect(service.isCurrentSessionOrigin(null)).toBe(false);
    expect(applicationErrorMock.captureSessionOrigin).toHaveBeenCalledTimes(1);
    expect(applicationErrorMock.isCurrentSessionOrigin).toHaveBeenCalledWith(null);
  });

  it('encaminha origem explícita sem capturá-la novamente ou incluí-la em metadata', () => {
    const { service, applicationErrorMock, origin } = configure();
    service.report(new Error('falha'), { operation: 'photo.upload', sessionOrigin: origin });
    expect(applicationErrorMock.report).toHaveBeenCalledWith(
      expect.anything(), expect.objectContaining({ sessionOrigin: origin })
    );
    expect(applicationErrorMock.report.mock.calls.length).toBe(1);
    expect(applicationErrorMock.report.mock.calls[0][1].metadata).not.toHaveProperty('sessionOrigin');
    expect(applicationErrorMock.captureSessionOrigin).not.toHaveBeenCalled();
  });

  it('distingue origem indisponível explícita de chamada pública legada', () => {
    const { service, applicationErrorMock } = configure();
    service.reportReason('photo_upload_failed', { operation: 'photo.upload', sessionOrigin: null });
    expect(applicationErrorMock.report).toHaveBeenLastCalledWith(
      expect.anything(), expect.objectContaining({ sessionOrigin: null })
    );
    service.reportReason('photo_upload_failed', { operation: 'legacy' });
    expect(applicationErrorMock.report.mock.lastCall?.[1]).not.toHaveProperty('sessionOrigin');
  });

  it('preserva origem nos atalhos silenciosos sem alterar sua apresentação', () => {
    const { service, applicationErrorMock, origin } = configure();
    service.reportSilently(new Error('falha'), 'photo.upload', undefined, undefined, undefined, origin);
    expect(applicationErrorMock.report).toHaveBeenLastCalledWith(
      expect.anything(), expect.objectContaining({
        sessionOrigin: origin, presentation: { surface: 'none', severity: 'error' }
      })
    );
    service.reportReasonSilently('photo_upload_failed', 'photo.upload', undefined, null);
    expect(applicationErrorMock.report).toHaveBeenLastCalledWith(
      expect.anything(), expect.objectContaining({
        sessionOrigin: null, presentation: { surface: 'none', severity: 'error' }
      })
    );
  });

  it('mantém reportSilently sem feedback global mesmo com reason conhecido', () => {
    const { service, applicationErrorMock } = configure();

    service.reportSilently(
      { reason: 'photo_delete_failed' },
      'photoStorage.deleteOwnedPrivatePhoto',
      undefined,
      { scope: 'PhotoStorageLifecycleService' },
      'photo_delete_failed'
    );

    expect(applicationErrorMock.report).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        presentation: { surface: 'none', severity: 'error' },
      })
    );
  });
});
