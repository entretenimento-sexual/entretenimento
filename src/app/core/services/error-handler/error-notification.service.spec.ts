// src/app/core/services/error-handler/error-notification.service.spec.ts
// -----------------------------------------------------------------------------
// Testes do ErrorNotificationService
// -----------------------------------------------------------------------------
//
// Cobertura principal:
// - mensagens visuais e classes CSS;
// - deduplicação temporal;
// - fechamento e liberação das mensagens;
// - garantia de que detalhes técnicos não são expostos ao usuário.

import { ErrorHandler } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatDialog } from '@angular/material/dialog';
import { NavigationStart, Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from 'vitest';

import { ErrorNotificationService } from './error-notification.service';

describe('ErrorNotificationService', () => {
  let service: ErrorNotificationService;

  const snackBar: {
    open: Mock;
    dismiss: Mock;
  } = {
    open: vi.fn(),
    dismiss: vi.fn(),
  };

  const dialog = { open: vi.fn() };
  const routerEvents = new Subject<NavigationStart>();
  const router = { navigateByUrl: vi.fn(), currentNavigation: vi.fn(), events: routerEvents };

  beforeEach(() => {
    vi.useFakeTimers();

    TestBed.configureTestingModule({
      providers: [
        ErrorNotificationService,
        { provide: MatSnackBar, useValue: snackBar },
        { provide: MatDialog, useValue: dialog },
        { provide: Router, useValue: router },
      ],
    });

    service = TestBed.inject(ErrorNotificationService);

    vi.clearAllMocks();
    router.currentNavigation.mockReturnValue(null);
    snackBar.open.mockReturnValue({ afterDismissed: () => of(undefined) });
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('recarrega somente após confirmação válida e ignora ação de sessão revogada', () => {
    const reload = vi.spyOn(service as any, 'reloadApplication').mockImplementation(() => undefined);
    const presentation = { surface: 'modal', severity: 'warning', primaryAction: { label: 'Atualizar agora', reload: true } } as const;
    const cancelled = new Subject<boolean>();
    dialog.open.mockReturnValueOnce({ afterClosed: () => cancelled, close: vi.fn() });
    service.showApplicationError('Atualização necessária.', presentation);
    expect(dialog.open.mock.calls[0][1].data).toMatchObject({ confirmLabel: 'Atualizar agora', showCancel: true });
    cancelled.next(false);
    expect(reload).not.toHaveBeenCalled();
    const stale = new Subject<boolean>();
    dialog.open.mockReturnValueOnce({ afterClosed: () => stale, close: vi.fn() });
    service.showApplicationError('Atualização necessária.', presentation);
    service.invalidateSessionPresentations();
    stale.next(true);
    expect(reload).not.toHaveBeenCalled();
    const current = new Subject<boolean>();
    dialog.open.mockReturnValueOnce({ afterClosed: () => current, close: vi.fn() });
    service.showApplicationError('Atualização necessária.', presentation);
    current.next(true);
    current.next(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('deve ser criado', () => {
    expect(service).toBeTruthy();
  });

  it('showSuccess abre snackbar seguro com classe e duração padrão', () => {
    service.showSuccess('Operação concluída.');

    expect(snackBar.open).toHaveBeenCalledTimes(1);

    const [message, action, config] = snackBar.open.mock.calls[0];

    expect(message).toBe('Operação concluída.');
    expect(action).toBe('Fechar');
    expect(config.duration).toBe(3000);
    expect(config.panelClass).toEqual(['success-snackbar']);
  });

  it('showError abre snackbar sem ação de detalhes técnicos', () => {
    service.showError('Falha ao concluir.');

    expect(snackBar.open).toHaveBeenCalledTimes(1);

    const [message, action, config] = snackBar.open.mock.calls[0];

    expect(message).toBe('Falha ao concluir.');
    expect(action).toBe('Fechar');
    expect(config.duration).toBe(5000);
    expect(config.panelClass).toEqual(['error-snackbar']);
  });

  it('showError não expõe details por alert ou pelo texto visual', () => {
    const alertSpy = vi
      .spyOn(window, 'alert')
      .mockImplementation(() => undefined);

    service.showError(
      'Não foi possível salvar.',
      'permission-denied: checkout_sessions/internal-id',
      1234
    );

    const [message, action, config] = snackBar.open.mock.calls[0];

    expect(message).toBe('Não foi possível salvar.');
    expect(message).not.toContain('permission-denied');
    expect(message).not.toContain('checkout_sessions');
    expect(action).toBe('Fechar');
    expect(config.duration).toBe(1234);
    expect(config.panelClass).toEqual(['error-snackbar']);
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('não imprime detalhes livres mesmo com diagnóstico local habilitado', () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    service.showError('Falha segura.', 'secret-detail private@example.test token=secret-token');
    expect(JSON.stringify(debug.mock.calls)).not.toContain('secret');
    expect(JSON.stringify(debug.mock.calls)).not.toContain('private@example.test');
    expect(snackBar.open).toHaveBeenCalledWith('Falha segura.', 'Fechar', expect.any(Object));
  });

  it('showInfo abre snackbar com classe informativa', () => {
    service.showInfo('Atualização disponível.', 2222);

    const [message, action, config] = snackBar.open.mock.calls[0];

    expect(message).toBe('Atualização disponível.');
    expect(action).toBe('Fechar');
    expect(config.duration).toBe(2222);
    expect(config.panelClass).toEqual(['info-snackbar']);
  });

  it('showWarning abre snackbar com classe de aviso', () => {
    service.showWarning('Revise os dados.', 3333);

    const [message, action, config] = snackBar.open.mock.calls[0];

    expect(message).toBe('Revise os dados.');
    expect(action).toBe('Fechar');
    expect(config.duration).toBe(3333);
    expect(config.panelClass).toEqual(['warning-snackbar']);
  });

  it('showPersistent abre snackbar sem duração automática', () => {
    service.showPersistent('Sua conta precisa de atenção.');

    const [message, action, config] = snackBar.open.mock.calls[0];

    expect(message).toBe('Sua conta precisa de atenção.');
    expect(action).toBe('Fechar');
    expect(config.duration).toBeUndefined();
    expect(config.panelClass).toEqual(['persistent-snackbar']);
  });

  it('clearError fecha snackbar e permite exibir novamente a mesma mensagem', () => {
    service.showInfo('Mensagem repetível');
    service.clearError();
    service.showInfo('Mensagem repetível');

    expect(snackBar.dismiss).toHaveBeenCalledTimes(1);
    expect(snackBar.open).toHaveBeenCalledTimes(2);
  });

  it('preserva a nova reserva criada durante o fechamento síncrono', () => {
    service.showInfo('Mensagem repetível');
    snackBar.dismiss.mockImplementationOnce(() => service.showInfo('Mensagem repetível'));

    service.clearError();
    service.showInfo('Mensagem repetível');

    expect(snackBar.open).toHaveBeenCalledTimes(2);
  });

  it('libera reservas mesmo se o fechamento global lançar uma exceção', () => {
    service.showInfo('Mensagem repetível');
    snackBar.dismiss.mockImplementationOnce(() => { throw new Error('falha ao fechar'); });

    expect(() => service.clearError()).toThrow('falha ao fechar');
    service.showInfo('Mensagem repetível');

    expect(snackBar.open).toHaveBeenCalledTimes(2);
  });

  it('descarta a abertura anterior que retorna após clearError', () => {
    const oldDismiss = vi.fn();
    const oldAfterDismissed = vi.fn(() => new Subject<void>());
    const currentDismissed = new Subject<void>();
    snackBar.open.mockImplementationOnce(() => {
      service.clearError();
      service.showPersistent('Atenção.');
      return { dismiss: oldDismiss, afterDismissed: oldAfterDismissed };
    }).mockReturnValueOnce({ afterDismissed: () => currentDismissed });

    service.showPersistent('Atenção.');
    expect(oldDismiss).toHaveBeenCalledOnce();
    expect(oldAfterDismissed).not.toHaveBeenCalled();
    vi.advanceTimersByTime(6000);
    service.showPersistent('Atenção.');
    expect(snackBar.open).toHaveBeenCalledTimes(2);
  });

  it('falha de abertura anterior não remove o cooldown da nova apresentação', () => {
    snackBar.open.mockImplementationOnce(() => {
      service.clearError();
      service.showInfo('Atenção.');
      throw new Error('falha antiga');
    });

    expect(() => service.showInfo('Atenção.')).toThrow('falha antiga');
    service.showInfo('Atenção.');
    expect(snackBar.open).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(5000);
    service.showInfo('Atenção.');
    expect(snackBar.open).toHaveBeenCalledTimes(3);
  });

  it('deduplica mensagens dentro da janela padrão e permite após o TTL', () => {
    service.showInfo('Mensagem repetida');
    service.showInfo('Mensagem repetida');

    expect(snackBar.open).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5000);

    service.showInfo('Mensagem repetida');

    expect(snackBar.open).toHaveBeenCalledTimes(2);
  });

  it('mantém aviso persistente deduplicado após o TTL até o fechamento real', () => {
    const dismissed = new Subject<void>();
    snackBar.open.mockReturnValueOnce({ afterDismissed: () => dismissed });

    service.showPersistent('Atenção necessária.');
    vi.advanceTimersByTime(20000);
    service.showPersistent('Atenção necessária.');
    expect(snackBar.open).toHaveBeenCalledTimes(1);

    dismissed.complete();
    service.showPersistent('Atenção necessária.');
    expect(snackBar.open).toHaveBeenCalledTimes(2);
  });

  it('não reabre snackbar de longa duração enquanto estiver ativo', () => {
    const dismissed = new Subject<void>();
    snackBar.open.mockReturnValueOnce({ afterDismissed: () => dismissed });

    service.showWarning('Operação em andamento.', 15000);
    vi.advanceTimersByTime(6000);
    service.showWarning('Operação em andamento.', 15000);
    expect(snackBar.open).toHaveBeenCalledTimes(1);

    dismissed.next();
    service.showWarning('Operação em andamento.', 15000);
    expect(snackBar.open).toHaveBeenCalledTimes(2);
  });

  it('fechamento tardio de reserva anterior não libera nova apresentação', () => {
    const oldDismissed = new Subject<void>();
    const newDismissed = new Subject<void>();
    snackBar.open
      .mockReturnValueOnce({ afterDismissed: () => oldDismissed })
      .mockReturnValueOnce({ afterDismissed: () => newDismissed });

    service.showPersistent('Atenção.');
    service.clearError();
    service.showPersistent('Atenção.');
    oldDismissed.next();
    vi.advanceTimersByTime(5000);
    service.showPersistent('Atenção.');
    expect(snackBar.open).toHaveBeenCalledTimes(2);

    newDismissed.next();
    service.showPersistent('Atenção.');
    expect(snackBar.open).toHaveBeenCalledTimes(3);
  });

  it('não oculta erro nem aviso persistente com texto informativo idêntico', () => {
    service.showInfo('Atenção.');
    service.showError('Atenção.');
    service.showPersistent('Atenção.');
    service.showError('Atenção.');

    expect(snackBar.open.mock.calls.map(call => call[2].panelClass)).toEqual([
      ['info-snackbar'], ['error-snackbar'], ['persistent-snackbar'],
    ]);
  });

  it('libera a reserva quando a abertura do snackbar falha', () => {
    snackBar.open.mockImplementationOnce(() => {
      throw new Error('falha de abertura');
    });
    expect(() => service.showWarning('Tente novamente.')).toThrow('falha de abertura');
    service.showWarning('Tente novamente.');
    expect(snackBar.open).toHaveBeenCalledTimes(2);
  });

  it('distingue modais com ações diferentes e libera a reserva ao fechar', () => {
    const firstClosed = new Subject<boolean>();
    const secondClosed = new Subject<boolean>();
    const thirdClosed = new Subject<boolean>();
    dialog.open
      .mockReturnValueOnce({ afterClosed: () => firstClosed })
      .mockReturnValueOnce({ afterClosed: () => secondClosed })
      .mockReturnValueOnce({ afterClosed: () => thirdClosed });
    const presentation = {
      surface: 'modal' as const, severity: 'warning' as const,
      title: 'Atenção', primaryAction: { label: 'Continuar', route: '/conta' },
    };

    service.showApplicationError('Confira os dados.', presentation);
    service.showApplicationError('Confira os dados.', presentation);
    service.showApplicationError('Confira os dados.', {
      ...presentation, primaryAction: { label: 'Continuar', route: '/preferencias' },
    });
    expect(dialog.open).toHaveBeenCalledTimes(2);

    firstClosed.complete();
    service.showApplicationError('Confira os dados.', presentation);
    expect(dialog.open).toHaveBeenCalledTimes(3);
    secondClosed.complete();
    thirdClosed.complete();
  });

  it('invalida somente o snackbar e os modais administrados e libera reservas', () => {
    const dismissed = new Subject<void>();
    const closed = new Subject<boolean>();
    const dismiss = vi.fn();
    const close = vi.fn();
    snackBar.open.mockReturnValueOnce({ afterDismissed: () => dismissed, dismiss });
    dialog.open.mockReturnValueOnce({ afterClosed: () => closed, close });
    const presentation = {
      surface: 'modal' as const, severity: 'warning' as const,
      primaryAction: { label: 'Continuar', route: '/conta' },
    };
    service.showPersistent('Atenção.');
    service.showApplicationError('Confira.', presentation);
    service.invalidateSessionPresentations();
    expect(dismiss).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledWith(false);
    expect(snackBar.dismiss).not.toHaveBeenCalled();

    const currentClosed = new Subject<boolean>();
    dialog.open.mockReturnValueOnce({ afterClosed: () => currentClosed, close: vi.fn() });
    service.showPersistent('Atenção.');
    service.showApplicationError('Confira.', presentation);
    dismissed.next();
    closed.next(true);
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    service.showApplicationError('Confira.', presentation);
    expect(dialog.open).toHaveBeenCalledTimes(2);
    expect(snackBar.open).toHaveBeenCalledTimes(2);
    router.navigateByUrl.mockResolvedValueOnce(true);
    currentClosed.next(true);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/conta', { info: expect.any(Object) });
  });

  it('continua a revogação dos overlays se um fechamento ou diagnóstico falhar', () => {
    const dismissed = new Subject<void>();
    const firstClosed = new Subject<boolean>();
    const secondClosed = new Subject<boolean>();
    const close = vi.fn();
    const diagnostic = vi.spyOn(TestBed.inject(ErrorHandler), 'handleError')
      .mockImplementation(() => { throw new Error('diagnostic unavailable'); });
    snackBar.open.mockReturnValueOnce({ afterDismissed: () => dismissed,
      dismiss: () => { throw new Error('private snackbar failure'); } });
    dialog.open
      .mockReturnValueOnce({ afterClosed: () => firstClosed,
        close: () => { throw new Error('private modal failure'); } })
      .mockReturnValueOnce({ afterClosed: () => secondClosed, close });
    const presentation = { surface: 'modal' as const, severity: 'warning' as const };
    service.showPersistent('Atenção.');
    service.showApplicationError('Primeiro.', presentation);
    service.showApplicationError('Segundo.', presentation);
    expect(() => service.invalidateSessionPresentations()).not.toThrow();
    expect(close).toHaveBeenCalledWith(false);
    expect(diagnostic).toHaveBeenCalledTimes(2);
    expect(diagnostic).toHaveBeenCalledWith(expect.objectContaining({
      message: 'Notification session cleanup failed', skipUserNotification: true,
    }));
    expect(snackBar.open).toHaveBeenCalledOnce();
    dismissed.complete();
    firstClosed.complete();
    secondClosed.complete();
  });

  it('preserva apresentação criada durante o aborto síncrono de navegação anterior', async () => {
    const closed = new Subject<boolean>();
    const dismissed = new Subject<void>();
    const dismiss = vi.fn();
    router.navigateByUrl.mockResolvedValueOnce(true);
    dialog.open.mockReturnValueOnce({ afterClosed: () => closed, close: vi.fn() });
    service.showApplicationError('Confira.', {
      surface: 'modal', severity: 'warning',
      primaryAction: { label: 'Continuar', route: '/conta' },
    });
    closed.next(true);
    const info = router.navigateByUrl.mock.calls[0][1].info;
    snackBar.open.mockReturnValueOnce({ afterDismissed: () => dismissed, dismiss });
    router.currentNavigation.mockReturnValue({ extras: { info }, abort: () => {
      service.showPersistent('Nova sessão.');
    } });
    service.invalidateSessionPresentations();
    expect(dismiss).not.toHaveBeenCalled();
    service.showPersistent('Nova sessão.');
    expect(snackBar.open).toHaveBeenCalledOnce();
    dismissed.complete();
    await Promise.resolve();
  });

  it('não mostra erro de navegação tardio depois de invalidar a sessão', async () => {
    const closed = new Subject<boolean>();
    let rejectNavigation!: (reason: Error) => void;
    router.navigateByUrl.mockReturnValueOnce(new Promise<boolean>((_, reject) => {
      rejectNavigation = reject;
    }));
    dialog.open.mockReturnValueOnce({ afterClosed: () => closed, close: vi.fn() });
    service.showApplicationError('Confira.', {
      surface: 'modal', severity: 'warning',
      primaryAction: { label: 'Continuar', route: '/conta' },
    });
    closed.next(true);
    expect(router.navigateByUrl).toHaveBeenCalledOnce();
    service.invalidateSessionPresentations();
    rejectNavigation(new Error('late navigation failure'));
    await Promise.resolve();
    expect(snackBar.open).not.toHaveBeenCalled();
  });

  it('aborta apenas a navegação de modal da geração invalidada', async () => {
    const closed = new Subject<boolean>();
    let resolve!: (value: boolean) => void;
    router.navigateByUrl.mockReturnValueOnce(new Promise<boolean>(done => { resolve = done; }));
    dialog.open.mockReturnValueOnce({ afterClosed: () => closed, close: vi.fn() });
    service.showApplicationError('Confira.', {
      surface: 'modal', severity: 'warning',
      primaryAction: { label: 'Continuar', route: '/conta' },
    });
    closed.next(true);
    const info = router.navigateByUrl.mock.calls[0][1].info;
    const abort = vi.fn();
    router.currentNavigation.mockReturnValue({ extras: { info }, abort });
    service.invalidateSessionPresentations();
    expect(abort).toHaveBeenCalledOnce();
    resolve(false);
    await Promise.resolve();
    expect(snackBar.open).not.toHaveBeenCalled();
  });

  it('preserva navegação externa ao modal e aborta início tardio da navegação obsoleta', async () => {
    const closed = new Subject<boolean>();
    let resolve!: (value: boolean) => void;
    router.navigateByUrl.mockReturnValueOnce(new Promise<boolean>(done => { resolve = done; }));
    dialog.open.mockReturnValueOnce({ afterClosed: () => closed, close: vi.fn() });
    service.showApplicationError('Confira.', {
      surface: 'modal', severity: 'warning',
      primaryAction: { label: 'Continuar', route: '/conta' },
    });
    closed.next(true);
    const info = router.navigateByUrl.mock.calls[0][1].info;
    const otherAbort = vi.fn();
    router.currentNavigation.mockReturnValue({ extras: { info: {} }, abort: otherAbort });
    service.invalidateSessionPresentations();
    expect(otherAbort).not.toHaveBeenCalled();

    const obsoleteAbort = vi.fn();
    router.currentNavigation.mockReturnValue({ extras: { info }, abort: obsoleteAbort });
    routerEvents.next(new NavigationStart(12, '/conta'));
    expect(obsoleteAbort).toHaveBeenCalledOnce();
    resolve(false);
    await Promise.resolve();
    routerEvents.next(new NavigationStart(13, '/conta'));
    expect(obsoleteAbort).toHaveBeenCalledOnce();
  });

  it('showNotification delega corretamente notificações de sucesso', () => {
    service.showNotification('success', 'Tudo certo.', 1111);

    const [message, action, config] = snackBar.open.mock.calls[0];

    expect(message).toBe('Tudo certo.');
    expect(action).toBe('Fechar');
    expect(config.duration).toBe(1111);
    expect(config.panelClass).toEqual(['success-snackbar']);
  });

  it('showNotification delega erro sem expor ação de detalhes', () => {
    service.showNotification('error', 'Operação falhou.', 4444);

    const [message, action, config] = snackBar.open.mock.calls[0];

    expect(message).toBe('Operação falhou.');
    expect(action).toBe('Fechar');
    expect(config.duration).toBe(4444);
    expect(config.panelClass).toEqual(['error-snackbar']);
  });

  it('normaliza valor inválido recebido como mensagem de erro', () => {
    service.showError({ code: 'permission-denied' } as unknown as string);

    const [message] = snackBar.open.mock.calls[0];

    expect(message).toBe(
      'Não foi possível concluir a ação. Tente novamente.'
    );
  });
});