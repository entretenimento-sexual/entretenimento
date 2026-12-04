import { BehaviorSubject, firstValueFrom, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { DirectReceiptsService } from './direct-receipts.service';

describe('DirectReceiptsService', () => {
  function setup(updateResult = of(void 0)) {
    const updateMessageStatus = vi.fn((_chatId: string, _messageId: string, _status: string) => updateResult as any);
    const report = vi.fn();
    const sessionChanges = new Subject<void>();
    const log = vi.fn();
    const uid = new BehaviorSubject<string | null>('me');
    const canListen = new BehaviorSubject(true);
    const destroyCallbacks: Array<() => void> = [];
    const destroyRef = {
      onDestroy: (callback: () => void) => {
        destroyCallbacks.push(callback);
        return () => {
          const index = destroyCallbacks.indexOf(callback);
          if (index >= 0) destroyCallbacks.splice(index, 1);
        };
      },
    };
    const destroy = () => {
      for (const callback of [...destroyCallbacks]) callback();
      destroyCallbacks.length = 0;
    };

    const service = new DirectReceiptsService(
      { updateMessageStatus } as any,
      { report, observeSessionChanges$: () => sessionChanges.asObservable() } as any,
      { log } as any,
      {
        authUid$: uid.asObservable(),
        canListenRealtime$: canListen.asObservable(),
      } as any,
      destroyRef as any
    );

    return { service, updateMessageStatus, report, log, uid, canListen, sessionChanges, destroy };
  }

  it('encerra o listener de sessão quando o injector destrói o serviço', () => {
    const { uid, canListen, destroy } = setup();
    expect(uid.observers.length).toBe(1);
    expect(canListen.observers.length).toBe(1);
    destroy();
    expect(uid.observers.length).toBe(0);
    expect(canListen.observers.length).toBe(0);
  });

  it('avança sent para delivered e delivered para read', async () => {
    const { service, updateMessageStatus } = setup();

    const count = await firstValueFrom(
      service.markDeliveredAsRead$('chat-1', 'me', [
        {
          id: 'm1',
          senderId: 'peer',
          status: 'sent',
        } as any,
        {
          id: 'm2',
          senderId: 'peer',
          status: 'delivered',
        } as any,
        {
          id: 'm3',
          senderId: 'me',
          status: 'sent',
        } as any,
      ])
    );

    expect(count).toBe(2);
    expect(updateMessageStatus).toHaveBeenNthCalledWith(
      1,
      'chat-1',
      'm1',
      'delivered',
      'me'
    );
    expect(updateMessageStatus).toHaveBeenNthCalledWith(
      2,
      'chat-1',
      'm2',
      'read',
      'me'
    );
  });

  it('mantém falha de update como best-effort e diagnostica silenciosamente', async () => {
    const error = new Error('receipt failed');
    const { service, report } = setup(throwError(() => error));

    const count = await firstValueFrom(
      service.markDeliveredAsRead$('chat-1', 'me', [
        {
          id: 'm1',
          senderId: 'peer',
          status: 'sent',
        } as any,
      ])
    );

    expect(count).toBe(0);
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith(error, {
      feature: 'direct-receipts',
      operation:
        'DirectReceiptsService.markDeliveredAsRead$.updateMessageStatus',
      fallbackMessage:
        'Não foi possível concluir uma atualização interna de recibo.',
      presentation: { surface: 'none', severity: 'error' },
      metadata: {
        scope: 'DirectReceiptsService',
        context:
          'DirectReceiptsService.markDeliveredAsRead$.updateMessageStatus',
        chatId: 'chat-1',
        messageId: 'm1',
        nextStatus: 'delivered',
      },
    });
  });

  it('conta somente gravações confirmadas e não anuncia falhas como sucesso', async () => {
    const { service, updateMessageStatus, report, log } = setup();
    const error = new Error('permission-denied');
    updateMessageStatus.mockImplementation((_chatId: string, messageId: string) =>
      messageId === 'm2' ? throwError(() => error) : of(void 0)
    );
    const count = await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', [
      { id: 'm1', senderId: 'peer', status: 'sent' } as any,
      { id: 'm2', senderId: 'peer', status: 'delivered' } as any,
    ]));
    expect(count).toBe(1);
    expect(report).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith('chat', 'DirectReceiptsService: markDeliveredAsRead$', {
      chatId: 'chat-1',
      attemptedCount: 2,
      confirmedCount: 1,
      deliveredCount: 1,
      readCount: 0,
    });
  });

  it('não duplica diagnóstico já registrado no ChatService', async () => {
    const diagnosed = Object.assign(new Error('already diagnosed'), {
      chatApplicationErrorReported: true,
    });
    const { service, report } = setup(throwError(() => diagnosed));
    const count = await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', [
      { id: 'm1', senderId: 'peer', status: 'sent' } as any,
    ]));
    expect(count).toBe(0);
    expect(report).not.toHaveBeenCalled();
  });

  it('ignora mensagens apagadas, recibos terminais e IDs duplicados', async () => {
    const { service, updateMessageStatus } = setup();
    const count = await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', [
      { id: 'deleted', senderId: 'peer', status: 'sent', deleted: true } as any,
      { id: 'read', senderId: 'peer', status: 'read' } as any,
      { id: 'legacy-no-status', senderId: 'peer' } as any,
      { id: 'owned', senderId: 'peer', senderUid: 'me', status: 'sent' } as any,
      { id: 'm1', senderId: 'peer', status: 'sent' } as any,
      { id: 'm1', senderId: 'peer', status: 'sent' } as any,
    ]));
    expect(count).toBe(1);
    expect(updateMessageStatus).toHaveBeenCalledTimes(1);
    expect(updateMessageStatus).toHaveBeenCalledWith('chat-1', 'm1', 'delivered', 'me');
  });

  it('ignora autoria ausente, divergente e destinatário incompatível', async () => {
    const { service, updateMessageStatus } = setup();
    const count = await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', [
      { id: 'missing', status: 'sent' },
      { id: 'conflict', senderId: 'peer', senderUid: 'third', status: 'sent' },
      { id: 'null', senderId: null, senderUid: 'peer', status: 'sent' },
      { id: 'wrong-recipient', senderId: 'peer', recipientUid: 'third', status: 'sent' },
      { id: 'legacy', senderUid: 'peer', status: 'sent' },
    ] as any));
    expect(count).toBe(1);
    expect(updateMessageStatus).toHaveBeenCalledTimes(1);
    expect(updateMessageStatus).toHaveBeenCalledWith('chat-1', 'legacy', 'delivered', 'me');
  });

  it('coalesce chamadas simultâneas para a mesma transição enquanto aguarda confirmação', async () => {
    const { service, updateMessageStatus } = setup();
    const pending = new Subject<void>();
    updateMessageStatus.mockReturnValue(pending.asObservable());
    const counts: number[] = [];
    const messages = [{ id: 'm1', senderId: 'peer', status: 'sent' } as any];
    const subscription = service.markDeliveredAsRead$('chat-1', 'me', messages)
      .subscribe((count: number) => counts.push(count));
    expect(updateMessageStatus).toHaveBeenCalledTimes(1);
    const duplicateCount = await firstValueFrom(
      service.markDeliveredAsRead$('chat-1', 'me', messages)
    );
    expect(duplicateCount).toBe(0);
    expect(updateMessageStatus).toHaveBeenCalledTimes(1);
    pending.next();
    pending.complete();
    expect(counts).toEqual([1]);
    subscription.unsubscribe();
  });

  it('não bloqueia delivered -> read quando a confirmação de delivered ainda está pendente', () => {
    const { service, updateMessageStatus } = setup();
    const delivered = new Subject<void>();
    const read = new Subject<void>();
    updateMessageStatus.mockImplementation((_chat: string, _id: string, status: string) =>
      status === 'delivered' ? delivered.asObservable() : read.asObservable()
    );
    const counts: number[] = [];
    const subA = service.markDeliveredAsRead$('chat-1', 'me', [
      { id: 'm1', senderId: 'peer', status: 'sent' } as any,
    ]).subscribe((count: number) => counts.push(count));
    const subB = service.markDeliveredAsRead$('chat-1', 'me', [
      { id: 'm1', senderId: 'peer', status: 'delivered' } as any,
    ]).subscribe((count: number) => counts.push(count));
    expect(updateMessageStatus).toHaveBeenCalledTimes(2);
    delivered.next();
    delivered.complete();
    read.next();
    read.complete();
    expect(counts).toEqual([1, 1]);
    subA.unsubscribe();
    subB.unsubscribe();
  });

  it('encerra recibo pendente sem erro visível após revogação de acesso', () => {
    const { service, updateMessageStatus, report, canListen } = setup();
    const pending = new Subject<void>();
    updateMessageStatus.mockReturnValue(pending.asObservable());
    const counts: number[] = [];
    const sub = service.markDeliveredAsRead$('chat-1', 'me', [
      { id: 'm1', senderId: 'peer', status: 'sent' } as any,
    ]).subscribe((count: number) => counts.push(count));
    canListen.next(false);
    pending.error(new Error('revoked'));
    expect(counts).toEqual([]);
    expect(report).not.toHaveBeenCalled();
    sub.unsubscribe();
  });

  it('não atualiza recibos quando o UID fornecido pertence a outra sessão', async () => {
    const { service, uid, updateMessageStatus } = setup();
    uid.next('other-user');
    const count = await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', [
      { id: 'm1', senderId: 'peer', status: 'sent' } as any,
    ]));
    expect(count).toBe(0);
    expect(updateMessageStatus).not.toHaveBeenCalled();
  });

  it('descarta atualização de recibo pendente após troca A para B', () => {
    const { service, uid, updateMessageStatus } = setup();
    const pending = new Subject<void>();
    updateMessageStatus.mockReturnValue(pending.asObservable());
    const counts: number[] = [];
    const sub = service.markDeliveredAsRead$('chat-1', 'me', [
      { id: 'm1', senderId: 'peer', status: 'sent' } as any,
    ]).subscribe((count: number) => counts.push(count));
    expect(updateMessageStatus).toHaveBeenCalledTimes(1);
    uid.next('other-user');
    pending.next();
    pending.complete();
    expect(counts).toEqual([]);
    sub.unsubscribe();
  });

  it('limita a cinco escritas simultâneas mesmo com cinquenta mensagens', () => {
    const { service, updateMessageStatus } = setup();
    const pending = Array.from({ length: 50 }, () => new Subject<void>());
    let requested = 0;
    updateMessageStatus.mockImplementation(() => pending[requested++].asObservable());
    const messages = Array.from({ length: 50 }, (_, index) => ({
      id: `msg-${index}`, senderId: 'peer', status: 'sent',
    })) as any;
    const counts: number[] = [];
    const subscription = service.markDeliveredAsRead$('chat-1', 'me', messages)
      .subscribe(count => counts.push(count));

    expect(requested).toBe(5);
    for (let index = 0; index < 50; index += 1) {
      pending[index].next();
      pending[index].complete();
      expect(requested).toBe(Math.min(50, index + 6));
    }
    expect(counts).toEqual([50]);
    expect(updateMessageStatus).toHaveBeenCalledTimes(50);
    subscription.unsubscribe();
  });

  it('revogação cancela escritas pendentes e não inicia itens enfileirados', () => {
    const { service, updateMessageStatus, canListen } = setup();
    const pending = new Subject<void>();
    updateMessageStatus.mockReturnValue(pending.asObservable());
    const messages = Array.from({ length: 25 }, (_, index) => ({
      id: `pending-${index}`, senderId: 'peer', status: 'sent',
    })) as any;
    const counts: number[] = [];
    const subscription = service.markDeliveredAsRead$('chat-1', 'me', messages)
      .subscribe(value => counts.push(value));

    expect(updateMessageStatus).toHaveBeenCalledTimes(5);
    canListen.next(false);
    expect(pending.observers.length).toBe(0);
    pending.next();
    pending.complete();
    expect(updateMessageStatus).toHaveBeenCalledTimes(5);
    expect(counts).toEqual([]);
    subscription.unsubscribe();
  });

  it('deduplica confirmação em snapshots antigos e mantém avanço para read', async () => {
    const { service, updateMessageStatus } = setup();
    const sent = [{ id: 'repeat', senderId: 'peer', status: 'sent' }] as any;
    const delivered = [{ id: 'repeat', senderId: 'peer', status: 'delivered' }] as any;
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', sent))).toBe(1);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', sent))).toBe(0);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', delivered))).toBe(1);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', delivered))).toBe(0);
    expect(updateMessageStatus).toHaveBeenCalledTimes(2);
  });

  it('não reutiliza confirmação depois de troca de UID', async () => {
    const { service, updateMessageStatus, uid } = setup();
    const messages = [{ id: 'session-msg', senderId: 'peer', status: 'sent' }] as any;
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', messages))).toBe(1);
    uid.next(null);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', messages))).toBe(0);
    uid.next('me');
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', messages))).toBe(1);
    expect(updateMessageStatus).toHaveBeenCalledTimes(2);
  });

  it('limpa confirmação no logout mesmo sem operação durante a sessão encerrada', async () => {
    const { service, updateMessageStatus, uid } = setup();
    const messages = [{ id: 'logout-msg', senderId: 'peer', status: 'sent' }] as any;
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', messages))).toBe(1);
    uid.next(null);
    uid.next('me');
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', messages))).toBe(1);
    expect(updateMessageStatus).toHaveBeenCalledTimes(2);
  });

  it('invalida confirmações e comandos diferidos em nova sessão com mesmo UID', async () => {
    const { service, sessionChanges, updateMessageStatus } = setup();
    const messages = [{ id: 'same-uid', senderId: 'peer', status: 'sent' }] as any;
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', messages))).toBe(1);
    const old$ = service.markDeliveredAsRead$('chat-1', 'me', messages);
    sessionChanges.next();
    expect(await firstValueFrom(old$)).toBe(0);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', messages))).toBe(1);
    expect(updateMessageStatus).toHaveBeenCalledTimes(2);
  });

  it('cancela lotes ativos e enfileirados após mudança operacional com mesmo UID', async () => {
    const { service, sessionChanges, updateMessageStatus, report } = setup();
    const pending = new Subject<void>();
    updateMessageStatus.mockReturnValue(pending.asObservable());
    const messages = Array.from({ length: 10 }, (_, i) =>
      ({ id: 'session-' + i, senderId: 'peer', status: 'sent' }) as any);
    const next = vi.fn();
    const a = service.markDeliveredAsRead$('chat-1', 'me', messages).subscribe(next);
    const b = service.markDeliveredAsRead$('chat-2', 'me', messages).subscribe(next);
    expect(updateMessageStatus).toHaveBeenCalledTimes(5);
    sessionChanges.next();
    pending.error(new Error('old session'));
    await Promise.resolve();
    expect(pending.observers).toHaveLength(0);
    expect(updateMessageStatus).toHaveBeenCalledTimes(5);
    expect(next).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
    updateMessageStatus.mockReturnValue(of(void 0));
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', messages))).toBe(10);
    expect(updateMessageStatus).toHaveBeenCalledTimes(15);
    a.unsubscribe();
    b.unsubscribe();
  });

  it('falha de escrita não ativa deduplicação temporal', async () => {
    const { service, updateMessageStatus } = setup();
    updateMessageStatus.mockImplementationOnce(() => throwError(() => new Error('offline')));
    const messages = [{ id: 'retry-msg', senderId: 'peer', status: 'sent' }] as any;
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', messages))).toBe(0);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', messages))).toBe(1);
    expect(updateMessageStatus).toHaveBeenCalledTimes(2);
  });

  it('bloqueio, desbloqueio e reconexão não duplicam escritas ou listeners', async () => {
    const { service, updateMessageStatus, uid, canListen, destroy } = setup();
    const oldWrite = new Subject<void>();
    updateMessageStatus.mockReturnValueOnce(oldWrite.asObservable());
    const sent = [{ id: 'lifecycle', senderId: 'peer', status: 'sent' }] as any;
    const delivered = [{ id: 'lifecycle', senderId: 'peer', status: 'delivered' }] as any;
    const previousResults: number[] = [];

    const previous = service.markDeliveredAsRead$('chat-1', 'me', sent)
      .subscribe(count => previousResults.push(count));
    expect(updateMessageStatus).toHaveBeenCalledTimes(1);
    expect(oldWrite.observers.length).toBe(1);

    // A revogação cancela o envio em curso e não apresenta sucesso tardio.
    canListen.next(false);
    expect(oldWrite.observers.length).toBe(0);
    oldWrite.next();
    oldWrite.complete();
    expect(previousResults).toEqual([]);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', sent))).toBe(0);
    expect(updateMessageStatus).toHaveBeenCalledTimes(1);

    // Só após autorização novamente válida pode surgir uma nova tentativa.
    canListen.next(true);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', sent))).toBe(1);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', sent))).toBe(0);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', delivered))).toBe(1);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', delivered))).toBe(0);
    expect(updateMessageStatus).toHaveBeenCalledTimes(3);

    // Múltiplas reconexões não criam observadores permanentes adicionais.
    canListen.next(false);
    canListen.next(true);
    uid.next(null);
    uid.next('me');
    expect(uid.observers.length).toBe(1);
    expect(canListen.observers.length).toBe(1);
    previous.unsubscribe();
    destroy();
    expect(uid.observers.length).toBe(0);
    expect(canListen.observers.length).toBe(0);
  });

  it('não deixa recibos já confirmados ocuparem o limite à frente de mensagens novas', async () => {
    const { service, updateMessageStatus } = setup();
    const old = Array.from({ length: 50 }, (_, i) => ({
      id: 'old-' + i, senderId: 'peer', status: 'sent',
    })) as any[];
    const fresh = { id: 'fresh', senderId: 'peer', status: 'sent' } as any;
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', old))).toBe(50);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', [...old, fresh]))).toBe(1);
    expect(updateMessageStatus).toHaveBeenCalledTimes(51);
    expect(updateMessageStatus).toHaveBeenLastCalledWith('chat-1', 'fresh', 'delivered', 'me');
  });

  it('não deixa recibos em voo ocuparem o limite de uma nova chamada', async () => {
    const { service, updateMessageStatus } = setup();
    const pending = new Subject<void>();
    const old = Array.from({ length: 5 }, (_, i) => ({
      id: 'pending-' + i, senderId: 'peer', status: 'sent',
    })) as any[];
    updateMessageStatus.mockImplementation((_chatId: string, id: string) =>
      id.startsWith('pending-') ? pending.asObservable() : of(void 0));
    const first = service.markDeliveredAsRead$('chat-1', 'me', old).subscribe();
    const fresh = Array.from({ length: 50 }, (_, i) => ({
      id: 'fresh-' + i, senderId: 'peer', status: 'sent',
    })) as any[];
    const second = firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', [...old, ...fresh]));
    expect(updateMessageStatus).toHaveBeenCalledTimes(5);
    pending.next();
    pending.complete();
    expect(await second).toBe(50);
    expect(updateMessageStatus).toHaveBeenCalledTimes(55);
    first.unsubscribe();
  });

  it('limita cinco gravações no conjunto de lotes e conversas e deduplica itens na fila', async () => {
    const { service, updateMessageStatus } = setup();
    const pending = Array.from({ length: 10 }, () => new Subject<void>());
    let started = 0;
    updateMessageStatus.mockImplementation(() => pending[started++].asObservable());
    const make = (prefix: string) => Array.from({ length: 5 }, (_, i) =>
      ({ id: prefix + i, senderId: 'peer', status: 'sent' }) as any);
    const a = make('a'), b = make('b');
    const first = firstValueFrom(service.markDeliveredAsRead$('chat-1', 'me', a));
    const second = firstValueFrom(service.markDeliveredAsRead$('chat-2', 'me', b));
    expect(started).toBe(5);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-2', 'me', b))).toBe(0);
    expect(started).toBe(5);
    for (let i = 0; i < 10; i++) {
      pending[i].next();
      pending[i].complete();
      expect(started).toBe(Math.min(10, i + 6));
    }
    expect(await first).toBe(5);
    expect(await second).toBe(5);
  });

  it('revogação global cancela lotes ativos e em espera sem despachar no teardown', async () => {
    const { service, updateMessageStatus, uid, canListen } = setup();
    const pending = new Subject<void>();
    updateMessageStatus.mockReturnValue(pending.asObservable());
    const messages = Array.from({ length: 10 }, (_, i) =>
      ({ id: 'msg-' + i, senderId: 'peer', status: 'sent' }) as any);
    const values: number[] = [];
    const first = service.markDeliveredAsRead$('chat-1', 'me', messages).subscribe(v => values.push(v));
    const second = service.markDeliveredAsRead$('chat-2', 'me', messages).subscribe(v => values.push(v));
    expect(updateMessageStatus).toHaveBeenCalledTimes(5);
    canListen.next(false);
    uid.next(null);
    pending.next();
    pending.complete();
    await Promise.resolve();
    expect(updateMessageStatus).toHaveBeenCalledTimes(5);
    expect(pending.observers).toHaveLength(0);
    expect(values).toEqual([]);
    uid.next('me');
    canListen.next(true);
    updateMessageStatus.mockReturnValue(of(void 0));
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-2', 'me', messages))).toBe(10);
    first.unsubscribe();
    second.unsubscribe();
  });

  it('cancelamento de um consumidor não despacha sua fila e libera capacidade para outro', async () => {
    const { service, updateMessageStatus } = setup();
    const pending = new Subject<void>();
    updateMessageStatus.mockImplementation((chatId: string) =>
      chatId === 'chat-1' ? pending.asObservable() : of(void 0));
    const messages = Array.from({ length: 10 }, (_, i) =>
      ({ id: 'msg-' + i, senderId: 'peer', status: 'sent' }) as any);
    const cancelled: number[] = [];
    const first = service.markDeliveredAsRead$('chat-1', 'me', messages).subscribe(v => cancelled.push(v));
    const second = firstValueFrom(service.markDeliveredAsRead$('chat-2', 'me', messages));
    expect(updateMessageStatus).toHaveBeenCalledTimes(5);
    first.unsubscribe();
    expect(await second).toBe(10);
    expect(cancelled).toEqual([]);
    expect(updateMessageStatus.mock.calls.filter(([chat]) => chat === 'chat-1')).toHaveLength(5);
    expect(pending.observers).toHaveLength(0);
  });

  it('destruição do serviço cancela todos os lotes e impede novas gravações', async () => {
    const { service, updateMessageStatus, destroy } = setup();
    const pending = new Subject<void>();
    updateMessageStatus.mockReturnValue(pending.asObservable());
    const messages = Array.from({ length: 8 }, (_, i) =>
      ({ id: 'msg-' + i, senderId: 'peer', status: 'sent' }) as any);
    const counts: number[] = [];
    const first = service.markDeliveredAsRead$('chat-1', 'me', messages).subscribe(v => counts.push(v));
    const second = service.markDeliveredAsRead$('chat-2', 'me', messages).subscribe(v => counts.push(v));
    destroy();
    await Promise.resolve();
    expect(updateMessageStatus).toHaveBeenCalledTimes(5);
    expect(pending.observers).toHaveLength(0);
    expect(counts).toEqual([]);
    expect(await firstValueFrom(service.markDeliveredAsRead$('chat-3', 'me', messages))).toBe(0);
    first.unsubscribe();
    second.unsubscribe();
  });

  it('ignora input inválido sem tocar no adapter', async () => {
    const { service, updateMessageStatus, report } = setup();

    const count = await firstValueFrom(
      service.markDeliveredAsRead$(' ', 'me', [])
    );

    expect(count).toBe(0);
    expect(updateMessageStatus).not.toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });
});
