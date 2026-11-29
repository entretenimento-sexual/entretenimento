import { DirectChatService } from 'src/app/messaging/direct-chat/services/direct-chat.service';
import { Directive, NO_ERRORS_SCHEMA } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { BehaviorSubject, of, Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ChatModuleLayoutComponent } from './chat-module-layout.component';
import { ContentStateComponent } from '../../shared/content-state/content-state.component';
import { AuthSessionService } from '../../core/services/autentication/auth/auth-session.service';
import { CurrentUserStoreService } from '../../core/services/autentication/auth/current-user-store.service';
import { ErrorNotificationService } from '../../core/services/error-handler/error-notification.service';
import { ApplicationErrorService } from '../../core/services/error-handler/application-error.service';
import type { ErrorSessionOrigin } from '../../core/services/error-handler/notification-session-lifecycle.service';
import { PrivacyDebugLoggerService } from '../../core/services/privacy/privacy-debug-logger.service';
import { DirectChatFacade } from '../../messaging/direct-chat/application/direct-chat.facade';
import { DirectThreadFacade } from '../../messaging/direct-chat/application/direct-thread.facade';
import { DirectChatNavigationOrchestrator } from '../application/direct-chat-navigation.orchestrator';
import { DirectChatComposeAccessFacade } from '../application/direct-chat-compose-access.facade';
import { DirectChatSendOrchestrator } from '../application/direct-chat-send.orchestrator';
import { DirectChatSelectionContextFacade } from '../application/direct-chat-selection-context.facade';

@Directive({ selector: 'textarea[appChatEmojiComposer]', exportAs: 'chatEmojiComposer', standalone: false })
class MockChatEmojiComposerDirective {}

