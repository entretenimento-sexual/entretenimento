import { firstValueFrom, Subject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AppNotificationService } from './app-notification.service';

function setup() {
  let origin = {};
  const revoked$ = new Subject<void>();
  const markNotificationReadCallable = vi.fn().mockResolvedValue({ data: { ok: true } });
  const markAllNotificationsReadCallable = vi.fn().mockResolvedValue({ data: { updated: 4, complete: true } });
  const service = Object.assign(Object.create(AppNotificationService.prototype), {
    applicationError: {
      captureSessionOrigin: () => origin,
      isCurrentSessionOrigin: (candidate: unknown) => candidate === origin,
      observeSessionOriginRevocation$: (candidate: unknown) => candidate === origin ? revoked$ : of(void 0),
    },
    markNotificationReadCallable,
    markAllNotificationsReadCallable,
  }) as AppNotificationService;
  return {
    service, markNotificationReadCallable, markAllNotificationsReadCallable,
    replaceSession: () => { origin = {}; revoked$.next(); },
  };
}

describe('AppNotificationService / session-bound read commands', () => {
  it('preserves the canonical command payload and confirmed result', async () => {
    const { service, markNotificationReadCallable, markAllNotificationsReadCallable } = setup();
    await firstValueFrom(service.markAsRead$('notification-1'));
    expect(markNotificationReadCallable).toHaveBeenCalledWith({ notificationId: 'notification-1' });
    expect(await firstValueFrom(service.markAllAsRead$())).toEqual({ updated: 4, complete: true });
    expect(markAllNotificationsReadCallable).toHaveBeenCalledWith({});
  });

  it('never dispatches cold notification commands after replacement of the same UID generation', async () => {
    const { service, markNotificationReadCallable, markAllNotificationsReadCallable, replaceSession } = setup();
    const one$ = service.markAsRead$('notification-1');
    const all$ = service.markAllAsRead$();
    replaceSession();
    await firstValueFrom(one$, { defaultValue: undefined });
    expect(await firstValueFrom(all$, { defaultValue: null })).toBeNull();
    expect(markNotificationReadCallable).not.toHaveBeenCalled();
    expect(markAllNotificationsReadCallable).not.toHaveBeenCalled();
  });

  it('does not forward a successful or failed in-flight response after revocation', async () => {
    const { service, markNotificationReadCallable, markAllNotificationsReadCallable, replaceSession } = setup();
    let reject!: (error: unknown) => void;
    let resolve!: (response: unknown) => void;
    markNotificationReadCallable.mockReturnValue(new Promise((_r, j) => { reject = j; }));
    markAllNotificationsReadCallable.mockReturnValue(new Promise(r => { resolve = r; }));
    const next = vi.fn(), error = vi.fn(), complete = vi.fn();
    service.markAsRead$('notification-1').subscribe({ next, error, complete });
    service.markAllAsRead$().subscribe({ next, error, complete });
    replaceSession();
    reject(new Error('late'));
    resolve({ data: { updated: 4, complete: true } });
    await Promise.resolve();
    expect(complete).toHaveBeenCalledTimes(2);
    expect(next).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
