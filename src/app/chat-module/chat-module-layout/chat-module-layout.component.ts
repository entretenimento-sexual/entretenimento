// src/app/chat-module/chat-module-layout/chat-module-layout.component.ts
// ============================================================================
// CHAT MODULE LAYOUT COMPONENT
//
// Responsabilidades desta versão:
// - manter o shell principal do módulo de chat;
// - receber seleção de conversa direta;
// - aceitar deep-link por query params: openChatId / withUser;
// - delegar comandos de envio direto ao DirectChatSendOrchestrator;
// - usar AuthSessionService como fonte canônica da sessão;
// - delegar seleção/contexto do peer ao DirectChatSelectionContextFacade;
// - bloquear preventivamente envio direto sem conexão aceita;
// - manter feedback de envio acessível e claro;
// - usar PrivacyDebugLoggerService para logs de debug.
//
// Segurança:
// - o frontend NÃO é autoridade para permissão;
// - Cloud Functions continuam sendo a barreira real;
// - o bloqueio local é apenas UX preventiva;
// - envio direto continua passando pelo backend;
// - Salas não participam do shell ativo de mensageria.
//
// Supressões explícitas mantidas:
// 1) não usa route userId como chatId;
// 2) não reaplica deep-link indefinidamente;
// 3) não mantém sidebar interna duplicando perfil/salas fora da lista;
// 4) não usa ngSrc no avatar do header para evitar warning de proporção;
// 5) /chat/rooms permanece isolado como histórico/encerramento.
// ============================================================================
import {
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';

import { ActivatedRoute } from '@angular/router';
import {
  EMPTY,
  Observable,
  defer,
  firstValueFrom,
  from,
  merge,
  of,
} from 'rxjs';

import {
  catchError,
  distinctUntilChanged,
  finalize,
  filter,
  takeUntil,
  take,
  map,
  shareReplay,
  tap,
} from 'rxjs/operators';

import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';

import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import { ApplicationErrorService } from 'src/app/core/services/error-handler/application-error.service';
import { PrivacyDebugLoggerService } from 'src/app/core/services/privacy/privacy-debug-logger.service';

import {
  DIRECT_CHAT_MAX_MESSAGE_LENGTH,
  directMessageLength,
  isDirectMessageNearLimit,
  isDirectMessageTooLong,
  normalizeDirectMessageContent,
  trimDirectMessageContent,
} from '../policies/direct-chat-composer.policy';
import { resolveConversationPace } from 'src/app/preferences/catalogs/conversation-pace.catalog';
import { DirectChatService } from 'src/app/messaging/direct-chat/services/direct-chat.service';
import { DirectChatNavigationOrchestrator } from '../application/direct-chat-navigation.orchestrator';
import { DirectChatComposeAccessFacade } from '../application/direct-chat-compose-access.facade';
import { DirectChatSendOrchestrator } from '../application/direct-chat-send.orchestrator';
import {
  DirectChatSelectionContextFacade,
  DirectChatSelectionEvent,
  DirectChatSelectionType,
} from '../application/direct-chat-selection-context.facade';

@Component({
  selector: 'app-chat-module-layout',
  templateUrl: './chat-module-layout.component.html',
  styleUrls: ['./chat-module-layout.component.css'],
  providers: [DirectChatNavigationOrchestrator, DirectChatComposeAccessFacade, DirectChatSendOrchestrator, DirectChatSelectionContextFacade],
  standalone: false,
})
export class ChatModuleLayoutComponent implements OnInit {
  // ---------------------------------------------------------------------------
  // Injects
  // ---------------------------------------------------------------------------
  private readonly destroyRef = inject(DestroyRef);

  private readonly authSession = inject(AuthSessionService);

  private readonly navigationOrchestrator = inject(DirectChatNavigationOrchestrator);
  private readonly composeAccessFacade = inject(DirectChatComposeAccessFacade);
  private readonly directChat = inject(DirectChatService);
  private readonly sendOrchestrator = inject(DirectChatSendOrchestrator);
  private readonly selectionContext = inject(DirectChatSelectionContextFacade);

  private readonly route = inject(ActivatedRoute);

  private readonly errorNotifier = inject(ErrorNotificationService);
  private readonly applicationError = inject(ApplicationErrorService);
  private readonly privacyDebug = inject(PrivacyDebugLoggerService);

  // ---------------------------------------------------------------------------
  // Internal reactive state
  // ---------------------------------------------------------------------------

  readonly isSendingMessage = signal(false);
  private activeSend: object | null = null;
  private activeStarter: object | null = null;
  readonly loadingConversationStarter = signal(false);
  private readonly starterFeedback = signal<{ chatId: string; uid: string; message: string } | null>(null);

  get conversationStarterFeedback(): string {
    const feedback = this.starterFeedback();
    return feedback && feedback.chatId === this.selectedChatId &&
      feedback.uid === this.activeSessionUid ? feedback.message : '';
  }

  get canRequestConversationStarter(): boolean {
    return this.selectedType === 'chat' && !!this.selectedChatId && this.canSendCurrentMessage() &&
      !this.isSendingMessage() && !this.trimmedMessageContent;
  }

  requestConversationStarter(composer: HTMLTextAreaElement): void {
    const chatId = this.selectedChatId;
    const uid = this.activeSessionUid;
    if (!chatId || !uid || !this.canRequestConversationStarter || this.loadingConversationStarter()) return;

    const origin = this.applicationError.captureSessionOrigin();
    if (!origin || !this.applicationError.isCurrentSessionOrigin(origin)) return;
    const reservation = {};
    this.activeStarter = reservation;
    const isCurrent = () => this.activeStarter === reservation &&
      !this.destroyRef.destroyed && this.applicationError.isCurrentSessionOrigin(origin) &&
      this.selectedChatId === chatId && this.selectedType === 'chat' && this.activeSessionUid === uid;
    this.starterFeedback.set(null);
    this.loadingConversationStarter.set(true);
    defer(() => this.directChat.getConversationStarter$(chatId)).pipe(
      take(1),
      takeUntil(this.applicationError.observeSessionOriginRevocation$(origin)),
      takeUntil(this.selectedChatId$.pipe(filter((id) => id !== chatId))),
      takeUntil(this.currentUid$.pipe(filter((activeUid) => activeUid !== uid))),
      takeUntil(this.selectedType$.pipe(filter((type) => type !== 'chat'))),
      takeUntilDestroyed(this.destroyRef),
      catchError((error) => {
        const message = 'Não foi possível buscar uma sugestão agora.';
        if (isCurrent()) this.starterFeedback.set({ chatId, uid, message });
        this.applicationError.report(error, {
          feature: 'direct-chat', operation: 'getDirectConversationStarter',
          fallbackMessage: message, presentation: { surface: 'none', severity: 'error' },
          sessionOrigin: origin,
        });
        return EMPTY;
      }),
      finalize(() => {
        if (this.activeStarter !== reservation) return;
        this.activeStarter = null;
        this.loadingConversationStarter.set(false);
      })
    ).subscribe((pace) => {
      if (!isCurrent() || !this.canRequestConversationStarter) return;
      const option = resolveConversationPace(pace);
      this.starterFeedback.set({
        chatId, uid,
        message: option ? option.shared + ' Edite a sugestão antes de enviar.' : 'Nenhuma sugestão em comum por enquanto.',
      });
      if (option) {
        this.messageContent = option.starter;
        composer.focus();
      }
    });
  }

  /**
   * Motivo de bloqueio visual/preventivo no compose.
   * O backend continua sendo autoridade real.
   */
  readonly directMessageBlockedReason = signal<string | null>(null);

  /**
   * Snapshot reativo para o template bloquear o botão sem depender apenas do async pipe.
   */
  readonly canSendCurrentMessage = signal(false);

  private readonly sendStatusMessageSignal = signal(
    'Selecione uma conversa para enviar mensagem.'
  );

  // ---------------------------------------------------------------------------
  // Public state consumed by template
  // ---------------------------------------------------------------------------

  messageContent = '';
  activeSessionUid: string | null = null;
  private pendingSend: { uid: string; chatId: string; content: string; requestId: string; createdAt: number } | null = null;
  private readonly sendIntentMaxAgeMs = 24 * 60 * 60 * 1000;

  readonly maxMessageLength = DIRECT_CHAT_MAX_MESSAGE_LENGTH;

get normalizedMessageContent(): string {
  return normalizeDirectMessageContent(this.messageContent);
}

get trimmedMessageContent(): string {
  return trimDirectMessageContent(this.messageContent);
}

get messageLength(): number {
  return directMessageLength(this.messageContent);
}

get messageLengthLabel(): string {
  return `${this.messageLength}/${this.maxMessageLength}`;
}

get isMessageTooLong(): boolean {
  return isDirectMessageTooLong(this.messageContent, this.maxMessageLength);
}

get canSubmitMessage(): boolean {
  return (
    !!this.trimmedMessageContent &&
    !this.isMessageTooLong &&
    !!this.selectedChatId &&
    !!this.selectedType &&
    !this.isSendingMessage() &&
    this.canSendCurrentMessage()
  );
}

get isNearMessageLimit(): boolean {
  return isDirectMessageNearLimit(this.messageContent, this.maxMessageLength);
}

get shouldShowComposerHelp(): boolean {
  return (
    this.isMessageTooLong ||
    this.isNearMessageLimit ||
    !!this.directMessageBlockedReason()
  );
}
  get selectedChatId(): string | undefined {
    return this.selectionContext.selectedChatId() ?? undefined;
  }

  get selectedType(): DirectChatSelectionType | undefined {
    return this.selectionContext.selectedType() ?? undefined;
  }

  get activeChatPeerUid(): string | null {
    return this.selectionContext.activePeerUid();
  }

  get activeChatPeerName(): string | null {
    return this.selectionContext.activePeerName();
  }

  get activeChatPeerPhotoURL(): string | null {
    return this.selectionContext.activePeerPhotoURL();
  }

  // ---------------------------------------------------------------------------
  // Core streams
  // ---------------------------------------------------------------------------

  readonly currentUid$: Observable<string | null> = this.authSession.uid$.pipe(
    map((uid) => (uid ?? '').trim() || null),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly selectedDirectPeerUid$: Observable<string | null> =
    this.selectionContext.selectedDirectPeerUid$(this.currentUid$);

  private readonly selectedChatId$ = this.selectionContext.selectedChatId$;
  private readonly selectedType$ = this.selectionContext.selectedType$;

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------

  ngOnInit(): void {
    this.observeAuthenticatedUser();
    this.applicationError.observeSessionChanges$().pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => {
      // Só eventos reais de transição chegam aqui. A restauração normal
      // após reload permanece disponível na baseline.
      if (this.activeSessionUid) this.clearPersistedSendIntents(this.activeSessionUid);
      this.clearSessionComposer();
    });
    this.observeChatDeepLink();
    this.observeSelectionPeerContext();
    this.observeComposePermissions();
  }

  // ---------------------------------------------------------------------------
  // Template getters
  // ---------------------------------------------------------------------------

  get activeDirectChatTitle(): string {
    return this.activeChatPeerName?.trim() || 'Conversa direta';
  }

  get activeDirectChatSubtitle(): string {
    return this.activeChatPeerUid
      ? 'Canal privado entre dois perfis'
      : 'Canal principal entre dois perfis';
  }

  get sendStatusMessage(): string {
    if (this.isSendingMessage()) {
      return 'Enviando mensagem...';
    }

    const blockedReason = this.directMessageBlockedReason();
    if (blockedReason) {
      return blockedReason;
    }

    return this.sendStatusMessageSignal();
  }

  // ---------------------------------------------------------------------------
  // Route/session observers
  // ---------------------------------------------------------------------------

  private observeAuthenticatedUser(): void {
    this.currentUid$
      .pipe(
        tap((uid) => {
          if (uid !== this.activeSessionUid) {
            const previousUid = this.activeSessionUid;
            if (previousUid && previousUid !== uid) this.clearPersistedSendIntents(previousUid);
            this.activeSessionUid = uid;
            this.clearSessionComposer();
          }

          this.dbg('observeAuthenticatedUser()', {
            hasUid: !!uid,
          });
        }),
        catchError((error) => {
          this.reportError(
            'Erro ao obter sessão do usuário.',
            error,
            { op: 'observeAuthenticatedUser' },
            false
          );

          return of(null);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  private clearSessionComposer(): void {
    this.activeSend = null;
    this.activeStarter = null;
    this.isSendingMessage.set(false);
    this.loadingConversationStarter.set(false);
    this.pendingSend = null;
    this.messageContent = '';
    this.starterFeedback.set(null);
    this.selectionContext.clear();
    this.directMessageBlockedReason.set(null);
    this.canSendCurrentMessage.set(false);
    this.sendStatusMessageSignal.set('Selecione uma conversa para enviar mensagem.');
  }

  // ---------------------------------------------------------------------------
  // Deep-link
  // ---------------------------------------------------------------------------

  private observeChatDeepLink(): void {
    this.navigationOrchestrator
      .observeResolvedDeepLinks$(this.applicationError.observeOperationalUid$(), this.route.queryParamMap, error =>
        this.reportError(
          'Não foi possível abrir a conversa automaticamente.',
          error,
          { op: 'observeChatDeepLink' },
          true
        ),
        this.applicationError.observeSessionChanges$()
      )
      .pipe(
        tap((resolved) => {
          if (!resolved?.chatId) {
            this.consumeDeepLinkQueryParams();
            return;
          }

          const origin = this.applicationError.captureSessionOrigin();
          if (!origin || !this.applicationError.isCurrentSessionOrigin(origin)) {
            this.consumeDeepLinkQueryParams();
            return;
          }
          this.selectionContext.select(resolved.chatId, 'chat');
          this.directMessageBlockedReason.set(null);

          // URL metadata is not peer authority. Selection changes clear the
          // header; only the canonical chat can resolve the participant.

          this.dbg('observeChatDeepLink() -> selected chat', {
            selectedChatId: this.selectedChatId,
            selectedType: this.selectedType,
            hasPeerUid: !!resolved.withUser,
          });

          this.consumeDeepLinkQueryParams();
        }),
        catchError((error) => {
          this.reportError(
            'Não foi possível abrir a conversa automaticamente.',
            error,
            { op: 'observeChatDeepLink' },
            true
          );

          return of(null);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  private consumeDeepLinkQueryParams(): void {
    this.navigationOrchestrator
      .consumeDeepLinkQueryParams(this.route)
      .catch((error) => {
        this.reportError(
          'A conversa foi aberta, mas a limpeza da URL falhou.',
          error,
          { op: 'consumeDeepLinkQueryParams' },
          false
        );
      });
  }

  private observeSelectionPeerContext(): void {
    this.selectionContext
      .syncPeerContext$(this.currentUid$, error =>
        this.reportError(
          'Não foi possível consultar a identidade pública da conversa.',
          error,
          { op: 'observeSelectionPeerContext' },
          false
        )
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe();
  }

  /**
   * Mantém sinais locais sincronizados para template e clique rápido.
   */
  private observeComposePermissions(): void {
    this.composeAccessFacade
      .observe$(
        this.currentUid$,
        this.selectedDirectPeerUid$,
        this.selectedType$,
        this.selectedChatId$
      )
      .pipe(
        tap((state) => {
          if (!state.canSendCurrentMessage) {
            this.starterFeedback.set(null);
            this.messageContent = '';
            this.pendingSend = null;
          }
          this.canSendCurrentMessage.set(state.canSendCurrentMessage);
          this.sendStatusMessageSignal.set(state.statusMessage);
        }),
        catchError((error) => {
          this.reportError(
            'Não foi possível atualizar o estado de envio.',
            error,
            { op: 'observeComposePermissions' },
            false
          );

          this.messageContent = '';
          this.pendingSend = null;
          this.canSendCurrentMessage.set(false);
          this.sendStatusMessageSignal.set(
            'Não foi possível validar o envio agora.'
          );

          return of(null);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe();
  }

  // ---------------------------------------------------------------------------
  // UI events
  // ---------------------------------------------------------------------------

  onChatSelected(event: DirectChatSelectionEvent): void {
    const origin = this.applicationError.captureSessionOrigin();
    if (!origin || !this.applicationError.isCurrentSessionOrigin(origin)) return;
    if (!this.selectionContext.selectEvent(event)) {
      this.dbg('onChatSelected() ignorado', {
        hasEvent: !!event,
      });
      return;
    }

    this.directMessageBlockedReason.set(null);
    this.starterFeedback.set(null);

    this.dbg('onChatSelected()',  {
      selectedChatId: this.selectedChatId,
      selectedType: this.selectedType,
      hasActivePeerUid: !!this.activeChatPeerUid,
    });
  }

  // ---------------------------------------------------------------------------
  // Send message
  // ---------------------------------------------------------------------------

  async sendMessage(): Promise<void> {
    if (this.isSendingMessage()) {
      return;
    }

const content = this.trimmedMessageContent;

if (!content) {
  return;
}

if (this.isMessageTooLong) {
  this.errorNotifier.showWarning(
    `A mensagem deve ter no máximo ${this.maxMessageLength} caracteres.`
  );
  return;
}

    const selectedChatId = (this.selectedChatId ?? '').trim();
    const selectedType = this.selectedType;

    if (!selectedChatId || !selectedType) {
      this.errorNotifier.showWarning(
        'Selecione uma conversa antes de enviar a mensagem.'
      );
      return;
    }

    if (!this.canSendCurrentMessage()) {
      const message = this.sendStatusMessage;
      this.errorNotifier.showWarning(message);
      return;
    }

    const sendingUid = this.activeSessionUid;
    if (!sendingUid) return;
    const origin = this.applicationError.captureSessionOrigin();
    if (!origin || !this.applicationError.isCurrentSessionOrigin(origin)) return;

    // Reserva a operação antes do hash: callbacks antigos não liberam envio novo.
    const reservation = {};
    this.activeSend = reservation;
    this.isSendingMessage.set(true);
    const release = () => {
      if (this.activeSend !== reservation) return;
      this.activeSend = null;
      this.isSendingMessage.set(false);
    };
    const isCurrent = () => this.activeSend === reservation &&
      !this.destroyRef.destroyed && this.applicationError.isCurrentSessionOrigin(origin) &&
      this.activeSessionUid === sendingUid && this.selectedChatId === selectedChatId &&
      this.selectedType === selectedType;
    const revoked$ = this.applicationError.observeSessionOriginRevocation$(origin).pipe(
      tap(() => {
        if (this.activeSend !== reservation) return;
        // O rascunho em memória não pode sobreviver à revogação da origem.
        this.messageContent = '';
        this.pendingSend = null;
        this.starterFeedback.set(null);
        this.directMessageBlockedReason.set(null);
      })
    );
    const cancelled$ = merge(
      revoked$,
      this.currentUid$.pipe(filter(uid => uid !== sendingUid)),
      this.selectedChatId$.pipe(filter(id => id !== selectedChatId)),
      this.selectedType$.pipe(filter(type => type !== selectedType))
    ).pipe(take(1), tap(release));
    let digest: string | undefined;
    try {
      digest = await firstValueFrom(
        defer(() => from(this.hashSendContent(content))).pipe(
          takeUntil(cancelled$),
          takeUntilDestroyed(this.destroyRef)
        ), { defaultValue: undefined }
      );
    } catch (error) {
      if (isCurrent()) {
        this.applicationError.report(error, {
          feature: 'direct-chat', operation: 'hashSendContent',
          fallbackMessage: 'Não foi possível preparar o envio seguro desta mensagem.',
          presentation: { surface: 'snackbar', severity: 'warning' },
          sessionOrigin: origin,
        });
      }
      release();
      return;
    }
    if (!digest || !isCurrent() || this.trimmedMessageContent !== content ||
        !this.canSendCurrentMessage()) {
      release();
      return;
    }
    // Validate persisted data even when an in-memory retry exists; purge legacy plaintext.
    const persisted = this.readPendingSend(sendingUid, selectedChatId, digest);
    const memory = this.pendingSend;
    const validMemory = memory?.uid === sendingUid && memory.chatId === selectedChatId &&
      memory.content === content && Number.isFinite(memory.createdAt) &&
      memory.createdAt <= Date.now() && Date.now() - memory.createdAt <= this.sendIntentMaxAgeMs;
    const previous = validMemory ? memory : persisted;
    const requestId = previous?.requestId ?? this.createSendRequestId();
    const createdAt = previous?.createdAt ?? Date.now();
    this.pendingSend = { uid: sendingUid, chatId: selectedChatId, content, requestId, createdAt };
    this.savePendingSend(this.pendingSend, digest);
    this.isSendingMessage.set(true);
    const sendingContent = this.messageContent;

    defer(() => this.sendOrchestrator.send$(selectedChatId, content, requestId))
      .pipe(
        take(1),
        tap((result) => {
          // Resposta antiga não pode modificar o editor da próxima conversa.
          if (!isCurrent()) return;
          if (result.blockedReason) {
            this.directMessageBlockedReason.set(result.blockedReason);
          }

          if (result.messageId) {
            if (this.pendingSend?.requestId === requestId) this.pendingSend = null;
            this.clearPendingSend(sendingUid, selectedChatId, requestId);
            if (this.messageContent === sendingContent) this.messageContent = '';
            this.starterFeedback.set(null);
            this.directMessageBlockedReason.set(null);

            this.dbg('sendMessage() -> direct orchestrator ok', {
              selectedChatId,
              messageId: result.messageId,
            });
          } else if (!result.blockedReason) {
            // Falha técnica sem motivo de bloqueio: manter o rascunho para retry.
            this.applicationError.report(new Error('Direct message send not confirmed'), {
              feature: 'direct-chat', operation: 'sendMessage',
              fallbackMessage: 'Não foi possível confirmar o envio. Verifique a conversa antes de tentar novamente.',
              presentation: { surface: 'snackbar', severity: 'warning' },
              sessionOrigin: origin,
            });
          }
        }),
        catchError(error => {
          this.applicationError.report(error, {
            feature: 'direct-chat', operation: 'sendMessage',
            fallbackMessage: 'Não foi possível confirmar o envio. Verifique a conversa antes de tentar novamente.',
            presentation: { surface: isCurrent() ? 'snackbar' : 'none', severity: 'warning' },
            sessionOrigin: origin,
          });
          return EMPTY;
        }),
        takeUntil(cancelled$),
        takeUntilDestroyed(this.destroyRef),
        finalize(release)
      )
      .subscribe();
  }

  /** Apenas a intenção de retry; não dispara envio durante restauração. */
  private pendingSendStorageKey(uid: string, chatId: string): string {
    return `chat-send-intent:${uid}:${chatId}`;
  }

  private async hashSendContent(content: string): Promise<string> {
    const bytes = new TextEncoder().encode(content);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  }

  private readPendingSend(uid: string, chatId: string, contentHash: string):
    { uid: string; chatId: string; contentHash: string; requestId: string; createdAt: number } | null {
    const key = this.pendingSendStorageKey(uid, chatId);
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return null;
      const value: unknown = JSON.parse(raw);
      if (!value || typeof value !== 'object') {
        sessionStorage.removeItem(key);
        return null;
      }
      const record = value as Record<string, unknown>;
      if (typeof record['createdAt'] !== 'number' ||
          !Number.isFinite(record['createdAt']) || record['createdAt'] > Date.now() ||
          Date.now() - record['createdAt'] > this.sendIntentMaxAgeMs) {
        sessionStorage.removeItem(key);
        return null;
      }
      if (record['uid'] !== uid || record['chatId'] !== chatId ||
          record['contentHash'] !== contentHash || !/^[a-f0-9]{64}$/.test(contentHash) ||
          typeof record['requestId'] !== 'string' || !record['requestId']) {
        sessionStorage.removeItem(key);
        return null;
      }
      return { uid, chatId, contentHash, requestId: record['requestId'], createdAt: record['createdAt'] };
    } catch {
      // O próprio acesso ao armazenamento pode estar bloqueado pelo browser.
      try { sessionStorage.removeItem(key); } catch { /* best effort */ }
      return null;
    }
  }

  private savePendingSend(intent: { uid: string; chatId: string; content: string; requestId: string; createdAt: number }, contentHash: string): void {
    try {
      const key = this.pendingSendStorageKey(intent.uid, intent.chatId);
      this.readPendingSend(intent.uid, intent.chatId, contentHash);
      sessionStorage.setItem(key, JSON.stringify({
        uid: intent.uid, chatId: intent.chatId, contentHash, requestId: intent.requestId, createdAt: intent.createdAt,
      }));
    } catch {
      // Armazenamento indisponível não impede o envio.
    }
  }

  private clearPendingSend(uid: string, chatId: string, requestId: string): void {
    try {
      const key = this.pendingSendStorageKey(uid, chatId);
      const raw = sessionStorage.getItem(key);
      if (raw && (JSON.parse(raw) as { requestId?: string }).requestId === requestId) {
        sessionStorage.removeItem(key);
      }
    } catch {
      // O estado em memória ainda é descartado após confirmação.
    }
  }

  private clearPersistedSendIntents(uid: string): void {
    try {
      const prefix = `chat-send-intent:${uid}:`;
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const key = sessionStorage.key(i);
        if (key?.startsWith(prefix)) sessionStorage.removeItem(key);
      }
    } catch {
      // Limpeza local é best effort; o backend mantém a autorização canônica.
    }
  }

  private createSendRequestId(): string {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return globalThis.crypto.randomUUID();
    }
    return ['dm', Date.now().toString(36),
      Math.random().toString(36).slice(2),
      Math.random().toString(36).slice(2)].join('_');
  }

  onComposerKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Enter') {
    return;
  }

  if (event.shiftKey) {
    return;
  }

  event.preventDefault();

  if (!this.canSubmitMessage) {
    return;
  }

  this.sendMessage();
}

  // ---------------------------------------------------------------------------
  // Error helpers
  // ---------------------------------------------------------------------------

  private reportError(
    userMessage: string,
    error: unknown,
    context?: Record<string, unknown>,
    notifyUser = true
  ): void {
    this.applicationError.report(error, {
      feature: 'direct-chat',
      operation: String(context?.['op'] ?? 'chat'),
      fallbackMessage: userMessage,
      presentation: notifyUser
        ? undefined
        : { surface: 'none', severity: 'error' },
      metadata: {
        scope: 'ChatModuleLayoutComponent',
        ...(context ?? {}),
      },
    });
  }

  private dbg(message: string, extra?: unknown): void {
    this.privacyDebug.log('chat', `ChatModuleLayout: ${message}`, extra);
  }

}