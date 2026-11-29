// src/app/core/services/image-handling/photo-editor-launcher.service.ts
// -----------------------------------------------------------------------------
// PHOTO EDITOR LAUNCHER
// -----------------------------------------------------------------------------
// Porta única para abrir o editor canônico de imagens da plataforma.
// O editor processa a imagem e devolve um resultado puro; o consumidor decide
// posteriormente onde e como persistir o arquivo.
// -----------------------------------------------------------------------------

import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import {
  Observable,
  catchError,
  defaultIfEmpty,
  defer,
  filter,
  finalize,
  from,
  map,
  of,
  switchMap,
  take,
  takeUntil,
  throwError,
} from 'rxjs';

import { AuthSessionService } from '../autentication/auth/auth-session.service';
import { MediaApplicationErrorService } from '../media/media-application-error.service';
import type { MediaErrorReason } from '../media/media-error.catalog';
import type { ErrorSessionOrigin } from '../error-handler/notification-session-lifecycle.service';
import {
  PhotoEditorContext,
  PhotoEditorModalProcessSuccess,
  PhotoEditorPreset,
  PhotoEditorProcessedResult,
} from './photo-editor-result.model';
import {
  PhotoEditorCreateSource,
  PhotoEditorSessionService,
  PhotoEditorSource,
} from './photo-editor-session.service';

export interface PhotoEditorLaunchOptions {
  readonly source?: PhotoEditorCreateSource;
  readonly context?: PhotoEditorContext;
  readonly preset?: PhotoEditorPreset;
}

export interface StoredPhotoEditorLaunchCommand {
  readonly ownerUid: string;
  readonly storedImageUrl: string;
  readonly storedImageState?: string | null;
  readonly fileName?: string | null;
}

@Injectable({ providedIn: 'root' })
export class PhotoEditorLauncherService {
  private readonly modal = inject(NgbModal);
  private readonly document = inject(DOCUMENT);
  private readonly authSession = inject(AuthSessionService);
  private readonly session = inject(PhotoEditorSessionService);
  private readonly mediaError = inject(MediaApplicationErrorService);
  private activeLaunch: number | null = null;
  private launchGeneration = 0;

  editFile$(
    file: File,
    sourceOrOptions: PhotoEditorCreateSource | PhotoEditorLaunchOptions = 'generic'
  ): Observable<PhotoEditorProcessedResult | null> {
    const options = this.normalizeOptions(sourceOrOptions);

    return this.withAuthenticatedUid$(options.source, (ownerUid, origin, generation, markDraft) => {
      this.session.setCreateDraft(
        file,
        ownerUid,
        options.source,
        {
          context: options.context,
          preset: options.preset,
        }
      );

      markDraft();
      return this.openEditorModal$(origin, generation);
    });
  }

  editStoredPhoto$(
    command: StoredPhotoEditorLaunchCommand
  ): Observable<PhotoEditorProcessedResult | null> {
    return this.withAuthenticatedUid$('profile-photos', (authenticatedUid, origin, generation, markDraft) => {
      const ownerUid = String(command.ownerUid ?? '').trim();
      if (!ownerUid || ownerUid !== authenticatedUid) {
        return throwError(() => this.createMediaError(
          'photo_editor_owner_mismatch',
          'A foto só pode ser editada pelo proprietário autenticado.'
        ));
      }

      const storedImageUrl = String(command.storedImageUrl ?? '').trim();
      if (!storedImageUrl) {
        return throwError(() => this.createMediaError(
          'photo_editor_source_unavailable',
          'A imagem armazenada não possui uma URL válida para edição.'
        ));
      }

      this.session.setEditDraft({
        ownerUid,
        storedImageUrl,
        storedImageState: command.storedImageState ?? null,
        fileName: command.fileName ?? null,
      });

      markDraft();
      return this.openEditorModal$(origin, generation);
    });
  }

  private withAuthenticatedUid$(
    source: PhotoEditorSource,
    factory: (uid: string, origin: ErrorSessionOrigin, generation: number, markDraft: () => void) => Observable<PhotoEditorProcessedResult | null>
  ): Observable<PhotoEditorProcessedResult | null> {
    return defer(() => {
      // Uma abertura concorrente não pode substituir o draft de um modal ativo.
      if (this.activeLaunch !== null) return of(null);
      const generation = ++this.launchGeneration;
      const origin = this.mediaError.captureSessionOrigin();
      this.activeLaunch = generation;
      let ownsDraft = false;

      return this.authSession.uid$.pipe(
        take(1),
        switchMap((uid) => {
          const ownerUid = String(uid ?? '').trim();
          if (!ownerUid || !origin || !this.mediaError.isCurrentSessionOrigin(origin)) {
            return throwError(() => this.createMediaError(
              'photo_editor_auth_required',
              'Usuário não autenticado para abrir o editor de fotos.'
            ));
          }

          return defer(() => factory(ownerUid, origin, generation, () => { ownsDraft = true; })).pipe(
            takeUntil(this.mediaError.observeSessionOriginRevocation$(origin)),
            filter(() => this.mediaError.isCurrentSessionOrigin(origin)),
            defaultIfEmpty(null)
          );
        }),
        catchError((error: unknown) => {
          this.reportMediaError(error, source, origin);
          return origin && !this.mediaError.isCurrentSessionOrigin(origin)
            ? of(null)
            : throwError(() => error);
        }),
        finalize(() => {
          if (this.activeLaunch !== generation) return;
          if (ownsDraft) this.session.clearDraft();
          this.activeLaunch = null;
        })
      );
    });
  }

