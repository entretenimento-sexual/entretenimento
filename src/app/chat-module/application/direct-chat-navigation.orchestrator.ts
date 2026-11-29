import { Injectable } from '@angular/core';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { EMPTY, Observable, combineLatest, defer, of, throwError, startWith } from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  map,
  switchMap,
  tap,
} from 'rxjs/operators';

import { FirestoreUserQueryService } from 'src/app/core/services/data-handling/firestore-user-query.service';
import { DirectChatService } from 'src/app/messaging/direct-chat/services/direct-chat.service';

export interface DirectChatDeepLinkPayload {
  openChatId?: string;
  withUser?: string;
}

export interface ResolvedDirectChatDeepLink {
  chatId: string;
  withUser?: string;
}

export interface DirectChatPeerContext {
  uid: string;
  name: string | null;
  photoURL: string | null;
}

@Injectable()
export class DirectChatNavigationOrchestrator {
  constructor(
    private readonly directChatService: DirectChatService,
    private readonly firestoreUserQuery: FirestoreUserQueryService,
    private readonly router: Router
  ) {}

  observeResolvedDeepLinks$(
    currentUid$: Observable<string | null>,
    queryParamMap$: Observable<ParamMap>,
    onError?: (error: unknown) => void,
    sessionChanges$: Observable<void> = EMPTY
  ): Observable<ResolvedDirectChatDeepLink | null> {
    const queryDeepLink$ = queryParamMap$.pipe(
      map((query): DirectChatDeepLinkPayload => ({
        openChatId: (query.get('openChatId') ?? '').trim() || undefined,
        withUser: (query.get('withUser') ?? '').trim() || undefined,
      })),
      distinctUntilChanged(
        (a, b) => a.openChatId === b.openChatId && a.withUser === b.withUser
      )
    );

    // State belongs to this subscription, not to the injectable instance.
    // A pending URL is a one-shot intent of the session that received it.
    return defer(() => {
      let previous: DirectChatDeepLinkPayload | null = null;
      let delivered = false;
      return combineLatest([
        currentUid$.pipe(map(uid => uid?.trim() || null), distinctUntilChanged()),
        queryDeepLink$,
        sessionChanges$.pipe(startWith(void 0)),
      ]).pipe(
        switchMap(([uid, payload]) => {
          const repeatedPayload = previous === payload;
          previous = payload;
          if (!repeatedPayload) delivered = false;
          if (!payload.openChatId && !payload.withUser) return EMPTY;

          // UID e geração podem mudar juntos. O switchMap cancela a resolução
          // anterior, mas a mesma intenção deve ser entregue no máximo uma vez.
          if (delivered) return EMPTY;
          if (repeatedPayload || !uid) {
            delivered = true;
            return of(null);
          }

          return defer(() => this.resolveDeepLink$(uid, payload)).pipe(
            catchError(error => {
              onError?.(error);
              return of(null);
            }),
            tap(() => { delivered = true; })
          );
        })
      );
    });
  }

  consumeDeepLinkQueryParams(route: ActivatedRoute): Promise<boolean> {
    return this.router.navigate([], {
      relativeTo: route,
      queryParams: {
        openChatId: null,
        withUser: null,
      },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  resolvePeer$(peerUid: string): Observable<DirectChatPeerContext | null> {
    const safePeerUid = (peerUid ?? '').trim();

    if (!safePeerUid) {
      return of(null);
    }

    return this.firestoreUserQuery.getPublicUserById$(safePeerUid).pipe(
      map((user) => ({
        uid: safePeerUid,
        name: user?.nickname?.trim() || null,
        photoURL: user?.photoURL?.trim() || null,
      }))
    );
  }

  private resolveDeepLink$(
    uid: string | null,
    payload: DirectChatDeepLinkPayload
  ): Observable<ResolvedDirectChatDeepLink | null> {
    const safeUid = (uid ?? '').trim();

    if (!safeUid || (!payload.openChatId && !payload.withUser)) {
      return of(null);
    }

    if (payload.openChatId) {
      return of({
        chatId: payload.openChatId,
        withUser: payload.withUser,
      });
    }

    if (!payload.withUser) {
      return of(null);
    }

    if (payload.withUser === safeUid) {
      return throwError(
        () => new Error('withUser inválido para chat direto.')
      );
    }

    return this.directChatService.ensureDirectChatIdWithUser$(payload.withUser).pipe(
      map((chatId) =>
        chatId
          ? {
              chatId,
              withUser: payload.withUser,
            }
          : null
      )
    );
  }
}
