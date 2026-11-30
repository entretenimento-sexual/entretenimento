// src/app/messaging/direct-chat/services/direct-message-actions.service.ts
// -----------------------------------------------------------------------------
// DirectMessageActionsService
// -----------------------------------------------------------------------------
// Ações operacionais em mensagens diretas que exigem backend confiável.
//
// Nesta etapa:
// - remover mensagem própria via callable deleteDirectMessage;
// - o cliente não faz deleteDoc físico;
// - erro volta para a UI em vez de ser engolido silenciosamente.
// -----------------------------------------------------------------------------

import { Injectable } from '@angular/core';
import { Functions, httpsCallable } from '@angular/fire/functions';
import { EMPTY, Observable, defer, from } from 'rxjs';
import { map, takeUntil } from 'rxjs/operators';
import { ApplicationErrorService } from '@core/services/error-handler/application-error.service';

interface DeleteDirectMessagePayload {
  chatId: string;
  messageId: string;
}

interface DeleteDirectMessageResponse {
  chatId: string;
  messageId: string;
  deleted: true;
}

@Injectable({ providedIn: 'root' })
export class DirectMessageActionsService {
  private readonly deleteDirectMessageCallable = httpsCallable<
    DeleteDirectMessagePayload,
    DeleteDirectMessageResponse
  >(this.functions, 'deleteDirectMessage');

  constructor(
    private readonly functions: Functions,
    private readonly applicationError: ApplicationErrorService
  ) {}

  deleteDirectMessage$(chatId: string, messageId: string): Observable<void> {
    const safeChatId = String(chatId ?? '').trim();
    const safeMessageId = String(messageId ?? '').trim();

    const origin = this.applicationError.captureSessionOrigin();
    if (!origin || !safeChatId || !safeMessageId) return EMPTY;
    return defer(() => {
      if (!this.applicationError.isCurrentSessionOrigin(origin)) return EMPTY;
      return defer(() => from(
        this.deleteDirectMessageCallable({
          chatId: safeChatId,
          messageId: safeMessageId,
        })
      )).pipe(
        takeUntil(this.applicationError.observeSessionOriginRevocation$(origin)),
        map(() => void 0)
      );
    });
  }
}
