import type { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import type { MatDialog } from '@angular/material/dialog';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import type { DirectMessageActionsService } from 'src/app/messaging/direct-chat/services/direct-message-actions.service';
import type { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import type { ApplicationErrorService } from 'src/app/core/services/error-handler/application-error.service';
import type { ErrorSessionOrigin } from 'src/app/core/services/error-handler/notification-session-lifecycle.service';
import { DeleteDirectMessageDirective } from './delete-direct-message.directive';

function setup() {
  const origin = Object.freeze({}) as ErrorSessionOrigin;
  const confirmed = new Subject<boolean>();
  const revoked = new Subject<void>();
  const session = { currentAuthUser: { uid: 'actor' } };
  const result = new Subject<void>();
  const actions = { deleteDirectMessage$: vi.fn(() => result) };
  const dialog = { open: vi.fn(() => ({ afterClosed: () => confirmed })) };
  const notifications = { showError: vi.fn() };
  const errors = {
    captureSessionOrigin: vi.fn<() => ErrorSessionOrigin | null>(() => origin),
    isCurrentSessionOrigin: vi.fn(() => true),
    observeSessionOriginRevocation$: vi.fn(() => revoked),
    report: vi.fn(),
  };
  const directive = new DeleteDirectMessageDirective(
    actions as unknown as DirectMessageActionsService,
    dialog as unknown as MatDialog,
    notifications as unknown as ErrorNotificationService,
    errors as unknown as ApplicationErrorService,
    session as unknown as AuthSessionService,
  );
  directive.deleteChatId = 'chat';
  directive.deleteMessageId = 'message';
  const click = () => directive.onClick(new Event('click'));
  return { origin, confirmed, revoked, session, result, actions, dialog, notifications, errors, directive, click };
}

describe('DeleteDirectMessageDirective — origem operacional', () => {
  it('não abre confirmação sem origem autenticada disponível', () => {
    const t = setup();
    t.errors.captureSessionOrigin.mockReturnValue(null);
    t.click();
    expect(t.dialog.open).not.toHaveBeenCalled();
    expect(t.actions.deleteDirectMessage$).not.toHaveBeenCalled();
  });

  it('não executa confirmação de outra sessão', () => {
    const t = setup();
    t.click();
    t.errors.isCurrentSessionOrigin.mockReturnValue(false);
    t.confirmed.next(true);
    expect(t.errors.isCurrentSessionOrigin).toHaveBeenCalledWith(t.origin);
    expect(t.actions.deleteDirectMessage$).not.toHaveBeenCalled();
    expect(t.directive.busy).toBe(false);
  });

  it('propaga origem capturada antes da confirmação ao erro tardio sem snackbar direto', () => {
    const t = setup();
    t.click();
    t.confirmed.next(true);
    expect(t.directive.ariaBusy).toBe(true);
    const failure = new Error('late');
    t.errors.isCurrentSessionOrigin.mockReturnValue(false);
    t.result.error(failure);
    expect(t.errors.report).toHaveBeenCalledWith(failure, {
      feature: 'direct-chat', operation: 'deleteDirectMessage',
      fallbackMessage: 'Não foi possível apagar a mensagem.',
      sessionOrigin: t.origin,
    });
    expect(t.errors.captureSessionOrigin).toHaveBeenCalledOnce();
    expect(t.notifications.showError).not.toHaveBeenCalled();
    expect(t.directive.ariaBusy).toBeNull();
  });

  it('não executa confirmação após troca de UID ou de mensagem', () => {
    const changedUser = setup();
    changedUser.click();
    changedUser.session.currentAuthUser = { uid: 'other' };
    changedUser.confirmed.next(true);
    expect(changedUser.actions.deleteDirectMessage$).not.toHaveBeenCalled();

    const changedMessage = setup();
    changedMessage.click();
    changedMessage.directive.deleteMessageId = 'another-message';
    changedMessage.confirmed.next(true);
    expect(changedMessage.actions.deleteDirectMessage$).not.toHaveBeenCalled();
  });

  it('revoga exclusão pendente e ignora falha tardia da sessão anterior', () => {
    const t = setup();
    t.click();
    t.confirmed.next(true);
    expect(t.directive.busy).toBe(true);
    t.revoked.next();
    t.result.error(new Error('late'));
    expect(t.directive.busy).toBe(false);
    expect(t.errors.report).not.toHaveBeenCalled();
  });

  it('preserva exclusão válida e libera estado ocupado ao concluir', () => {
    const t = setup();
    t.click();
    t.confirmed.next(true);
    expect(t.actions.deleteDirectMessage$).toHaveBeenCalledWith('chat', 'message', 'actor');
    t.result.next();
    t.result.complete();
    expect(t.directive.busy).toBe(false);
    expect(t.errors.report).not.toHaveBeenCalled();
  });

  it('libera estado ocupado ao destruir a diretiva sem reportar erro posterior', () => {
    const t = setup();
    t.click();
    t.confirmed.next(true);
    t.directive.ngOnDestroy();
    t.result.error(new Error('late'));
    expect(t.directive.busy).toBe(false);
    expect(t.errors.report).not.toHaveBeenCalled();
  });
});
