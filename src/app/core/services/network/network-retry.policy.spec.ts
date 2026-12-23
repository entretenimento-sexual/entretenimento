import { HttpErrorResponse } from '@angular/common/http';
import { concat, firstValueFrom, defer, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  isTransientNetworkError,
  retryIdempotentRead,
} from './network-retry.policy';

describe('network-retry.policy', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('classifica erros transitórios conhecidos', () => {
    expect(isTransientNetworkError({ code: 'functions/unavailable' })).toBe(true);
    expect(isTransientNetworkError({ code: 'auth/network-request-failed' })).toBe(true);
    expect(isTransientNetworkError(new HttpErrorResponse({ status: 503 }))).toBe(true);
    expect(isTransientNetworkError(new Error('failed to fetch'))).toBe(true);
  });

  it('não classifica falhas permanentes como transitórias', () => {
    expect(isTransientNetworkError({ code: 'permission-denied' })).toBe(false);
    expect(isTransientNetworkError(new HttpErrorResponse({ status: 403 }))).toBe(false);
    expect(isTransientNetworkError(new Error('payload inválido'))).toBe(false);
  });

  it('não repete indisponibilidade operacional mesmo com prazo informado', async () => {
    for (const details of [
      { reason: 'pending-read-admission-draining' },
      { reason: 'pending-read-admission-draining', retryAfterMs: 735000 },
      { reason: 'pending-read-admission-upgrade-required' },
    ]) {
      const failure = { code: 'functions/unavailable', details };
      const read = vi.fn(() => throwError(() => failure));
      expect(isTransientNetworkError(failure)).toBe(false);
      await expect(firstValueFrom(defer(read).pipe(retryIdempotentRead()))).rejects.toBe(failure);
      expect(read).toHaveBeenCalledTimes(1);
    }
  });

  it('repete uma leitura transitória até o limite e conclui', async () => {
    let attempts = 0;
    const resultPromise = firstValueFrom(
      defer(() => {
        attempts += 1;
        return attempts < 3
          ? throwError(() => ({ code: 'functions/unavailable' }))
          : of('ok');
      }).pipe(
        retryIdempotentRead({
          maximumRetries: 2,
          baseDelayMs: 100,
          maximumDelayMs: 200,
          isOnline: () => true,
        })
      )
    );

    await vi.advanceTimersByTimeAsync(300);

    await expect(resultPromise).resolves.toBe('ok');
    expect(attempts).toBe(3);
  });

  it('não repete quando o browser está offline', async () => {
    let attempts = 0;
    const resultPromise = firstValueFrom(
      defer(() => {
        attempts += 1;
        return throwError(() => ({ code: 'functions/unavailable' }));
      }).pipe(
        retryIdempotentRead({
          maximumRetries: 2,
          baseDelayMs: 100,
          isOnline: () => false,
        })
      )
    );

    await expect(resultPromise).rejects.toEqual({
      code: 'functions/unavailable',
    });
    expect(attempts).toBe(1);
  });

  it('não inicia outra leitura se a conexão cair durante o intervalo de retry', async () => {
    let attempts = 0;
    let online = true;
    const failure = { code: 'functions/unavailable' };
    const resultPromise = firstValueFrom(
      defer(() => {
        attempts += 1;
        return throwError(() => failure);
      }).pipe(
        retryIdempotentRead({
          maximumRetries: 2,
          baseDelayMs: 100,
          isOnline: () => online,
        })
      )
    );
    const assertion = expect(resultPromise).rejects.toBe(failure);

    await vi.advanceTimersByTimeAsync(50);
    online = false;
    await vi.advanceTimersByTimeAsync(50);

    await assertion;
    expect(attempts).toBe(1);
  });

  it('limita o total de retries mesmo quando a leitura emite antes de falhar', async () => {
    let attempts = 0;
    const failure = { code: 'functions/unavailable' };
    const values: string[] = [];
    const errors: unknown[] = [];
    const subscription = defer(() => {
      attempts += 1;
      return concat(of('partial'), throwError(() => failure));
    }).pipe(
      retryIdempotentRead({
        maximumRetries: 2,
        baseDelayMs: 100,
        maximumDelayMs: 200,
      })
    ).subscribe({
      next: (value) => values.push(value),
      error: (error) => errors.push(error),
    });

    try {
      await vi.advanceTimersByTimeAsync(300);
      expect(attempts).toBe(3);
      expect(values).toEqual(['partial', 'partial', 'partial']);
      expect(errors).toEqual([failure]);
      expect(subscription.closed).toBe(true);
    } finally {
      subscription.unsubscribe();
    }
  });

  it('cancela o retry pendente quando o consumidor encerra a inscrição', async () => {
    let attempts = 0;
    const subscription = defer(() => {
      attempts += 1;
      return throwError(() => ({ code: 'functions/unavailable' }));
    }).pipe(
      retryIdempotentRead({ maximumRetries: 2, baseDelayMs: 100 })
    ).subscribe({ error: () => undefined });

    subscription.unsubscribe();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(attempts).toBe(1);
  });

  it('não repete falhas permanentes', async () => {
    let attempts = 0;
    const resultPromise = firstValueFrom(
      defer(() => {
        attempts += 1;
        return throwError(() => ({ code: 'permission-denied' }));
      }).pipe(
        retryIdempotentRead({
          maximumRetries: 2,
          baseDelayMs: 100,
          isOnline: () => true,
        })
      )
    );

    await expect(resultPromise).rejects.toEqual({ code: 'permission-denied' });
    expect(attempts).toBe(1);
  });
});
