import { Injectable, computed, signal } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { Observable, combineLatest, defer, of, throwError } from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  map,
  shareReplay,
  switchMap,
  take,
  tap,
} from 'rxjs/operators';

import { DirectChatFacade } from 'src/app/messaging/direct-chat/application/direct-chat.facade';
import { DirectChatNavigationOrchestrator } from './direct-chat-navigation.orchestrator';

export type DirectChatSelectionType = 'chat';

export interface DirectChatSelectionEvent {
  id: string;
  type: DirectChatSelectionType;
  peerUid?: string | null;
  peerName?: string | null;
  peerPhotoURL?: string | null;
}

@Injectable()
export class DirectChatSelectionContextFacade {
  private peerVersion = 0;
  private readonly selectedChatIdSignal = signal<string | null>(null);
  private readonly selectedTypeSignal =
    signal<DirectChatSelectionType | null>(null);
  private readonly activePeerUidSignal = signal<string | null>(null);
  private readonly activePeerNameSignal = signal<string | null>(null);
  private readonly activePeerPhotoURLSignal = signal<string | null>(null);

  readonly selectedChatId$ = toObservable(this.selectedChatIdSignal).pipe(
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly selectedType$ = toObservable(this.selectedTypeSignal).pipe(
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly activePeerUid$ = toObservable(this.activePeerUidSignal).pipe(
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly selectedChatId = computed(() => this.selectedChatIdSignal());
  readonly selectedType = computed(() => this.selectedTypeSignal());
  readonly activePeerUid = computed(() => this.activePeerUidSignal());
  readonly activePeerName = computed(() => this.activePeerNameSignal());
  readonly activePeerPhotoURL = computed(() => this.activePeerPhotoURLSignal());

  constructor(
    private readonly directChatFacade: DirectChatFacade,
    private readonly navigationOrchestrator: DirectChatNavigationOrchestrator
  ) {}

  selectedDirectPeerUid$(
    currentUid$: Observable<string | null>
  ): Observable<string | null> {
    return combineLatest([
      this.directChatFacade.selectedChat$,
      currentUid$,
      this.selectedChatId$,
      this.selectedType$,
    ]).pipe(
      map(([chat, currentUid]) => {
        const ownerUid = String(currentUid ?? '').trim();
        // toObservable(signal) may deliver a prior queued value immediately
        // after navigation. Use the current synchronous signal snapshot as
        // the selection authority while retaining those streams as triggers.
        const chatId = String(this.selectedChatIdSignal() ?? '').trim();
        const selectedType = this.selectedTypeSignal();
        // Metadata supplied by a card or URL is never authoritative for
        // composer permissions. The currently selected canonical chat must
        // confirm both participants before its peer is considered known.
        if (
          selectedType !== 'chat' ||
          !ownerUid ||
          !chatId ||
          String(chat?.id ?? '').trim() !== chatId
        ) {
          return null;
        }

        const participants = Array.isArray(chat?.participants)
          ? chat.participants.map((uid) => String(uid ?? '').trim())
          : [];
        if (
          participants.length !== 2 ||
          !participants.every(Boolean) ||
          participants[0] === participants[1] ||
          !participants.includes(ownerUid)
        ) {
          return null;
        }

        return participants.find((uid) => uid !== ownerUid) ?? null;
      }),
      distinctUntilChanged(),
      shareReplay({ bufferSize: 1, refCount: true })
    );
  }

  select(
    chatId: string | null | undefined,
    type: DirectChatSelectionType | null | undefined
  ): void {
    const safeChatId = String(chatId ?? '').trim() || null;
    const safeType = type ?? null;

    // Never carry a previous conversation's name/photo/UID into another
    // thread, including deep links and session-level selection changes.
    if (
      this.selectedChatIdSignal() !== safeChatId ||
      this.selectedTypeSignal() !== safeType
    ) {
      this.clearPeer();
    }

    this.selectedChatIdSignal.set(safeChatId);
    this.selectedTypeSignal.set(safeType);

    if (safeChatId && safeType === 'chat') {
      this.directChatFacade.selectChat(safeChatId);
      return;
    }

    this.directChatFacade.clearSelection();
  }

  clear(): void {
    this.selectedChatIdSignal.set(null);
    this.selectedTypeSignal.set(null);
    this.clearPeer();
    this.directChatFacade.clearSelection();
  }

  applyPeer(meta: {
    peerUid?: string | null;
    peerName?: string | null;
    peerPhotoURL?: string | null;
  } | null | undefined): void {
    this.activePeerUidSignal.set(
      String(meta?.peerUid ?? '').trim() || null
    );
    this.activePeerNameSignal.set(
      String(meta?.peerName ?? '').trim() || null
    );
    this.activePeerPhotoURLSignal.set(
      String(meta?.peerPhotoURL ?? '').trim() || null
    );
  }

  clearPeer(): void {
    this.peerVersion++;
    this.activePeerUidSignal.set(null);
    this.activePeerNameSignal.set(null);
    this.activePeerPhotoURLSignal.set(null);
  }

  syncPeerContext$(
    currentUid$: Observable<string | null>,
    onError?: (error: unknown) => void
  ): Observable<void> {
    return combineLatest([
      this.selectedType$,
      this.selectedDirectPeerUid$(currentUid$),
    ]).pipe(
      switchMap(([selectedType, peerUid]) => {
        const safePeerUid = String(peerUid ?? '').trim();

        if (selectedType !== 'chat' || !safePeerUid) {
          // Keep the header empty when there is no confirmed conversation.
          this.clearPeer();
          return of(void 0);
        }

        if (
          this.activePeerUidSignal() === safePeerUid &&
          !!this.activePeerNameSignal()
        ) {
          return of(void 0);
        }

        return defer(() => this.resolvePeer$(safePeerUid)).pipe(
          catchError(error => {
            // Never keep another peer's identity, and keep future selections live.
            if (this.activePeerUidSignal() === safePeerUid) this.clearPeer();
            onError?.(error);
            return of(void 0);
          })
        );
      })
    );
  }

  resolvePeer$(peerUid: string): Observable<void> {
    const safePeerUid = String(peerUid ?? '').trim();

    if (!safePeerUid) {
      this.clearPeer();
      return of(void 0);
    }

    if (this.activePeerUidSignal() !== safePeerUid) {
      this.clearPeer();
    }
    this.activePeerUidSignal.set(safePeerUid);
    const version = ++this.peerVersion;

    return defer(() => this.navigationOrchestrator.resolvePeer$(safePeerUid)).pipe(
      take(1),
      tap((peer) => {
        // An older lookup must not paint a name or photo on a newly
        // selected conversation, even if the source ignores cancellation.
        if (this.peerVersion !== version || this.activePeerUidSignal() !== safePeerUid) {
          return;
        }
        this.activePeerNameSignal.set(
          peer?.name ||
            this.activePeerNameSignal() ||
            'Conversa direta'
        );
        this.activePeerPhotoURLSignal.set(
          peer?.photoURL ||
            this.activePeerPhotoURLSignal() ||
            null
        );
      }),
      map(() => void 0),
      catchError(error => this.peerVersion === version && this.activePeerUidSignal() === safePeerUid
        ? throwError(() => error) : of(void 0))
    );
  }

  selectEvent(event: DirectChatSelectionEvent): boolean {
    const safeId = String(event?.id ?? '').trim();
    const safeType = event?.type ?? null;

    if (!safeId || safeType !== 'chat') {
      return false;
    }

    this.select(safeId, safeType);
    this.applyPeer({
      peerUid: event.peerUid,
      peerName: event.peerName,
      peerPhotoURL: event.peerPhotoURL,
    });

    return true;
  }
}
