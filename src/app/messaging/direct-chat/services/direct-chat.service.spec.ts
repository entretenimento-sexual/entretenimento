import { filter, BehaviorSubject, firstValueFrom, Observable, of, throwError, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import type { Functions } from '@angular/fire/functions';

import { ChatService } from '@core/services/batepapo/chat-service/chat.service';
import { AuthSessionService } from '@core/services/autentication/auth/auth-session.service';
import { AccessControlService } from '@core/services/autentication/auth/access-control.service';
import { ApplicationErrorService } from '@core/services/error-handler/application-error.service';
import { ErrorNotificationService } from '@core/services/error-handler/error-notification.service';
import { IChat } from 'src/app/core/interfaces/interfaces-chat/chat.interface';

import { DirectChatService } from './direct-chat.service';

function buildChat(id: string, isRoom = false): IChat {
  return {
    id,
    isRoom,
  } as IChat;
}

function createHarness(options?: {
  uid$?: Observable<string | null>;
  canListen$?: Observable<boolean>;
  watchChats$?: ReturnType<typeof vi.fn>;
  refreshParticipantDetailsIfNeeded?: ReturnType<typeof vi.fn>;
}) {
  const callable = vi.fn();

  const chatService = {
    watchChats$:
      options?.watchChats$ ??
      vi.fn(() => of([buildChat('chat-1')])),
    refreshParticipantDetailsIfNeeded:
      options?.refreshParticipantDetailsIfNeeded ?? vi.fn(),
  };

  const authSession = {
    uid$: options?.uid$ ?? of('user-a'),
  };

  const accessControl = {
    canListenRealtime$: options?.canListen$ ?? of(true),
  };

  let origin = {};
  const revoked$ = new Subject<void>();
  const applicationError = {
    report: vi.fn(),
    captureSessionOrigin: vi.fn(() => origin),
    isCurrentSessionOrigin: vi.fn((candidate: unknown) => candidate === origin),
    observeSessionOriginRevocation$: vi.fn((candidate: unknown) => candidate === origin ? revoked$ : of(void 0)),
  };
  const replaceSession = () => { origin = {}; revoked$.next(); };

  const errorNotifier = {
    showError: vi.fn(),
  };

  const service = new DirectChatService(
    chatService as unknown as ChatService,
    {} as Functions,
    authSession as unknown as AuthSessionService,
    accessControl as unknown as AccessControlService,
    applicationError as unknown as ApplicationErrorService,
    errorNotifier as unknown as ErrorNotificationService
  );

  (
    service as unknown as {
      ensureDirectChatCallable: typeof callable;
    }
  ).ensureDirectChatCallable = callable;

  return {
    service,
    callable,
    chatService,
    applicationError,
    errorNotifier,
    replaceSession,
  };
}

describe('DirectChatService canonical errors', () => {
  it('mantém somente chats diretos sem alterar o contrato da lista', async () => {
    const watchChats$ = vi.fn(() =>
      of([
        buildChat('direct-1'),
        buildChat('room-1', true),
        buildChat('direct-2'),
      ])
    );
    const { service, applicationError } = createHarness({ watchChats$ });

    await expect(
      firstValueFrom(service.getMyDirectChats$().pipe(filter(chats => chats.length > 0)))
    ).resolves.toEqual([
      buildChat('direct-1'),
      buildChat('direct-2'),
    ]);

    expect(watchChats$).toHaveBeenCalledWith('user-a', 50);
    expect(applicationError.report).not.toHaveBeenCalled();
  });

  it('não rediagnostica erro já pertencente a ChatService.watchChats$', async () => {
    const error = new Error('watch failed');
    const watchChats$ = vi.fn(() => throwError(() => error));
    const { service, applicationError } = createHarness({ watchChats$ });

    await expect(
      firstValueFrom(service.getMyDirectChats$())
    ).resolves.toEqual([]);

    expect(applicationError.report).not.toHaveBeenCalled();
  });

  it('diagnostica silenciosamente erro originado no gate da própria lista', async () => {
    const error = new Error('access stream failed');
    const { service, applicationError } = createHarness({
      canListen$: throwError(() => error),
    });

    await expect(
      firstValueFrom(service.getMyDirectChats$())
    ).resolves.toEqual([]);

    expect(applicationError.report).toHaveBeenCalledTimes(1);
    expect(applicationError.report).toHaveBeenCalledWith(error, {
      feature: 'direct-chat',
      operation: 'DirectChatService.getMyDirectChats$',
      fallbackMessage:
        'Não foi possível concluir uma operação interna do chat direto.',
      presentation: { surface: 'none', severity: 'error' },
      metadata: {
        scope: 'DirectChatService',
        context: 'DirectChatService.getMyDirectChats$',
      },
    });
  });

  it('mantém validação local de sessão como UX sem diagnóstico técnico', async () => {
    const { service, callable, applicationError, errorNotifier } =
      createHarness({ uid$: of(null) });

    await expect(
      firstValueFrom(service.ensureDirectChatIdWithUser$('peer-b'))
    ).resolves.toBeNull();

    expect(callable).not.toHaveBeenCalled();
    expect(applicationError.report).not.toHaveBeenCalled();
    expect(errorNotifier.showError).toHaveBeenCalledTimes(1);
    expect(errorNotifier.showError).toHaveBeenCalledWith(
      'Você precisa estar autenticado para abrir este chat.'
    );
  });

  it('mantém validação de chat consigo mesmo fora da telemetria de erro', async () => {
    const { service, callable, applicationError, errorNotifier } =
      createHarness({ uid$: of('user-a') });

    await expect(
      firstValueFrom(service.ensureDirectChatIdWithUser$('user-a'))
    ).resolves.toBeNull();

    expect(callable).not.toHaveBeenCalled();
    expect(applicationError.report).not.toHaveBeenCalled();
    expect(errorNotifier.showError).toHaveBeenCalledWith(
      'Não é possível abrir um chat com o próprio perfil.'
    );
  });

  it('não chama ensureDirectChat quando o gate de realtime está bloqueado', async () => {
    const { service, callable, applicationError, errorNotifier } = createHarness({
      canListen$: of(false),
    });
    await expect(firstValueFrom(
      service.ensureDirectChatIdWithUser$('peer-b')
    )).resolves.toBeNull();
    expect(callable).not.toHaveBeenCalled();
    expect(applicationError.report).not.toHaveBeenCalled();
    expect(errorNotifier.showError).not.toHaveBeenCalled();
  });

  it('descarta chat retornado após logout/troca de UID, sem diagnosticar outra sessão', async () => {
    const uid$ = new BehaviorSubject<string | null>('user-a');
    const canListen$ = new BehaviorSubject(true);
    const { service, callable, applicationError, errorNotifier } = createHarness({
      uid$: uid$.asObservable(),
      canListen$: canListen$.asObservable(),
    });
    let resolvePending!: (response: { data: { chatId: string } }) => void;
    callable.mockReturnValue(new Promise((resolve) => {
      resolvePending = resolve;
    }));
    const received: Array<string | null> = [];
    const complete = vi.fn();
    const subscription = service.ensureDirectChatIdWithUser$('peer-b').subscribe({
      next: (chatId) => received.push(chatId),
      complete,
    });
    expect(callable).toHaveBeenCalledTimes(1);
    uid$.next(null);
    uid$.next('user-b');
    resolvePending({ data: { chatId: 'chat-from-old-session' } });
    await Promise.resolve();
    await Promise.resolve();
    expect(received).toEqual([]);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(applicationError.report).not.toHaveBeenCalled();
    expect(errorNotifier.showError).not.toHaveBeenCalled();
    subscription.unsubscribe();
  });

  it('ignora falha tardia do callable depois de revogação do acesso', async () => {
    const uid$ = new BehaviorSubject<string | null>('user-a');
    const canListen$ = new BehaviorSubject(true);
    const { service, callable, applicationError, errorNotifier } = createHarness({
      uid$: uid$.asObservable(),
      canListen$: canListen$.asObservable(),
    });
    let rejectPending!: (error: Error) => void;
    callable.mockReturnValue(new Promise((_resolve, reject) => {
      rejectPending = reject;
    }));
    const received = vi.fn();
    const complete = vi.fn();
    const subscription = service.ensureDirectChatIdWithUser$('peer-b').subscribe({
      next: received,
      complete,
    });
    expect(callable).toHaveBeenCalledTimes(1);
    canListen$.next(false);
    canListen$.next(true);
    rejectPending(new Error('permission denied on previous session'));
    await Promise.resolve();
    await Promise.resolve();
    expect(received).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(applicationError.report).not.toHaveBeenCalled();
    expect(errorNotifier.showError).not.toHaveBeenCalled();
    subscription.unsubscribe();
  });

  it('não despacha uma intenção fria após substituição operacional do mesmo UID', async () => {
    const { service, callable, replaceSession } = createHarness();
    const request$ = service.ensureDirectChatIdWithUser$('peer-b');
    replaceSession();
    expect(await firstValueFrom(request$)).toBeNull();
    expect(callable).not.toHaveBeenCalled();
  });

  it('cancela a resolução antiga mesmo sem alteração do UID ou do gate', async () => {
    const { service, callable, replaceSession, applicationError } = createHarness();
    let resolve!: (response: unknown) => void;
    callable.mockReturnValue(new Promise(r => { resolve = r; }));
    const next = vi.fn();
    const complete = vi.fn();
    service.ensureDirectChatIdWithUser$('peer-b', true).subscribe({ next, complete });
    expect(callable).toHaveBeenCalledWith({ otherUserUid: 'peer-b', existingOnly: true });
    replaceSession();
    resolve({ data: { chatId: 'stale' } });
    await Promise.resolve();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(next).not.toHaveBeenCalled();
    expect(applicationError.report).not.toHaveBeenCalled();
  });

  it('mantém resposta válida quando sessão e autorização continuam ativas', async () => {
    const { service, callable, applicationError } = createHarness();
    callable.mockResolvedValue({ data: { chatId: 'chat-valid' } });
    await expect(firstValueFrom(
      service.ensureDirectChatIdWithUser$('peer-b')
    )).resolves.toBe('chat-valid');
    expect(applicationError.report).not.toHaveBeenCalled();
  });

  it('centraliza falha do callable em um único diagnóstico e snackbar', async () => {
    const error = Object.assign(
      new Error('Conexão precisa estar aceita antes de iniciar conversa.'),
      { code: 'functions/failed-precondition' }
    );
    const { service, callable, applicationError, errorNotifier } =
      createHarness();

    callable.mockRejectedValue(error);

    await expect(
      firstValueFrom(service.ensureDirectChatIdWithUser$('peer-b'))
    ).resolves.toBeNull();

    expect(callable).toHaveBeenCalledTimes(1);
    expect(callable).toHaveBeenCalledWith({
      otherUserUid: 'peer-b',
    });
    expect(applicationError.report).toHaveBeenCalledTimes(1);
    expect(applicationError.report).toHaveBeenCalledWith(error, {
      feature: 'direct-chat',
      operation: 'DirectChatService.ensureDirectChatIdWithUser$',
      fallbackMessage:
        'Vocês precisam estar conectados para iniciar uma conversa.',
      codeMessages: {
        unauthenticated:
          'Vocês precisam estar conectados para iniciar uma conversa.',
        'failed-precondition':
          'Vocês precisam estar conectados para iniciar uma conversa.',
        'permission-denied':
          'Vocês precisam estar conectados para iniciar uma conversa.',
        'resource-exhausted':
          'Vocês precisam estar conectados para iniciar uma conversa.',
      },
      presentation: { surface: 'snackbar', severity: 'error' },
      sessionOrigin: expect.any(Object),
      metadata: {
        scope: 'DirectChatService',
        context: 'DirectChatService.ensureDirectChatIdWithUser$',
      },
    });
    expect(errorNotifier.showError).not.toHaveBeenCalled();
  });

  it('exibe orientação específica quando a quota de abertura se esgota', async () => {
    const error = Object.assign(new Error('limit'), {
      code: 'functions/resource-exhausted',
    });
    const { service, callable, applicationError } = createHarness();
    callable.mockRejectedValue(error);
    await expect(firstValueFrom(service.ensureDirectChatIdWithUser$('peer-b')))
      .resolves.toBeNull();
    expect(applicationError.report).toHaveBeenCalledWith(
      error,
      expect.objectContaining({
        fallbackMessage:
          'Muitas tentativas de abrir conversas. Tente novamente mais tarde.',
      })
    );
    expect(applicationError.report).toHaveBeenCalledTimes(1);
  });

  it('preserva feedback se a camada canônica falhar antes da apresentação', async () => {
    const error = Object.assign(new Error('denied'), {
      code: 'functions/permission-denied',
    });
    const { service, callable, applicationError, errorNotifier } =
      createHarness();

    callable.mockRejectedValue(error);
    applicationError.report.mockImplementation(() => {
      throw new Error('diagnostic unavailable');
    });

    await expect(
      firstValueFrom(service.ensureDirectChatIdWithUser$('peer-b'))
    ).resolves.toBeNull();

    expect(applicationError.report).toHaveBeenCalledTimes(1);
    expect(errorNotifier.showError).toHaveBeenCalledTimes(1);
    expect(errorNotifier.showError).toHaveBeenCalledWith(
      'Esta conversa não está disponível.'
    );
  });

  it('diagnostica silenciosamente falha síncrona do refresh legado', () => {
    const error = new Error('refresh failed');
    const refreshParticipantDetailsIfNeeded = vi.fn(() => {
      throw error;
    });
    const { service, applicationError } = createHarness({
      refreshParticipantDetailsIfNeeded,
    });

    expect(() =>
      service.refreshParticipantDetailsIfNeeded('chat-1')
    ).not.toThrow();

    expect(applicationError.report).toHaveBeenCalledTimes(1);
    expect(applicationError.report).toHaveBeenCalledWith(error, {
      feature: 'direct-chat',
      operation:
        'DirectChatService.refreshParticipantDetailsIfNeeded',
      fallbackMessage:
        'Não foi possível concluir uma operação interna do chat direto.',
      presentation: { surface: 'none', severity: 'error' },
      metadata: {
        scope: 'DirectChatService',
        context:
          'DirectChatService.refreshParticipantDetailsIfNeeded',
      },
    });
  });
  it('compartilha a lista entre consumidores e não reinicia por emissões iguais do gate', () => {
    const uid$ = new BehaviorSubject<string | null>('user-a');
    const canListen$ = new BehaviorSubject(true);
    const source = new Subject<IChat[]>();
    const watchChats$ = vi.fn(() => source);
    const { service } = createHarness({ uid$, canListen$, watchChats$ });
    const a = service.getMyDirectChats$().subscribe();
    const b = service.getMyDirectChats$().subscribe();
    expect(watchChats$).toHaveBeenCalledTimes(1);
    uid$.next('user-a');
    canListen$.next(true);
    expect(watchChats$).toHaveBeenCalledTimes(1);
    a.unsubscribe();
    expect(source.observers.length).toBe(1);
    b.unsubscribe();
    expect(source.observers.length).toBe(0);
  });

});