  private openEditorModal$(
    origin: ErrorSessionOrigin,
    generation: number
  ): Observable<PhotoEditorProcessedResult | null> {
    return from(import(
      'src/app/photo-editor/photo-editor/photo-editor.component'
    )).pipe(
      switchMap(({ PhotoEditorComponent }) => defer(() => {
        if (!this.mediaError.isCurrentSessionOrigin(origin) || this.activeLaunch !== generation) {
          return of(null);
        }
        const focusOrigin = this.resolveFocusOrigin();
        this.releaseFocusBeforeModal();

        const modalRef = this.modal.open(PhotoEditorComponent, {
          size: 'xl',
          centered: true,
          backdrop: 'static',
          keyboard: false,
          scrollable: true,
          ariaLabelledBy: 'photo-editor-title',
          windowClass: 'photo-editor-modal-window',
        });

        let settled = false;
        return from(modalRef.result).pipe(
          map((payload: unknown) => {
            settled = true;
            const result = payload as PhotoEditorModalProcessSuccess | null;
            return result?.reason === 'processSuccess'
              ? result.result
              : null;
          }),
          catchError((reason: unknown) => {
            settled = true;
            return this.isExpectedDismiss(reason)
              ? of(null)
              : throwError(() => reason);
          }),
          finalize(() => {
            if (!settled) {
              // Cancelamento por troca de sessão ou desmontagem da tela.
              // Dismiss também libera buffers próprios do componente modal.
              modalRef.dismiss?.('auth-changed');
            }
            this.restoreFocusAfterModal(focusOrigin, origin, generation);
          })
        );
      }))
    );
  }

  private normalizeOptions(
    sourceOrOptions: PhotoEditorCreateSource | PhotoEditorLaunchOptions
  ): Required<Pick<PhotoEditorLaunchOptions, 'source'>> & PhotoEditorLaunchOptions {
    return typeof sourceOrOptions === 'string'
      ? { source: sourceOrOptions }
      : {
          ...sourceOrOptions,
          source: sourceOrOptions.source ?? 'generic',
        };
  }

  private resolveFocusOrigin(): HTMLElement | null {
    const activeElement = this.document.activeElement;
    return activeElement instanceof HTMLElement
      && activeElement !== this.document.body
      ? activeElement
      : null;
  }

  private releaseFocusBeforeModal(): void {
    const activeElement = this.document.activeElement;
    if (
      activeElement instanceof HTMLElement
      && activeElement !== this.document.body
    ) {
      activeElement.blur();
    }
  }

  private restoreFocusAfterModal(
    focusOrigin: HTMLElement | null,
    origin: ErrorSessionOrigin,
    generation: number
  ): void {
    if (!focusOrigin) return;
    setTimeout(() => {
      if (
        this.launchGeneration === generation
        && this.mediaError.isCurrentSessionOrigin(origin)
        && focusOrigin.isConnected
        && !focusOrigin.hasAttribute('disabled')
      ) {
        focusOrigin.focus({ preventScroll: true });
      }
    }, 0);
  }

  private isExpectedDismiss(reason: unknown): boolean {
    return reason === 'close'
      || reason === 'dismiss'
      || reason === 0
      || reason === 1;
  }

  private reportMediaError(
    error: unknown,
    source: PhotoEditorSource,
    sessionOrigin: ErrorSessionOrigin | null
  ): void {
    this.mediaError.report(error, {
      sessionOrigin,
      operation: 'photoEditor.launch',
      reasonHint: 'photo_editor_failed',
      metadata: {
        scope: 'PhotoEditorLauncherService',
        source,
      },
    });
  }

  private createMediaError(
    reason: MediaErrorReason,
    message: string
  ): Error {
    const error = new Error(message) as Error & {
      reason?: MediaErrorReason;
    };
    error.name = 'MediaError';
    error.reason = reason;
    return error;
  }
}
