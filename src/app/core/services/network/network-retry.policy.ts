// src/app/core/services/network/network-retry.policy.ts
// -----------------------------------------------------------------------------
// IDEMPOTENT NETWORK READ RETRY POLICY
// -----------------------------------------------------------------------------
// Retry limitado somente para leituras idempotentes e erros transitórios.
// Escritas e comandos não devem usar esta política automaticamente.
// -----------------------------------------------------------------------------
import { HttpErrorResponse } from '@angular/common/http';
import {
  MonoTypeOperatorFunction,
  of,
  throwError,
  timer,
} from 'rxjs';
import { mergeMap, retry } from 'rxjs/operators';

const TRANSIENT_CODES = new Set([
  'auth/network-request-failed',
  'deadline-exceeded',
  'firestore/unavailable',
  'functions/deadline-exceeded',
  'functions/unavailable',
  'network-request-failed',
  'storage/retry-limit-exceeded',
  'unavailable',
]);
const TRANSIENT_HTTP_STATUS = new Set([0, 408, 425, 429, 500, 502, 503, 504]);

export interface IdempotentReadRetryOptions {
  maximumRetries?: number;
  baseDelayMs?: number;
  maximumDelayMs?: number;
  isOnline?: () => boolean;
}

export function retryIdempotentRead<T>(
  options: IdempotentReadRetryOptions = {}
): MonoTypeOperatorFunction<T> {
  const maximumRetries = normalizeInteger(
    options.maximumRetries,
    2,
    0,
    4
  );
  const baseDelayMs = normalizeInteger(
    options.baseDelayMs,
    500,
    100,
    5_000
  );
  const maximumDelayMs = normalizeInteger(
    options.maximumDelayMs,
    4_000,
    baseDelayMs,
    15_000
  );
  const isOnline = options.isOnline ?? (() => true);

  return retry({
    count: maximumRetries,
    // Bound total resubscriptions, even when a read emits before failing.
    resetOnSuccess: false,
    delay: (error: unknown, retryCount: number) => {
      if (!isOnline() || !isTransientNetworkError(error)) {
        return throwError(() => error);
      }

      const delayMs = Math.min(
        baseDelayMs * (2 ** Math.max(0, retryCount - 1)),
        maximumDelayMs
      );
      // Connectivity can change while waiting. Do not start another read
      // offline, and preserve the original error for the central pipeline.
      return timer(delayMs).pipe(
        mergeMap(() => isOnline() ? of(0) : throwError(() => error))
      );
    },
  });
}

// Operational fences are not transport failures; domain recovery owns their timing.
export function isOperationalReadFence(reason: unknown): boolean {
  return reason === 'pending-read-admission-draining' ||
    reason === 'pending-read-admission-upgrade-required';
}

export function isTransientNetworkError(error: unknown): boolean {
  const details = (error as { details?: { reason?: unknown } } | null)?.details;
  if (isOperationalReadFence(details?.reason)) return false;
  if (error instanceof HttpErrorResponse) {
    return TRANSIENT_HTTP_STATUS.has(error.status);
  }

  const source = (error ?? {}) as {
    code?: unknown;
    status?: unknown;
    message?: unknown;
    name?: unknown;
  };
  const code = normalizeCode(source.code);
  const status = Math.trunc(Number(source.status));
  const message = String(source.message ?? '').trim().toLowerCase();
  const name = String(source.name ?? '').trim().toLowerCase();

  return (
    TRANSIENT_CODES.has(code) ||
    TRANSIENT_HTTP_STATUS.has(status) ||
    name === 'networkerror' ||
    message === 'failed to fetch' ||
    message.includes('network request failed')
  );
}

function normalizeCode(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^firebaseerror:\s*/i, '');
}

function normalizeInteger(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number
): number {
  const parsed = Math.trunc(Number(value));
  return Number.isFinite(parsed)
    ? Math.min(Math.max(parsed, minimum), maximum)
    : fallback;
}
