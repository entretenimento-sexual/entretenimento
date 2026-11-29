import { HttpErrorResponse } from '@angular/common/http';
import { Injector } from '@angular/core';
import { describe, expect, it } from 'vitest';

import { GlobalErrorHandlerService } from './global-error-handler.service';

describe('GlobalErrorHandlerService — diagnostic boundary', () => {
  const service = new GlobalErrorHandlerService(Injector.create({ providers: [] }));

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
