import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, filter, firstValueFrom, map, take } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApplicationErrorService } from '../../app/core/services/error-handler/application-error.service';
import {
  NotificationSessionLifecycleService,
  type ErrorSessionOrigin,
} from '../../app/core/services/error-handler/notification-session-lifecycle.service';
import {
  CONTROLLED_DOCUMENT_FIRESTORE_TRANSPORT,
  ControlledDocumentTransportTransitionService,
} from './controlled-document-transport-transition.service';

const newOrigin = () => Object.freeze({}) as ErrorSessionOrigin;
function pending() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

function setup() {
  const origin = newOrigin();
  const generation = new BehaviorSubject<ErrorSessionOrigin | null>(origin);
  const lifecycle = {
    captureSessionOrigin: () => generation.value,
    isCurrentOrigin: (value: ErrorSessionOrigin | null) => value !== null && generation.value === value,
    observeOperationalUser$: () => generation.pipe(map(value => value ? { uid: 'same-uid' } : null)),
    observeOriginRevocation$: (value: ErrorSessionOrigin) =>
      generation.pipe(filter(current => current !== value), take(1), map(() => void 0)),
  };
  const transport = {
    drain: vi.fn(async () => {}),
    suspend: vi.fn(async () => {}),
    resume: vi.fn(async () => {}),
  };
  const report = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      { provide: NotificationSessionLifecycleService, useValue: lifecycle },
      { provide: ApplicationErrorService, useValue: { report } },
      { provide: CONTROLLED_DOCUMENT_FIRESTORE_TRANSPORT, useValue: transport },
    ],
  });
  return { origin, generation, transport, report, service: TestBed.inject(ControlledDocumentTransportTransitionService) };
}

describe('ControlledDocumentTransportTransitionService', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('uses the captured origin, drains before suspension and reopens only on restoration', async () => {
    const { service, transport } = setup();
    const drain = pending();
    transport.drain.mockReturnValueOnce(drain.promise);
    const prepared = firstValueFrom(service.prepare$());
    expect(await firstValueFrom(service.canAdmit$)).toBe(false);
    expect(await firstValueFrom(service.prepare$())).toBe('busy');
    expect(transport.suspend).not.toHaveBeenCalled();
    drain.resolve();
    expect(await prepared).toBe('prepared');
    expect(await firstValueFrom(service.resume$())).toBe(true);
    expect(await firstValueFrom(service.canAdmit$)).toBe(true);
  });

  it('rejects missing operational identity without touching the SDK', async () => {
    const { generation, service, transport } = setup();
    generation.next(null);
    expect(await firstValueFrom(service.canAdmit$)).toBe(false);
    expect(await firstValueFrom(service.prepare$())).toBe('cancelled');
    expect(transport.drain).not.toHaveBeenCalled();
  });

  it('does not suspend after a same-UID generation replacement during draining', async () => {
    const { generation, service, transport } = setup();
    const drain = pending();
    transport.drain.mockReturnValueOnce(drain.promise);
    const prepared = firstValueFrom(service.prepare$());
    generation.next(newOrigin());
    drain.resolve();
    expect(await prepared).toBe('cancelled');
    expect(transport.suspend).not.toHaveBeenCalled();
    expect(await firstValueFrom(service.prepare$())).toBe('prepared');
    expect(await firstValueFrom(service.resume$())).toBe(true);
  });

  it('restores the SDK after revocation of a prepared generation and does not authorize a guest', async () => {
    const { generation, service, transport } = setup();
    const restoration = pending();
    transport.resume.mockReturnValueOnce(restoration.promise);
    expect(await firstValueFrom(service.prepare$())).toBe('prepared');
    generation.next(null);
    expect(transport.resume).toHaveBeenCalledOnce();
    expect(await firstValueFrom(service.canAdmit$)).toBe(false);
    restoration.resolve();
    await vi.waitFor(async () => expect(await firstValueFrom(service.state$)).toBe('idle'));
    expect(await firstValueFrom(service.canAdmit$)).toBe(false);
    generation.next(newOrigin());
    expect(await firstValueFrom(service.canAdmit$)).toBe(true);
  });

  it('reports a late failure with the original revoked session origin', async () => {
    const { generation, origin, service, transport, report } = setup();
    const error = new Error('late failure');
    transport.resume.mockRejectedValueOnce(error);
    expect(await firstValueFrom(service.prepare$())).toBe('prepared');
    generation.next(newOrigin());
    await vi.waitFor(async () => expect(await firstValueFrom(service.state$)).toBe('recovery-required'));
    expect(report).toHaveBeenCalledWith(error, expect.objectContaining({
      feature: 'document-transport', operation: 'resume', sessionOrigin: origin,
      presentation: { surface: 'inline', severity: 'error' },
    }));
    expect(await firstValueFrom(service.canAdmit$)).toBe(false);
    expect(await firstValueFrom(service.resume$())).toBe(true);
  });

  it('compensates an in-flight suspension when the preparation consumer unsubscribes', async () => {
    const { service, transport } = setup();
    const suspension = pending();
    transport.suspend.mockReturnValueOnce(suspension.promise);
    const sub = service.prepare$().subscribe();
    await vi.waitFor(() => expect(transport.suspend).toHaveBeenCalledOnce());
    sub.unsubscribe();
    expect(await firstValueFrom(service.canAdmit$)).toBe(false);
    suspension.resolve();
    await vi.waitFor(async () => expect(await firstValueFrom(service.state$)).toBe('idle'));
    expect(transport.resume).toHaveBeenCalledOnce();
  });
});
