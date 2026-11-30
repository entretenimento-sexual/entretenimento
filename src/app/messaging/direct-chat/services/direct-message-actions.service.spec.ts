import { firstValueFrom, Subject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import type { Functions } from '@angular/fire/functions';
import type { ApplicationErrorService } from '@core/services/error-handler/application-error.service';
import { DirectMessageActionsService } from './direct-message-actions.service';

function setup() {
  let origin = {};
  const revoked$ = new Subject<void>();
  const errors = {
    captureSessionOrigin: () => origin,
    isCurrentSessionOrigin: (candidate: unknown) => candidate === origin,
    observeSessionOriginRevocation$: (candidate: unknown) => candidate === origin ? revoked$ : of(void 0),
  };
  const service = new DirectMessageActionsService({} as Functions, errors as unknown as ApplicationErrorService);
  const callable = vi.fn().mockResolvedValue({ data: { deleted: true } });
  Object.assign(service, { deleteDirectMessageCallable: callable });
  return { service, callable, replaceSession: () => { origin = {}; revoked$.next(); } };
}

describe('DirectMessageActionsService session boundary', () => {
  it('does not dispatch a prepared deletion from a replaced generation', async () => {
    const { service, callable, replaceSession } = setup();
    const request$ = service.deleteDirectMessage$('chat-1', 'msg-1');
    replaceSession();
    await firstValueFrom(request$, { defaultValue: undefined });
    expect(callable).not.toHaveBeenCalled();
  });

  it('completes silently after revocation and never forwards an old result', async () => {
    const { service, callable, replaceSession } = setup();
    let resolve!: (value: unknown) => void;
    callable.mockReturnValue(new Promise(r => { resolve = r; }));
    const next = vi.fn(), complete = vi.fn();
    service.deleteDirectMessage$('chat-1', 'msg-1').subscribe({ next, complete });
    expect(callable).toHaveBeenCalledWith({ chatId: 'chat-1', messageId: 'msg-1' });
    replaceSession();
    resolve({ data: { deleted: true } });
    await Promise.resolve();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
  });
});