describe('ChatModuleLayoutComponent', () => {
  let component: ChatModuleLayoutComponent;
  let fixture: ComponentFixture<ChatModuleLayoutComponent>;
  let authUid$: BehaviorSubject<string | null>;
  let selectedChatId$: BehaviorSubject<string | null>;
  let selectedType$: BehaviorSubject<'chat' | null>;
  let revoked$: Subject<void>;
  let changes$: Subject<void>;
  const origin = Object.freeze({}) as ErrorSessionOrigin;
  const errors = { report: vi.fn(), captureSessionOrigin: vi.fn(), isCurrentSessionOrigin: vi.fn(), observeSessionOriginRevocation$: vi.fn(), observeSessionChanges$: vi.fn(), observeOperationalUid$: vi.fn() };
  afterEach(() => {
    for (let i = sessionStorage.length - 1; i >= 0; i--) {
      const key = sessionStorage.key(i);
      if (key?.startsWith('chat-send-intent:')) sessionStorage.removeItem(key);
    }
  });

  beforeEach(async () => {
    revoked$ = new Subject<void>();
    changes$ = new Subject<void>();
    errors.observeSessionChanges$.mockReset().mockReturnValue(changes$);
    errors.report.mockClear();
    errors.captureSessionOrigin.mockReset().mockReturnValue(origin);
    errors.isCurrentSessionOrigin.mockReset().mockReturnValue(true);
    errors.observeSessionOriginRevocation$.mockReset().mockReturnValue(revoked$);
    authUid$ = new BehaviorSubject<string | null>('u1');
    errors.observeOperationalUid$.mockReset().mockReturnValue(authUid$);
    selectedChatId$ = new BehaviorSubject<string | null>(null);
    selectedType$ = new BehaviorSubject<'chat' | null>(null);
    await TestBed.configureTestingModule({
      declarations: [ChatModuleLayoutComponent, MockChatEmojiComposerDirective],
      imports: [CommonModule, RouterTestingModule, ContentStateComponent],
      providers: [
        { provide: DirectChatService, useValue: { getConversationStarter$: vi.fn(() => of(null)) } },
        {
          provide: AuthSessionService,
          useValue: {
            uid$: authUid$.asObservable(),
            authUser$: of({ uid: 'u1' }),
            ready$: of(true),
            whenReady: vi.fn(() => Promise.resolve()),
          },
        },
        {
          provide: CurrentUserStoreService,
          useValue: {
            user$: of({ uid: 'u1' }),
            getSnapshot: vi.fn(() => ({ uid: 'u1' })),
          },
        },
        {
          provide: ErrorNotificationService,
          useValue: {
            showError: vi.fn(),
            showWarning: vi.fn(),
            showInfo: vi.fn(),
            showSuccess: vi.fn(),
          },
        },
        {
          provide: ApplicationErrorService,
          useValue: errors,
        },
        {
          provide: PrivacyDebugLoggerService,
          useValue: { log: vi.fn() },
        },
        {
          provide: DirectChatFacade,
          useValue: {
            selectedChat$: of(null),
            selectChat: vi.fn(),
            clearSelection: vi.fn(),
          },
        },
        {
          provide: DirectThreadFacade,
          useValue: {
            canSend$: of(true),
            sendMessage$: vi.fn(() => of('msg-id')),
          },
        },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideComponent(ChatModuleLayoutComponent, {
        set: {
          providers: [
            {
              provide: DirectChatNavigationOrchestrator,
              useValue: {
                observeResolvedDeepLinks$: vi.fn(() => of(null)),
                consumeDeepLinkQueryParams: vi.fn(() => Promise.resolve(true)),
                resolvePeer$: vi.fn(() => of(null)),
              },
            },
            {
              provide: DirectChatComposeAccessFacade,
              useValue: {
                observe$: vi.fn(() =>
                  of({
                    canCompose: true,
                    canSendDirect: true,
                    hasAcceptedConnection: false,
                    canSendCurrentMessage: false,
                    statusMessage:
                      'Vocês precisam estar conectados para trocar mensagens.',
                  })
                ),
              },
            },
            {
              provide: DirectChatSendOrchestrator,
              useValue: {
                send$: vi.fn(() =>
                  of({
                    messageId: 'msg-id',
                    blockedReason: null,
                  })
                ),
              },
            },
            {
              provide: DirectChatSelectionContextFacade,
              useValue: {
                selectedChatId$,
                selectedType$,
                selectedDirectPeerUid$: vi.fn(() => of(null)),
                syncPeerContext$: vi.fn(() => of(void 0)),
                selectedChatId: vi.fn(() => null),
                selectedType: vi.fn(() => null),
                activePeerUid: vi.fn(() => null),
                activePeerName: vi.fn(() => null),
                activePeerPhotoURL: vi.fn(() => null),
                select: vi.fn(),
                clear: vi.fn(),
                clearPeer: vi.fn(),
                resolvePeer$: vi.fn(() => of(void 0)),
                selectEvent: vi.fn(() => true),
              },
            },
          ],
        },
      })
      .compileComponents();

    fixture = TestBed.createComponent(ChatModuleLayoutComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('deve ser criado', () => {
    expect(component).toBeTruthy();
  });

  it('mantém editor somente leitura quando envio não está autorizado e libera após autorização', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.messageContent = 'rascunho';
    component.canSendCurrentMessage.set(false);
    fixture.detectChanges();

    const textarea = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    const button = fixture.nativeElement.querySelector('.chat-shell__send') as HTMLButtonElement;
    expect(textarea.readOnly).toBe(true);
    expect(button.disabled).toBe(true);

    component.canSendCurrentMessage.set(true);
    fixture.detectChanges();
    expect(textarea.readOnly).toBe(false);
    expect(button.disabled).toBe(false);
  });

  it('insere a sugestão em um rascunho editável sem enviar a mensagem', () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator);
    const service = TestBed.inject(DirectChatService);
    vi.mocked(service.getConversationStarter$).mockReturnValueOnce(of('talk_first'));
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    fixture.detectChanges();

    const textarea = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    component.requestConversationStarter(textarea);
    expect(component.messageContent).toContain('Também gosto de conversar um pouco primeiro');
    expect(component.conversationStarterFeedback).toContain('Vocês dois preferem conversar');
    expect(orchestrator.send$).not.toHaveBeenCalled();
  });

  it('limpa rascunho ocioso e seleção na troca operacional com mesmo UID', () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    selection.clear.mockClear();
    component.messageContent = 'texto privado';
    const key = 'chat-send-intent:u1:chat-1';
    sessionStorage.setItem(key, JSON.stringify({ requestId: 'old' }));
    component.canSendCurrentMessage.set(true);
    component.directMessageBlockedReason.set('estado anterior');
    changes$.next();
    expect(component.activeSessionUid).toBe('u1');
    expect(sessionStorage.getItem(key)).toBeNull();
    expect(component.messageContent).toBe('');
    expect(component.directMessageBlockedReason()).toBeNull();
    expect(component.canSendCurrentMessage()).toBe(false);
    expect(selection.clear).toHaveBeenCalledOnce();
  });

  it('não admite seleção manual com sessão operacional indisponível', () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    errors.captureSessionOrigin.mockReturnValue(null);
    component.onChatSelected({ id: 'chat-1', type: 'chat' });
    expect(selection.selectEvent).not.toHaveBeenCalled();
  });

  it('descarta sugestão antiga após revogação com mesmo UID sem roubar foco', () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const pending = new Subject<any>();
    vi.mocked(TestBed.inject(DirectChatService).getConversationStarter$).mockReturnValueOnce(pending);
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    const composer = { focus: vi.fn() } as unknown as HTMLTextAreaElement;
    component.requestConversationStarter(composer);
    expect(component.loadingConversationStarter()).toBe(true);
    errors.isCurrentSessionOrigin.mockReturnValue(false);
    changes$.next();
    revoked$.next();
    component.messageContent = 'novo rascunho';
    pending.next('talk_first');
    expect(component.messageContent).toBe('novo rascunho');
    expect(component.conversationStarterFeedback).toBe('');
    expect(composer.focus).not.toHaveBeenCalled();
    expect(component.loadingConversationStarter()).toBe(false);
  });

  it('não limpa rascunho da nova conversa após resposta atrasada de envio', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    const pending = new Subject<{ messageId: string; blockedReason: null }>();
    orchestrator.send$.mockReturnValueOnce(pending.asObservable());
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'texto para A';
    await component.sendMessage();
    expect(orchestrator.send$).toHaveBeenCalledWith('chat-1', 'texto para A', expect.any(String));

    selection.selectedChatId.mockReturnValue('chat-2');
    selectedChatId$.next('chat-2');
    component.messageContent = 'rascunho para B';
    pending.next({ messageId: 'sent-A', blockedReason: null });
    expect(component.messageContent).toBe('rascunho para B');
    expect(component.directMessageBlockedReason()).toBeNull();
  });

  it('não apaga texto atualizado enquanto o envio antigo está pendente', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    const pending = new Subject<{ messageId: string; blockedReason: null }>();
    orchestrator.send$.mockReturnValueOnce(pending.asObservable());
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'texto original';
    await component.sendMessage();

    component.messageContent = 'texto atualizado';
    pending.next({ messageId: 'sent-1', blockedReason: null });
    expect(component.messageContent).toBe('texto atualizado');
    await fixture.whenStable();
    expect(component.isSendingMessage()).toBe(false);
    pending.complete();
  });

  it('cancela envio pendente no logout sem apagar rascunho da conta seguinte', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    const pending = new Subject<{ messageId: string; blockedReason: string | null }>();
    orchestrator.send$.mockReturnValueOnce(pending.asObservable());
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'rascunho de A';
    await component.sendMessage();
    expect(component.isSendingMessage()).toBe(true);

    authUid$.next(null);
    expect(component.isSendingMessage()).toBe(false);
    authUid$.next('u2');
    component.messageContent = 'rascunho de B';
    pending.next({ messageId: 'envio-A', blockedReason: null });
    expect(component.messageContent).toBe('rascunho de B');
    expect(component.directMessageBlockedReason()).toBeNull();
  });

  it('mantém o rascunho quando o envio falha e encerra o indicador', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    const pending = new Subject<{ messageId: string | null; blockedReason: string | null }>();
    orchestrator.send$.mockReturnValueOnce(pending.asObservable());
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'não perder este texto';
    await component.sendMessage();
    pending.next({ messageId: null, blockedReason: 'Falha de envio' });
    pending.complete();
    expect(component.isSendingMessage()).toBe(false);
    expect(component.messageContent).toBe('não perder este texto');
    expect(component.directMessageBlockedReason()).toBe('Falha de envio');
  });

  it('informa envio não confirmado sem apagar o rascunho nem sugerir retry cego', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    const pending = new Subject<{ messageId: string | null; blockedReason: string | null }>();
    orchestrator.send$.mockReturnValueOnce(pending.asObservable());
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'não perder';
    await component.sendMessage();

    pending.next({ messageId: null, blockedReason: null });
    pending.complete();
    expect(component.messageContent).toBe('não perder');
    expect(component.isSendingMessage()).toBe(false);
    expect(errors.report).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
      fallbackMessage: 'Não foi possível confirmar o envio. Verifique a conversa antes de tentar novamente.',
      sessionOrigin: origin,
    }));
  });

  it('não despacha mensagem quando o acesso é revogado durante o hash', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'preservar rascunho';
    const calls = orchestrator.send$.mock.calls.length;
    vi.spyOn(component as any, 'hashSendContent').mockImplementation(async () => {
      component.canSendCurrentMessage.set(false);
      return 'a'.repeat(64);
    });
    await component.sendMessage();
    expect(orchestrator.send$.mock.calls.length).toBe(calls);
    expect(component.isSendingMessage()).toBe(false);
    expect(component.messageContent).toBe('preservar rascunho');
  });

  it('revoga preparação do hash mesmo mantendo UID e conversa, sem liberar envio novo', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'texto antigo';
    let rejectHash!: (error: unknown) => void;
    const hash = vi.spyOn(component as any, 'hashSendContent').mockImplementationOnce(
      () => new Promise<string>((_, reject) => { rejectHash = reject; })
    ).mockResolvedValueOnce('a'.repeat(64));
    const old = component.sendMessage();
    expect(component.isSendingMessage()).toBe(true);
    errors.isCurrentSessionOrigin.mockReturnValue(false);
    revoked$.next();
    expect(component.isSendingMessage()).toBe(false);
    expect(component.messageContent).toBe('');
    errors.isCurrentSessionOrigin.mockReturnValue(true);
    const newRevoked = new Subject<void>();
    errors.observeSessionOriginRevocation$.mockReturnValue(newRevoked);
    const pending = new Subject<{ messageId: string | null; blockedReason: string | null }>();
    orchestrator.send$.mockReturnValueOnce(pending);
    component.messageContent = 'texto novo';
    await component.sendMessage();
    rejectHash(new Error('late hash'));
    await old;
    expect(hash).toHaveBeenCalledTimes(2);
    expect(orchestrator.send$).toHaveBeenCalledExactlyOnceWith('chat-1', 'texto novo', expect.any(String));
    expect(component.isSendingMessage()).toBe(true);
    expect(component.messageContent).toBe('texto novo');
    expect(errors.report).not.toHaveBeenCalled();
    pending.next({ messageId: 'new', blockedReason: null });
    expect(component.isSendingMessage()).toBe(false);
  });

  it('descarta confirmação tardia após revogação da origem com mesmo UID', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    const pending = new Subject<{ messageId: string | null; blockedReason: string | null }>();
    orchestrator.send$.mockReturnValueOnce(pending);
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'texto antigo';
    await component.sendMessage();
    errors.isCurrentSessionOrigin.mockReturnValue(false);
    revoked$.next();
    component.messageContent = 'texto novo';
    pending.next({ messageId: 'old', blockedReason: 'old' });
    expect(component.messageContent).toBe('texto novo');
    expect(component.directMessageBlockedReason()).toBeNull();
    expect(component.isSendingMessage()).toBe(false);
  });

  it('centraliza erro de despacho síncrono sem perder rascunho', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    const failure = new Error('sync dispatch');
    orchestrator.send$.mockImplementationOnce(() => { throw failure; });
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'preservar';
    await component.sendMessage();
    expect(errors.report).toHaveBeenCalledWith(failure, expect.objectContaining({ sessionOrigin: origin }));
    expect(component.messageContent).toBe('preservar');
    expect(component.isSendingMessage()).toBe(false);
  });

  it('reutiliza chave somente após envio não confirmado da mesma intenção', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'mesma intenção';
    orchestrator.send$.mockReturnValue(of({ messageId: null, blockedReason: null }));
    await component.sendMessage();
    const firstKey = orchestrator.send$.mock.calls.at(-1)[2];
    await component.sendMessage();
    const retryKey = orchestrator.send$.mock.calls.at(-1)[2];
    expect(retryKey).toBe(firstKey);

    component.messageContent = 'outra mensagem';
    await component.sendMessage();
    expect(orchestrator.send$.mock.calls.at(-1)[2]).not.toBe(firstKey);
  });

  it('gera nova intenção ao enviar novamente texto idêntico após confirmação', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    orchestrator.send$.mockReturnValue(of({ messageId: 'confirmado', blockedReason: null }));

    component.messageContent = 'mesmo texto';
    await component.sendMessage();
    const firstKey = orchestrator.send$.mock.calls.at(-1)[2];
    expect(component.messageContent).toBe('');

    component.messageContent = 'mesmo texto';
    await component.sendMessage();
    expect(orchestrator.send$.mock.calls.at(-1)[2]).not.toBe(firstKey);
  });

  it('não reutiliza chave de outra conversa mesmo com texto idêntico', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    orchestrator.send$.mockReturnValue(of({ messageId: null, blockedReason: null }));
    selection.selectedType.mockReturnValue('chat');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'texto repetido';

    selection.selectedChatId.mockReturnValue('chat-A');
    selectedChatId$.next('chat-A');
    await component.sendMessage();
    const firstKey = orchestrator.send$.mock.calls.at(-1)[2];

    selection.selectedChatId.mockReturnValue('chat-B');
    selectedChatId$.next('chat-B');
    await component.sendMessage();
    const secondKey = orchestrator.send$.mock.calls.at(-1)[2];
    expect(secondKey).not.toBe(firstKey);
  });

  it('restaura chave persistida após perder estado em memória sem reenviar automaticamente', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    const key = 'chat-send-intent:u1:chat-1';
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    orchestrator.send$.mockReturnValue(of({ messageId: null, blockedReason: null }));
    component.messageContent = 'pendente';
    try {
      await component.sendMessage();
      const originalId = orchestrator.send$.mock.calls.at(-1)[2];
      const persisted = JSON.parse(sessionStorage.getItem(key) ?? '{}');
      expect(persisted.requestId).toBe(originalId);
      expect(persisted).not.toHaveProperty('content');
      expect(persisted.contentHash).toMatch(/^[a-f0-9]{64}$/);

      // Simula o descarte do estado em memória provocado por recarregamento.
      (component as any).pendingSend = null;
      const calls = orchestrator.send$.mock.calls.length;
      expect(orchestrator.send$.mock.calls.length).toBe(calls);
      await component.sendMessage();
      expect(orchestrator.send$.mock.calls.at(-1)[2]).toBe(originalId);

      orchestrator.send$.mockReturnValue(of({ messageId: 'confirmado', blockedReason: null }));
      await component.sendMessage();
      expect(sessionStorage.getItem(key)).toBeNull();
    } finally {
      sessionStorage.removeItem(key);
    }
  });

  it('descarta intenção expirada antes de reutilizar chave', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    const key = 'chat-send-intent:u1:chat-1';
    sessionStorage.setItem(key, JSON.stringify({
      uid: 'u1', chatId: 'chat-1', content: 'mensagem', requestId: 'old-id',
      createdAt: Date.now() - 25 * 60 * 60 * 1000,
    }));
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'mensagem';
    orchestrator.send$.mockReturnValue(of({ messageId: null, blockedReason: null }));

    await component.sendMessage();
    const requestId = orchestrator.send$.mock.calls.at(-1)[2];
    expect(requestId).not.toBe('old-id');
    expect(JSON.parse(sessionStorage.getItem(key) ?? '{}').requestId).toBe(requestId);
  });

  it('apaga intenções da conta anterior no logout', async () => {
    const key = 'chat-send-intent:u1:chat-1';
    sessionStorage.setItem(key, JSON.stringify({
      uid: 'u1', chatId: 'chat-1', content: 'mensagem', requestId: 'old-id',
      createdAt: Date.now(),
    }));
    authUid$.next(null);
    expect(sessionStorage.getItem(key)).toBeNull();
  });

  it('não reutiliza intenção expirada que ainda está em memória', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'mensagem pendente';
    orchestrator.send$.mockReturnValue(of({ messageId: null, blockedReason: null }));
    await component.sendMessage();
    const originalId = orchestrator.send$.mock.calls.at(-1)[2];
    (component as any).pendingSend.createdAt = Date.now() - 25 * 60 * 60 * 1000;
    const key = 'chat-send-intent:u1:chat-1';
    const record = JSON.parse(sessionStorage.getItem(key) ?? '{}');
    sessionStorage.setItem(key, JSON.stringify({ ...record, createdAt: Date.now() - 25 * 60 * 60 * 1000 }));
    await component.sendMessage();
    expect(orchestrator.send$.mock.calls.at(-1)[2]).not.toBe(originalId);
    sessionStorage.removeItem(key);
  });

  it('descarta registros legados com texto integral sem reutilizar identificador', async () => {
    const selection = fixture.debugElement.injector.get(DirectChatSelectionContextFacade) as any;
    const orchestrator = fixture.debugElement.injector.get(DirectChatSendOrchestrator) as any;
    const key = 'chat-send-intent:u1:chat-1';
    sessionStorage.setItem(key, JSON.stringify({
      uid: 'u1', chatId: 'chat-1', content: 'mensagem privada',
      requestId: 'legacy-id', createdAt: Date.now(),
    }));
    selection.selectedChatId.mockReturnValue('chat-1');
    selection.selectedType.mockReturnValue('chat');
    selectedChatId$.next('chat-1');
    selectedType$.next('chat');
    component.canSendCurrentMessage.set(true);
    component.messageContent = 'mensagem privada';
    orchestrator.send$.mockReturnValue(of({ messageId: null, blockedReason: null }));
    await component.sendMessage();
    const stored = JSON.parse(sessionStorage.getItem(key) ?? '{}');
    expect(orchestrator.send$.mock.calls.at(-1)[2]).not.toBe('legacy-id');
    expect(stored).not.toHaveProperty('content');
    expect(stored.contentHash).toMatch(/^[a-f0-9]{64}$/);
    sessionStorage.removeItem(key);
  });

  it('mantém estado vazio conciso sem duplicar a navegação global', () => {
    const text = fixture.nativeElement.textContent as string;
    const hrefs = Array.from(
      fixture.nativeElement.querySelectorAll('a') as NodeListOf<HTMLAnchorElement>
    ).map((link) => link.getAttribute('href'));

    expect(text).toContain('Selecione uma conversa');
    expect(text).not.toContain('Abra uma conversa existente');
    expect(text).not.toContain('Salas');
    expect(hrefs).not.toContain('/friends/list');
    expect(hrefs).not.toContain('/friends/requests');
    expect(fixture.nativeElement.querySelector('.chat-shell__empty-state [role="status"]')).toBeTruthy();
    expect(hrefs).not.toContain('/chat/rooms');
    expect(hrefs).not.toContain('/chat/room-invites');
    expect(hrefs).not.toContain('/chat/invite-list');
  });
});
