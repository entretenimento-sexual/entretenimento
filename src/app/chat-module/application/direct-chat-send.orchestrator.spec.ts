import { firstValueFrom, Observable, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { DirectThreadFacade } from 'src/app/messaging/direct-chat/application/direct-thread.facade';
import { DirectChatSendOrchestrator } from './direct-chat-send.orchestrator';

describe('DirectChatSendOrchestrator', () => {
  function setup(sendResult: Observable<string | null>) {
    const sendMessage$ = vi.fn(() => sendResult as any);

    const orchestrator = new DirectChatSendOrchestrator(
      { sendMessage$ } as unknown as DirectThreadFacade
    );

    return { orchestrator, sendMessage$ };
  }

  it('vincula a conversa original e devolve messageId no sucesso', async () => {
    const { orchestrator, sendMessage$ } = setup(of('msg-1'));

    await expect(
      firstValueFrom(orchestrator.send$(' chat-1 ', ' olá ', undefined, 'user-a'))
    ).resolves.toEqual({
      messageId: 'msg-1',
      blockedReason: null,
    });

    expect(sendMessage$).toHaveBeenCalledWith('olá', undefined, { chatId: 'chat-1', actorUid: 'user-a' });
  });

  it('repassa clientRequestId explícito para a facade', async () => {
    const { orchestrator, sendMessage$ } = setup(of('msg-1'));
    await firstValueFrom(orchestrator.send$('chat-1', 'olá', 'retry-stable-1', 'user-a'));
    expect(sendMessage$).toHaveBeenCalledWith('olá', 'retry-stable-1', { chatId: 'chat-1', actorUid: 'user-a' });
  });

  it('traduz bloqueio conhecido sem lançar para o shell', async () => {
    const { orchestrator } = setup(
      throwError(() => ({
        code: 'functions/failed-precondition',
        message: 'A conexão precisa estar aceita.',
      }))
    );

    await expect(
      firstValueFrom(orchestrator.send$('chat-1', 'olá', undefined, 'user-a'))
    ).resolves.toEqual({
      messageId: null,
      blockedReason: 'Vocês precisam estar conectados para trocar mensagens.',
    });
  });

  it('mantém falha genérica sem inventar motivo de bloqueio', async () => {
    const { orchestrator } = setup(
      throwError(() => new Error('transport'))
    );

    await expect(
      firstValueFrom(orchestrator.send$('chat-1', 'olá', undefined, 'user-a'))
    ).resolves.toEqual({
      messageId: null,
      blockedReason: null,
    });
  });

  it('ignora comando vazio sem acionar a facade', async () => {
    const { orchestrator, sendMessage$ } = setup(of('msg-1'));

    await expect(
      firstValueFrom(orchestrator.send$(' ', ' ', undefined, 'user-a'))
    ).resolves.toEqual({
      messageId: null,
      blockedReason: null,
    });

    expect(sendMessage$).not.toHaveBeenCalled();
  });
});
