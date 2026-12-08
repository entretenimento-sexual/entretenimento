import { HttpErrorResponse } from '@angular/common/http';
import { Injector } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';

import { GlobalErrorHandlerService } from './global-error-handler.service';
import { ErrorNotificationService } from './error-notification.service';
import { NotificationSessionLifecycleService, type ErrorSessionOrigin } from './notification-session-lifecycle.service';
import { NetworkStatusService } from '../network/network-status.service';

describe('GlobalErrorHandlerService — diagnostic boundary', () => {
  const service = new GlobalErrorHandlerService(Injector.create({ providers: [] }));

  it.each(['skipUserNotification', 'silent'] as const)(
    'preserva diagnóstico para %s sem resolver dependências de apresentação', (flag) => {
      const injector = Injector.create({ providers: [] });
      const scoped = new GlobalErrorHandlerService(injector);
      const lookup = vi.spyOn(injector, 'get');
      const log = vi.spyOn(scoped as any, 'logError').mockImplementation(() => {});
      const external = vi.spyOn(scoped as any, 'sendToExternalLoggingService').mockImplementation(() => {});
      const error = Object.assign(new TypeError('private'), { [flag]: true });

      expect(() => scoped.handleError(error)).not.toThrow();
      expect(lookup).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledOnce();
      expect(log).toHaveBeenCalledWith(error);
      expect(external).toHaveBeenCalledOnce();
      expect(external).toHaveBeenCalledWith(error);
    }
  );

  it('falha fechado para origem não verificável sem perder diagnóstico', () => {
    const injector = Injector.create({ providers: [] });
    const scoped = new GlobalErrorHandlerService(injector);
    const lookup = vi.spyOn(injector, 'get');
    const log = vi.spyOn(scoped as any, 'logError').mockImplementation(() => {});
    const external = vi.spyOn(scoped as any, 'sendToExternalLoggingService').mockImplementation(() => {});
    const error = new TypeError('private');

    expect(() => scoped.handleError(error, null)).not.toThrow();
    expect(lookup).toHaveBeenCalledOnce();
    expect(lookup).toHaveBeenCalledWith(NotificationSessionLifecycleService);
    expect(log).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(error);
    expect(external).toHaveBeenCalledOnce();
    expect(external).toHaveBeenCalledWith(error);
  });

  it('mantém diagnóstico quando o snackbar falha', () => {
    const showError = vi.fn(() => { throw new Error('overlay unavailable'); });
    const scoped = new GlobalErrorHandlerService(Injector.create({ providers: [
      { provide: ErrorNotificationService, useValue: { showError } },
      { provide: NetworkStatusService, useValue: { isOnlineSnapshot: () => true } },
    ] }));
    const log = vi.spyOn(scoped as any, 'logError').mockImplementation(() => {});
    const external = vi.spyOn(scoped as any, 'sendToExternalLoggingService').mockImplementation(() => {});
    const error = new TypeError('private');

    expect(() => scoped.handleError(error)).not.toThrow();
    expect(showError).toHaveBeenCalledOnce();
    expect(showError).toHaveBeenCalledWith(
      'Ocorreu um problema na aplicação. Atualize a página e tente novamente.', 'TypeError'
    );
    expect(log).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(error);
    expect(external).toHaveBeenCalledOnce();
    expect(external).toHaveBeenCalledWith(error);
  });

  it('mantém diagnóstico quando a formatação não consegue acessar a rede', () => {
    const showError = vi.fn();
    const scoped = new GlobalErrorHandlerService(Injector.create({ providers: [
      { provide: ErrorNotificationService, useValue: { showError } },
    ] }));
    const log = vi.spyOn(scoped as any, 'logError').mockImplementation(() => {});
    const external = vi.spyOn(scoped as any, 'sendToExternalLoggingService').mockImplementation(() => {});
    const error = new TypeError('private');

    expect(() => scoped.handleError(error)).not.toThrow();
    expect(showError).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(error);
    expect(external).toHaveBeenCalledOnce();
    expect(external).toHaveBeenCalledWith(error);
  });

  it('isola falhas de diagnóstico local e monitoramento sem perder feedback válido', () => {
    const showError = vi.fn();
    const scoped = new GlobalErrorHandlerService(Injector.create({ providers: [
      { provide: ErrorNotificationService, useValue: { showError } },
      { provide: NetworkStatusService, useValue: { isOnlineSnapshot: () => true } },
    ] }));
    const log = vi.spyOn(scoped as any, 'logError').mockImplementation(() => { throw new Error('log'); });
    const external = vi.spyOn(scoped as any, 'sendToExternalLoggingService').mockImplementation(() => { throw new Error('monitoring'); });
    const error = new TypeError('private');

    expect(() => scoped.handleError(error)).not.toThrow();
    expect(log).toHaveBeenCalledOnce();
    expect(log).toHaveBeenCalledWith(error);
    expect(showError).toHaveBeenCalledOnce();
    expect(showError).toHaveBeenCalledWith(
      'Ocorreu um problema na aplicação. Atualize a página e tente novamente.', 'TypeError'
    );
    expect(external).toHaveBeenCalledOnce();
    expect(external).toHaveBeenCalledWith(error);
  });

  it('suprime feedback global de origem obsoleta sem perder diagnóstico', () => {
    const showError = vi.fn();
    const isCurrentOrigin = vi.fn(() => false);
    const scoped = new GlobalErrorHandlerService(Injector.create({ providers: [
      { provide: ErrorNotificationService, useValue: { showError } },
      { provide: NetworkStatusService, useValue: { isOnlineSnapshot: () => true } },
      { provide: NotificationSessionLifecycleService, useValue: { isCurrentOrigin } },
    ] }));
    const log = vi.spyOn(scoped as any, 'logError').mockImplementation(() => {});
    const external = vi.spyOn(scoped as any, 'sendToExternalLoggingService').mockImplementation(() => {});
    const error = new Error('late');
    const origin = Object.freeze({}) as ErrorSessionOrigin;
    scoped.handleError(error, origin);
    expect(showError).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(error);
    expect(external).toHaveBeenCalledWith(error);
    isCurrentOrigin.mockReturnValue(true);
    scoped.handleError(error, origin);
    expect(showError).toHaveBeenCalledOnce();
  });

  it('não exporta URL, texto HTTP, payload ou contexto livre', () => {
    const failure = Object.assign(new HttpErrorResponse({
      status: 503,
      statusText: 'secret-status',
      url: 'https://example.test/users/private-id?token=secret-token',
      error: { message: 'private@example.test' },
    }), {
      code: 'functions/unavailable',
      context: { feature: 'private-feature', operation: 'private-operation' },
    });

    expect(service['sanitizeError'](failure)).toEqual({
      name: 'HttpErrorResponse', message: 'HTTP transport failure',
      code: 'unavailable', status: 503,
    });
  });

  it('preserva a categoria técnica sem propagar mensagem ou código desconhecido', () => {
    const failure = Object.assign(new TypeError('secret-token'), {
      name: 'private-user-id', code: 'private-code',
    });
    expect(service['sanitizeError'](failure)).toEqual({
      name: 'TypeError', message: 'Application failure',
    });
  });

  it('reconstrói o evento externo sem escopo, URL, breadcrumbs, stack ou texto livre', () => {
    const event = {
      event_id: 'a'.repeat(32),
      message: 'secret-message',
      request: { url: 'https://private.test/path?token=secret-token' },
      user: { id: 'secret-user' },
      breadcrumbs: [{ message: 'secret-chat' }],
      exception: { values: [{ value: 'secret-stack' }] },
      contexts: { private: { detail: 'secret-context' } },
      tags: { secret: 'secret-tag' },
      extra: {
        sanitized: { name: 'TypeError', message: 'secret-original', code: 'unavailable',
          status: 503, token: 'secret-extra' },
        payload: 'secret-payload',
      },
    };
    const result = service['buildExternalErrorEvent'](event);
    expect(result).toMatchObject({
      event_id: 'a'.repeat(32),
      message: '[TypeError] Application failure',
      extra: { sanitized: { name: 'TypeError', message: 'Application failure', code: 'unavailable' } },
      fingerprint: ['TypeError', 'unavailable', 'no-status'],
    });
    expect(JSON.stringify(result)).not.toContain('secret');
    expect(result).toHaveProperty('type', undefined);
    expect(result?.extra.sanitized.status).toBeUndefined();
    expect(service['buildExternalErrorEvent']({ extra: { sanitized: { name: 'private-name' } } })).toBeNull();
    expect(service['buildExternalErrorEvent']({})).toBeNull();
  });

  it('mantém somente código e status conhecidos no canal técnico do notifier', () => {
    const error = Object.assign(new Error('secret-message'), {
      details: 'secret-detail', original: new Error('secret-original'), code: 'functions/unavailable',
    });
    expect(service['extractDetails'](error)).toBe('unavailable');
    expect(service['extractDetails'](new Error('secret-message'))).toBe('Error');
  });

  it('preserva código canônico reconhecido sem exportar o erro original', () => {
    const failure = Object.assign(new Error('private@example.test'), {
      name: 'ApplicationError', code: 'firestore/permission-denied',
      original: new Error('secret-token'),
    });
    expect(service['sanitizeError'](failure)).toEqual({
      name: 'ApplicationError', message: 'Application failure',
      code: 'permission-denied',
    });
  });
});
