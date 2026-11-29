import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { NavigationCancel, NavigationCancellationCode, Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { Subject, filter, firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorNotificationService } from './error-notification.service';

@Component({ standalone: true, template: '' })
class NotificationNavigationPage {}

describe('ErrorNotificationService com Router real', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('aborta a ação pendente no guard antes da ativação da rota', async () => {
    const guardEntered = new Subject<void>();
    const allow = new Subject<boolean>();
    const closed = new Subject<boolean>();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'home', component: NotificationNavigationPage },
          {
            path: 'conta', component: NotificationNavigationPage,
            canActivate: [() => { guardEntered.next(); return allow; }],
          },
        ]),
        { provide: MatDialog, useValue: {
          open: vi.fn(() => ({ afterClosed: () => closed, close: vi.fn() })),
        } },
        { provide: MatSnackBar, useValue: { open: vi.fn(), dismiss: vi.fn() } },
      ],
    });
    await RouterTestingHarness.create('/home');
    const router = TestBed.inject(Router);
    const service = TestBed.inject(ErrorNotificationService);
    const entered = firstValueFrom(guardEntered);
    const cancelled = firstValueFrom(router.events.pipe(
      filter((event): event is NavigationCancel => event instanceof NavigationCancel)
    ));

    service.showApplicationError('Confira.', {
      surface: 'modal', severity: 'warning',
      primaryAction: { label: 'Continuar', route: '/conta' },
    });
    closed.next(true);
    await entered;
    service.invalidateSessionPresentations();
    const event = await cancelled;
    expect(event.code).toBe(NavigationCancellationCode.Aborted);
    allow.next(true);
    allow.complete();
    expect(router.url).toBe('/home');
    expect(TestBed.inject(MatSnackBar).open).not.toHaveBeenCalled();
  });
});
