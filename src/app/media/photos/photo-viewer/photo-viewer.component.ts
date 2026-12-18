// src/app/media/photos/photo-viewer/photo-viewer.component.ts
// Visualizador imersivo de fotos.
//
// Papel deste componente:
// - exibir a foto selecionada em modo imersivo;
// - permitir navegação anterior/próxima sem sair do modal;
// - registrar visualização pública via Cloud Function segura;
// - carregar comentários públicos visíveis;
// - agrupar respostas abaixo do comentário pai;
// - permitir comentário quando a foto pública estiver aprovada e liberada;
// - permitir reação simples de curtir;
// - permitir resposta/moderação discreta pelo dono da foto;
// - manter links de autores abrindo em nova guia, sem fechar o viewer atual;
// - continuar filas públicas com ranking global + contexto social + novidade.
//
// Observação de manutenção:
// - Este componente não deve escrever diretamente no Firestore.
// - Visualizações passam por MediaPublicationService.
// - Comentários e moderação passam por MediaPhotoCommentsService.
// - Reações passam por MediaReactionsService.
// - Continuação pública passa por PublicPhotoContinuationService.
// - Regras reais de permissão ficam no backend/rules; o template apenas melhora UX.

import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  HostListener,
  Inject,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { A11yModule } from '@angular/cdk/a11y';
import { RouterModule } from '@angular/router';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';

import { BehaviorSubject, EMPTY, Observable, Subject, combineLatest, of } from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  exhaustMap,
  finalize,
  map,
  shareReplay,
  startWith,
  switchMap,
  take,
} from 'rxjs/operators';

import type { IPublicMediaContinuationContext } from 'src/app/core/interfaces/media/i-public-media-continuation-context';
import { IPublicPhotoItem } from 'src/app/core/interfaces/media/i-public-photo-item';
import { PublicUserIdentityComponent } from 'src/app/core/components/public-user-identity/public-user-identity.component';
import {
  normalizePublicUserIdentity,
  type PublicUserIdentity,
} from 'src/app/core/domain/public-user-identity/public-user-identity.model';
import type {
  IOfficialMediaContextProjection,
} from 'src/app/core/interfaces/media/i-official-media-context';
import { CurrentUserStoreService } from 'src/app/core/services/autentication/auth/current-user-store.service';
import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import { PrivacyDebugLoggerService } from 'src/app/core/services/privacy/privacy-debug-logger.service';
import { MediaApplicationErrorService } from 'src/app/core/services/media/media-application-error.service';
import { MediaPhotoCommentsService } from 'src/app/core/services/media/media-photo-comments.service';
import { MediaPublicationService } from 'src/app/core/services/media/media-publication.service';
import { MediaReactionsService, type PhotoRatingRequest, type PhotoRatingSummary } from 'src/app/core/services/media/media-reactions.service';
import { PublicPhotoContinuationService } from 'src/app/core/services/media/public-photo-continuation.service';
import { PublicPhotoAccessService } from 'src/app/core/services/media/public-photo-access.service';
import { PublicVideoPlaybackExposureService } from 'src/app/core/services/media/public-video-playback-exposure.service';
import type { TPhotoViewSource } from 'src/app/core/services/media/photo-view-tracking.service';
import { PublicMediaBadgeComponent } from '../../shared/components/public-media-badge/public-media-badge.component';
import { PublicMediaRecommendationBadgeComponent } from '../../shared/components/public-media-recommendation-badge/public-media-recommendation-badge.component';
import {
  PUBLIC_MEDIA_VIEWER_BLOCKED_TARGET_SELECTOR,
  PublicMediaViewerSwipeGesture,
  canStartPublicMediaViewerSwipe,
  canUsePublicMediaViewerKeyboardNavigation,
  createPublicMediaViewerSwipeGesture,
  resolvePublicMediaViewerSwipeDirection,
  updatePublicMediaViewerSwipeGesture,
} from '../../shared/policies/public-media-viewer-navigation.policy';

export type { TPhotoViewSource } from 'src/app/core/services/media/photo-view-tracking.service';

import { IPhotoComment } from 'src/app/core/interfaces/media/i-photo-comment';
import {
  IPhotoPublicationConfig,
  TPhotoCommentsPolicy,
  TPhotoModerationStatus,
} from 'src/app/core/interfaces/media/i-photo-publication-config';

export interface IProfilePhotoItem {
  id: string;
  url: string;
  alt?: string;
  createdAt?: number;
  path?: string;
  fileName?: string;
  ownerUid?: string;
  visibility?: IPublicPhotoItem['visibility'];
  assetVersion?: number;

  ownerNickname?: string | null;
  ownerPhotoURL?: string | null;
  /** Apenas campos explicitamente transportados pela projeção pública da foto. */
  ownerGender?: string | null;
  ownerOrientation?: string | null;
  ownerMunicipio?: string | null;
  ownerEstado?: string | null;
  officialMediaContext?: IOfficialMediaContextProjection | null;

  commentsEnabled?: boolean;
  commentsPolicy?: TPhotoCommentsPolicy;
  reactionsEnabled?: boolean;
  moderationStatus?: TPhotoModerationStatus;

  publication?: IPhotoPublicationConfig;
}

export interface IPhotoViewerData {
  /**
   * Fallback legado para filas owner-scoped. Em filas públicas mistas,
   * a identidade canônica é `current.ownerUid`.
   */
  ownerUid: string;
  items: IProfilePhotoItem[];
  startIndex: number;
  source?: TPhotoViewSource;
  continuationContext?: IPublicMediaContinuationContext;
}

type ViewerUserLike = {
  uid?: string | null;
  nickname?: string | null;
  displayName?: string | null;
  nome?: string | null;
  name?: string | null;
};

type PhotoInteractionState = {
  commentsEnabled: boolean;
  commentsPolicy: TPhotoCommentsPolicy;
  reactionsEnabled: boolean;
  moderationStatus: TPhotoModerationStatus;
};

type TCommentModerationAction = 'HIDE' | 'DELETE';

type TPhotoCommentThread = {
  root: IPhotoComment;
  replies: IPhotoComment[];
};

const CONTINUATION_PREFETCH_REMAINING_ITEMS = 2;
const CONTINUATION_BATCH_SIZE = 8;
@Component({
  selector: 'app-photo-viewer',
  standalone: true,
  imports: [
    CommonModule,
    A11yModule,
    RouterModule,
    MatDialogModule,
    ReactiveFormsModule,
    PublicMediaBadgeComponent,
    PublicMediaRecommendationBadgeComponent,
    PublicUserIdentityComponent,
  ],
  templateUrl: './photo-viewer.component.html',
  styleUrls: ['./photo-viewer.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PhotoViewerComponent {
  private readonly currentUserStore = inject(CurrentUserStoreService);
  private readonly mediaPublication = inject(MediaPublicationService);
  private readonly mediaError = inject(MediaApplicationErrorService);
  private readonly privacyDebug = inject(PrivacyDebugLoggerService);
  private readonly publicPhotoContinuation = inject(PublicPhotoContinuationService);
  private readonly mediaExposure = inject(PublicVideoPlaybackExposureService);
  private readonly publicPhotoAccess = inject(PublicPhotoAccessService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly changeDetector = inject(ChangeDetectorRef);

  private readonly recordedViewKeys = new Set<string>();
  private photoRevoked = false;
  private continuationExhausted = false;
  private pendingContinuationAdvanceKey: string | null = null;

  index: number;

  readonly loadingContinuation = signal(false);
  readonly continuationAnnouncement = signal('');
  readonly navigationAnnouncement = signal('');
  private photoSwipeGesture: PublicMediaViewerSwipeGesture | null = null;

  readonly commentControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(500)],
  });

  readonly replyControl = new FormControl('', {
    nonNullable: true,
    validators: [Validators.required, Validators.maxLength(500)],
  });

  private readonly currentPhotoIdentitySubject = new BehaviorSubject<string>('');
  readonly currentPhotoIdentity$ = this.currentPhotoIdentitySubject.asObservable().pipe(
    distinctUntilChanged()
  );

  private readonly submittingCommentSubject = new BehaviorSubject<boolean>(false);
  readonly submittingComment$ = this.submittingCommentSubject.asObservable();

  private readonly submittingReplySubject = new BehaviorSubject<boolean>(false);
  readonly submittingReply$ = this.submittingReplySubject.asObservable();

  private readonly togglingLikeSubject = new BehaviorSubject<boolean>(false);
  readonly togglingLike$ = this.togglingLikeSubject.asObservable();

  private readonly replyingToCommentIdSubject = new BehaviorSubject<string | null>(null);
  readonly replyingToCommentId$ = this.replyingToCommentIdSubject.asObservable().pipe(
    distinctUntilChanged()
  );

  private readonly moderatingCommentIdSubject = new BehaviorSubject<string | null>(null);
  readonly moderatingCommentId$ = this.moderatingCommentIdSubject.asObservable().pipe(
    distinctUntilChanged()
  );

  readonly viewerUser$ = this.currentUserStore.user$.pipe(
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly viewerUid$: Observable<string | null> = this.viewerUser$.pipe(
    map((user) => (user as ViewerUserLike | null)?.uid ?? null),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly viewerNickname$: Observable<string> = this.viewerUser$.pipe(
    map((user) => this.resolveViewerNickname(user)),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly currentPhoto$: Observable<IProfilePhotoItem | null> = this.currentPhotoIdentity$.pipe(
    map(() => this.current),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  /** Identidade compacta obtida do item público ativo; nenhum acesso a /users. */
  readonly currentOwnerIdentity$: Observable<PublicUserIdentity | null> =
    this.currentPhoto$.pipe(
      map((photo) => photo ? normalizePublicUserIdentity({
        nickname: photo.ownerNickname,
        photoURL: photo.ownerPhotoURL,
        gender: photo.ownerGender,
        orientation: photo.ownerOrientation,
        municipio: photo.ownerMunicipio,
        estado: photo.ownerEstado,
      }) : null),
      shareReplay({ bufferSize: 1, refCount: true })
    );

  readonly currentOwnerUid$: Observable<string> = this.currentPhoto$.pipe(
    map((photo) => this.resolvePhotoOwnerUid(photo)),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly viewerIsOwner$: Observable<boolean> = combineLatest([
    this.viewerUid$,
    this.currentOwnerUid$,
  ]).pipe(
    map(([uid, ownerUid]) => !!uid && !!ownerUid && uid === ownerUid),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly currentCanComment$: Observable<boolean> = this.currentPhoto$.pipe(
    map((photo) => this.canCommentOnPhoto(photo)),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly currentCanReact$: Observable<boolean> = this.currentPhoto$.pipe(
    map((photo) => this.canReactToPhoto(photo)),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly commentDisabledReason$: Observable<string> = this.currentPhoto$.pipe(
    map((photo) => this.getCommentDisabledReason(photo)),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly ratingValues = [1, 2, 3, 4, 5] as const;
  private readonly ratingActions = new Subject<'read' | 'close' | 'remove' | number>();
  readonly photoRating$ = combineLatest([this.currentPhoto$, this.viewerUid$]).pipe(
    switchMap(([photo, viewer]) => {
      const ownerUid = this.resolvePhotoOwnerUid(photo);
      if (!photo || !viewer || !ownerUid || !this.canReactToPhoto(photo) ||
          (photo.visibility ?? photo.publication?.visibility) !== 'PUBLIC') return of(null);
      let summary: PhotoRatingSummary | null = null;
      const state = (busy: boolean) => ({ busy, summary, canVote: viewer !== ownerUid });
      return this.ratingActions.pipe(
        exhaustMap(action => {
          if (action === 'close') {
            summary = null;
            return of(state(false));
          }
          if (action !== 'read' && (!summary || viewer === ownerUid)) return EMPTY;
          const request: PhotoRatingRequest = {
            ownerUid, photoId: photo.id,
            assetVersion: summary?.assetVersion ?? photo.assetVersion,
            ...(typeof action === 'number' ? { action: 'set' as const, rating: action } : { action }),
          };
          return this.mediaReactionsService.ratePhoto$(request).pipe(
            map(result => {
              summary = result;
              return state(false);
            }),
            startWith(state(true))
          );
        }),
        startWith(state(false))
      );
    }),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  ratePhoto(action: 'read' | 'close' | 'remove' | number): void {
    this.ratingActions.next(action);
  }

  readonly likesCount$: Observable<number> = this.currentPhoto$.pipe(
    switchMap((photo) => {
      const ownerUid = this.resolvePhotoOwnerUid(photo);
      const photoId = String(photo?.id ?? '').trim();

      if (!ownerUid || !photoId) {
        return of(0);
      }

      return this.mediaReactionsService.getPhotoLikesCount$(ownerUid, photoId);
    }),
    catchError(() => of(0)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly likedByViewer$: Observable<boolean> = combineLatest([
    this.currentPhoto$,
    this.viewerUid$,
  ]).pipe(
    switchMap(([photo, viewerUid]) => {
      const ownerUid = this.resolvePhotoOwnerUid(photo);
      const photoId = String(photo?.id ?? '').trim();

      if (!ownerUid || !photoId) {
        return of(false);
      }

      return this.mediaReactionsService.isPhotoLikedByViewer$(
        ownerUid,
        photoId,
        viewerUid
      );
    }),
    catchError(() => of(false)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly commentLength$: Observable<number> = this.commentControl.valueChanges.pipe(
    startWith(this.commentControl.value),
    map((value) => (value ?? '').trim().length),
    distinctUntilChanged()
  );

  readonly replyLength$: Observable<number> = this.replyControl.valueChanges.pipe(
    startWith(this.replyControl.value),
    map((value) => (value ?? '').trim().length),
    distinctUntilChanged()
  );

  readonly comments$: Observable<IPhotoComment[]> = this.currentPhoto$.pipe(
    switchMap((photo) => {
      const ownerUid = this.resolvePhotoOwnerUid(photo);
      const photoId = String(photo?.id ?? '').trim();

      if (!ownerUid || !photoId) {
        return of([] as IPhotoComment[]);
      }

      return this.mediaPhotoCommentsService.watchVisibleComments$(
        ownerUid,
        photoId
      );
    }),
    catchError((error) => {
      this.mediaError.report(error, {
        operation: 'photoViewer.comments',
        reasonHint: 'photo_comments_load_failed',
      });
      return of([] as IPhotoComment[]);
    }),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly commentThreads$: Observable<TPhotoCommentThread[]> = this.comments$.pipe(
    map((comments) => this.buildCommentThreads(comments)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  constructor(
    private readonly dialogRef: MatDialogRef<PhotoViewerComponent>,
    private readonly mediaPhotoCommentsService: MediaPhotoCommentsService,
    private readonly mediaReactionsService: MediaReactionsService,
    private readonly errorNotifier: ErrorNotificationService,
    @Inject(MAT_DIALOG_DATA) public readonly data: IPhotoViewerData
  ) {
    // O dialog passa a possuir sua própria fila mutável. Assim a continuação
    // não altera arrays mantidos por componentes chamadores legados.
    this.data.items = [...(data.items ?? [])];

    this.index = Math.max(
      0,
      Math.min(data.startIndex ?? 0, (this.data.items.length || 1) - 1)
    );

    this.syncCurrentPhotoIdentity();
    // Observa apenas a foto aberta. Ao mudar de item, switchMap encerra a
    // escuta anterior. O backend segue sendo o autor da autorização.
    combineLatest([this.currentPhoto$, this.viewerUid$]).pipe(
      switchMap(([photo, viewerUid]) => {
        const ownerUid = this.resolvePhotoOwnerUid(photo);
        const photoId = String(photo?.id ?? '').trim();
        if (!this.data.source || !ownerUid || !photoId ||
            !viewerUid || viewerUid === ownerUid) {
          return EMPTY;
        }
        const key = this.photoKey(photo);
        return this.mediaExposure.watchActivePhoto$(ownerUid, photoId, viewerUid).pipe(
          map((allowed) => ({ key, allowed, ownerUid, photoId })),
          catchError(() => of({ key, allowed: false, ownerUid, photoId }))
        );
      }),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(({ key, allowed, ownerUid, photoId }) => {
      if (!allowed && !this.photoRevoked && key === this.photoKey(this.current)) {
        this.photoRevoked = true;
        this.publicPhotoAccess.invalidatePublicPhotoAccess({ ownerUid, id: photoId });
        this.cancelSwipeNavigation();
        this.dialogRef.close();
        this.errorNotifier.showWarning(
          'Esta foto não está mais disponível para visualização.'
        );
      }
    });
    this.recordCurrentPhotoView();
    this.announceCurrentPhoto();
    queueMicrotask(() => this.prefetchContinuationIfNeeded());

    this.debug('init', {
      index: this.index,
      count: this.data.items.length,
      hasOwnerUid: !!this.currentOwnerUid,
      continuationEnabled: this.continuationEnabled,
    });
  }

  get current(): IProfilePhotoItem | null {
    return this.data.items?.[this.index] ?? null;
  }

  get currentOwnerUid(): string {
    return this.resolvePhotoOwnerUid(this.current);
  }

  get hasPrev(): boolean {
    return this.index > 0;
  }

  get hasNext(): boolean {
    if (this.index < this.data.items.length - 1) {
      return true;
    }

    return this.continuationEnabled && !this.continuationExhausted;
  }

  get waitingForContinuation(): boolean {
    return this.loadingContinuation() && this.index >= this.data.items.length - 1;
  }

  private get continuationEnabled(): boolean {
    return !!this.data.source;
  }

  @HostListener('document:keydown.arrowleft', ['$event'])
  @HostListener('document:keydown.arrowup', ['$event'])
  onArrowLeft(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;

    if (!canUsePublicMediaViewerKeyboardNavigation(
      keyboardEvent,
      PUBLIC_MEDIA_VIEWER_BLOCKED_TARGET_SELECTOR
    ) || !this.hasPrev) {
      return;
    }

    keyboardEvent.preventDefault();
    this.prev();
  }

  @HostListener('document:keydown.arrowright', ['$event'])
  @HostListener('document:keydown.arrowdown', ['$event'])
  onArrowRight(event: Event): void {
    const keyboardEvent = event as KeyboardEvent;

    if (!canUsePublicMediaViewerKeyboardNavigation(
      keyboardEvent,
      PUBLIC_MEDIA_VIEWER_BLOCKED_TARGET_SELECTOR
    ) || !this.hasNext) {
      return;
    }

    keyboardEvent.preventDefault();
    this.next();
  }

  onSwipePointerDown(event: PointerEvent): void {
    if (!canStartPublicMediaViewerSwipe(event, {
      axis: 'horizontal',
      blockedTargetSelector: PUBLIC_MEDIA_VIEWER_BLOCKED_TARGET_SELECTOR,
      navigationAvailable: this.hasPrev || this.hasNext,
    })) {
      this.cancelSwipeNavigation();
      return;
    }

    this.photoSwipeGesture = createPublicMediaViewerSwipeGesture(event);
  }

  onSwipePointerMove(event: PointerEvent): void {
    const gesture = this.photoSwipeGesture;

    if (
      gesture &&
      updatePublicMediaViewerSwipeGesture(gesture, event, 'horizontal') &&
      event.cancelable
    ) {
      event.preventDefault();
    }
  }

  onSwipePointerUp(event: PointerEvent): void {
    const gesture = this.photoSwipeGesture;
    this.photoSwipeGesture = null;

    if (!gesture) {
      return;
    }

    const direction = resolvePublicMediaViewerSwipeDirection(
      gesture,
      event,
      'horizontal'
    );

    if (direction === 'previous') {
      this.prev();
    } else if (direction === 'next') {
      this.next();
    }
  }

  cancelSwipeNavigation(): void {
    this.photoSwipeGesture = null;
  }

  close(): void {
    this.dialogRef.close();
  }

  prev(): void {
    if (!this.hasPrev) {
      return;
    }

    this.pendingContinuationAdvanceKey = null;
    this.changeIndex(this.index - 1);
  }

  next(): void {
    if (this.index < this.data.items.length - 1) {
      this.pendingContinuationAdvanceKey = null;
      this.changeIndex(this.index + 1);
      return;
    }

    if (!this.continuationEnabled || this.continuationExhausted) {
      return;
    }

    this.pendingContinuationAdvanceKey = this.photoKey(this.current);
    this.loadContinuation();
  }

  toggleLike(): void {
    const current = this.current;
    const ownerUid = this.resolvePhotoOwnerUid(current);

    if (!current?.id || !ownerUid) {
      this.errorNotifier.showWarning('Nenhuma foto ativa para reagir.');
      return;
    }

    this.togglingLikeSubject.next(true);

    combineLatest([this.viewerUid$, this.currentCanReact$])
      .pipe(
        take(1),
        switchMap(([viewerUid, canReact]) => {
          if (!viewerUid) {
            this.errorNotifier.showWarning('Entre na sua conta para curtir.');
            return EMPTY;
          }

          if (!canReact) {
            this.errorNotifier.showWarning('Reações indisponíveis nesta foto.');
            return EMPTY;
          }

          return this.mediaReactionsService.toggleLikePhoto$(
            ownerUid,
            current.id,
            viewerUid
          );
        }),
        catchError((error) => {
          this.mediaError.report(error, {
            operation: 'photoViewer.toggleLike',
            reasonHint: 'photo_reaction_failed',
          });
          return EMPTY;
        }),
        finalize(() => this.togglingLikeSubject.next(false))
      )
      .subscribe();
  }

  submitComment(event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();

    const current = this.current;
    const ownerUid = this.resolvePhotoOwnerUid(current);
    const safeComment = (this.commentControl.value ?? '')
      .replace(/\s+/g, ' ')
      .trim();

    this.debug('submitComment clicked', {
      hasCurrentPhoto: !!current?.id,
      photoId: current?.id ?? null,
      ownerUid,
      commentLength: safeComment.length,
    });

    if (!current?.id || !ownerUid) {
      this.errorNotifier.showWarning('Nenhuma foto ativa para comentar.');
      return;
    }

    if (!safeComment) {
      this.errorNotifier.showWarning('Digite um comentário antes de enviar.');
      return;
    }

    if (safeComment.length > 500) {
      this.errorNotifier.showWarning('O comentário excede o limite de 500 caracteres.');
      return;
    }

    this.submittingCommentSubject.next(true);

    combineLatest([
      this.viewerUid$,
      this.viewerNickname$,
      this.currentCanComment$,
    ])
      .pipe(
        take(1),
        switchMap(([viewerUid, viewerNickname, canComment]) => {
          if (!viewerUid) {
            this.errorNotifier.showWarning('Entre na sua conta para comentar.');
            return of(null);
          }

          if (!canComment) {
            this.errorNotifier.showWarning('Comentários indisponíveis nesta foto.');
            return of(null);
          }

          return this.mediaPhotoCommentsService.createComment$({
            ownerUid,
            photoId: current.id,
            authorUid: viewerUid,
            authorNickname: viewerNickname,
            content: safeComment,
          });
        }),
        catchError((error) => {
          this.mediaError.report(error, {
            operation: 'photoViewer.submitComment',
            reasonHint: 'photo_comment_failed',
          });
          return of(null);
        }),
        finalize(() => this.submittingCommentSubject.next(false))
      )
      .subscribe((commentId) => {
        this.debug('submitComment result', {
          hasCommentId: !!commentId,
          commentId,
        });

        if (!commentId) {
          return;
        }

        this.commentControl.setValue('');
        this.errorNotifier.showSuccess('Comentário adicionado.');
      });
  }

  startReply(comment: IPhotoComment): void {
    if (!comment?.id) {
      return;
    }

    if (comment.parentCommentId) {
      this.errorNotifier.showWarning('Respostas encadeadas não são permitidas.');
      return;
    }

    this.replyControl.setValue('');
    this.replyingToCommentIdSubject.next(comment.id);
  }

  cancelReply(): void {
    this.replyControl.setValue('');
    this.replyingToCommentIdSubject.next(null);
  }

  submitReply(comment: IPhotoComment, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();

    const current = this.current;
    const ownerUid = this.resolvePhotoOwnerUid(current);
    const safeReply = (this.replyControl.value ?? '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!current?.id || !ownerUid || !comment?.id) {
      this.errorNotifier.showWarning('Comentário inválido para resposta.');
      return;
    }

    if (!safeReply) {
      this.errorNotifier.showWarning('Digite uma resposta antes de enviar.');
      return;
    }

    if (safeReply.length > 500) {
      this.errorNotifier.showWarning('A resposta excede o limite de 500 caracteres.');
      return;
    }

    this.submittingReplySubject.next(true);

    combineLatest([this.viewerIsOwner$, this.currentCanComment$])
      .pipe(
        take(1),
        switchMap(([viewerIsOwner, canComment]) => {
          if (!viewerIsOwner) {
            this.errorNotifier.showWarning('Somente o dono da foto pode responder como perfil.');
            return of(null);
          }

          if (!canComment) {
            this.errorNotifier.showWarning('Comentários indisponíveis nesta foto.');
            return of(null);
          }

          return this.mediaPhotoCommentsService.replyToComment$({
            ownerUid,
            photoId: current.id,
            parentCommentId: comment.id,
            content: safeReply,
          });
        }),
        catchError((error) => {
          this.mediaError.report(error, {
            operation: 'photoViewer.submitReply',
            reasonHint: 'photo_reply_failed',
          });
          return of(null);
        }),
        finalize(() => this.submittingReplySubject.next(false))
      )
      .subscribe((replyId) => {
        if (!replyId) {
          return;
        }

        this.cancelReply();
        this.errorNotifier.showSuccess('Resposta adicionada.');
      });
  }

  hideComment(comment: IPhotoComment): void {
    this.moderateComment(comment, 'HIDE');
  }

  deleteComment(comment: IPhotoComment): void {
    this.moderateComment(comment, 'DELETE');
  }

  canShowReplyAction(comment: IPhotoComment, viewerIsOwner: boolean | null): boolean {
    return !!viewerIsOwner && !!comment?.id && !comment.parentCommentId;
  }

  canShowHideAction(viewerIsOwner: boolean | null): boolean {
    return !!viewerIsOwner;
  }

  canShowDeleteAction(
    comment: IPhotoComment,
    viewerUid: string | null,
    viewerIsOwner: boolean | null
  ): boolean {
    return !!comment?.id && (!!viewerIsOwner || (!!viewerUid && viewerUid === comment.authorUid));
  }

  isReplyingTo(
    comment: IPhotoComment,
    replyingToCommentId: string | null | undefined
  ): boolean {
    return !!comment?.id && comment.id === replyingToCommentId;
  }

  private changeIndex(nextIndex: number): void {
    this.cancelSwipeNavigation();
    this.photoRevoked = false;
    this.index = nextIndex;
    this.commentControl.setValue('');
    this.cancelReply();
    this.syncCurrentPhotoIdentity();
    this.recordCurrentPhotoView();
    this.announceCurrentPhoto();
    this.continuationAnnouncement.set('');
    queueMicrotask(() => this.prefetchContinuationIfNeeded());
  }

  private prefetchContinuationIfNeeded(): void {
    if (
      !this.continuationEnabled ||
      this.continuationExhausted ||
      this.loadingContinuation() ||
      !this.current
    ) {
      return;
    }

    const remainingItems = Math.max(
      0,
      this.data.items.length - this.index - 1
    );

    if (remainingItems <= CONTINUATION_PREFETCH_REMAINING_ITEMS) {
      this.loadContinuation();
    }
  }

  private loadContinuation(): void {
    if (
      !this.continuationEnabled ||
      this.continuationExhausted ||
      this.loadingContinuation() ||
      !this.current
    ) {
      return;
    }

    this.loadingContinuation.set(true);

    this.viewerUid$
      .pipe(
        take(1),
        switchMap((viewerUid) =>
          this.publicPhotoContinuation.loadContinuation$({
            existingItems: this.data.items,
            source: this.data.source,
            excludeOwnerUid: viewerUid,
            limit: CONTINUATION_BATCH_SIZE,
            continuationContext: this.data.continuationContext,
          })
        ),
        takeUntilDestroyed(this.destroyRef),
        finalize(() => {
          this.loadingContinuation.set(false);
          this.changeDetector.markForCheck();
        })
      )
      .subscribe((result) => {
        const pendingAdvanceKey = this.pendingContinuationAdvanceKey;
        const currentKey = this.photoKey(this.current);

        if (result.exhausted) {
          this.continuationExhausted = true;
        }

        const appendedCount = this.appendContinuationItems(result.items);
        this.changeDetector.markForCheck();

        if (
          pendingAdvanceKey &&
          pendingAdvanceKey === currentKey &&
          this.index < this.data.items.length - 1
        ) {
          this.pendingContinuationAdvanceKey = null;
          this.changeIndex(this.index + 1);
          return;
        }

        if (pendingAdvanceKey && pendingAdvanceKey === currentKey) {
          this.pendingContinuationAdvanceKey = null;

          if (result.failed) {
            this.errorNotifier.showWarning(
              'Não foi possível carregar a próxima foto agora. Tente novamente.'
            );
          } else if (result.exhausted) {
            this.continuationAnnouncement.set(
              'Não há mais fotos para mostrar.'
            );
          }
        }

        if (appendedCount > 0) {
          this.prefetchContinuationIfNeeded();
        }
      });
  }

  private appendContinuationItems(
    candidates: readonly IPublicPhotoItem[]
  ): number {
    const seen = new Set(
      this.data.items.map((item) => this.photoKey(item))
    );
    let appendedCount = 0;

    for (const candidate of candidates) {
      const key = this.photoKey(candidate);

      if (!key || seen.has(key)) {
        continue;
      }

      seen.add(key);
      this.data.items.push(candidate);
      appendedCount += 1;
    }

    return appendedCount;
  }

  private recordCurrentPhotoView(): void {
    const current = this.current;
    const ownerUid = this.resolvePhotoOwnerUid(current);
    const photoId = (current?.id || '').trim();
    const state = this.getPhotoInteractionState(current);

    if (!ownerUid || !photoId || state.moderationStatus !== 'APPROVED') {
      return;
    }

    const viewKey = `${ownerUid}:${photoId}`;

    if (this.recordedViewKeys.has(viewKey)) {
      return;
    }

    combineLatest([this.viewerUid$, this.viewerIsOwner$])
      .pipe(
        take(1),
        switchMap(([viewerUid, viewerIsOwner]) => {
          if (!viewerUid || viewerIsOwner) {
            return EMPTY;
          }

          this.recordedViewKeys.add(viewKey);

          return this.mediaPublication.recordPhotoView$(
            ownerUid,
            photoId,
            this.data.source ?? 'profile'
          );
        }),
        catchError(() => EMPTY)
      )
      .subscribe();
  }

  private moderateComment(
    comment: IPhotoComment,
    action: TCommentModerationAction
  ): void {
    const current = this.current;
    const ownerUid = this.resolvePhotoOwnerUid(current);

    if (!current?.id || !ownerUid || !comment?.id) {
      this.errorNotifier.showWarning('Comentário inválido.');
      return;
    }

    this.moderatingCommentIdSubject.next(comment.id);

    combineLatest([this.viewerUid$, this.viewerIsOwner$])
      .pipe(
        take(1),
        switchMap(([viewerUid, viewerIsOwner]) => {
          if (action === 'HIDE' && !viewerIsOwner) {
            this.errorNotifier.showWarning('Somente o dono da foto pode ocultar comentários.');
            return of(null);
          }

          if (
            action === 'DELETE' &&
            !viewerIsOwner &&
            (!viewerUid || viewerUid !== comment.authorUid)
          ) {
            this.errorNotifier.showWarning('Você não tem permissão para remover este comentário.');
            return of(null);
          }

          if (action === 'HIDE') {
            return this.mediaPhotoCommentsService.hideComment$(
              ownerUid,
              current.id,
              comment.id
            );
          }

          return this.mediaPhotoCommentsService.deleteComment$(
            ownerUid,
            current.id,
            comment.id
          );
        }),
        catchError((error) => {
          this.mediaError.report(error, {
            operation: 'photoViewer.moderateComment',
            reasonHint: 'photo_comment_moderation_failed',
          });
          return of(null);
        }),
        finalize(() => this.moderatingCommentIdSubject.next(null))
      )
      .subscribe((status) => {
        if (!status) {
          return;
        }

        if (action === 'HIDE') {
          this.errorNotifier.showSuccess('Comentário ocultado.');
          return;
        }

        this.errorNotifier.showSuccess('Comentário removido.');
      });
  }

  private syncCurrentPhotoIdentity(): void {
    this.currentPhotoIdentitySubject.next(this.photoKey(this.current));
  }

  private resolvePhotoOwnerUid(photo: IProfilePhotoItem | null | undefined): string {
    return String(photo?.ownerUid ?? this.data.ownerUid ?? '').trim();
  }

  private photoKey(photo: IProfilePhotoItem | null | undefined): string {
    const ownerUid = this.resolvePhotoOwnerUid(photo);
    const photoId = String(photo?.id ?? '').trim();
    return ownerUid && photoId ? `${ownerUid}:${photoId}` : '';
  }

  private getPhotoInteractionState(photo: IProfilePhotoItem | null): PhotoInteractionState {
    const publication = photo?.publication;

    return {
      commentsEnabled: photo?.commentsEnabled ?? publication?.commentsEnabled ?? false,
      commentsPolicy: photo?.commentsPolicy ?? publication?.commentsPolicy ?? 'OFF',
      reactionsEnabled: photo?.reactionsEnabled ?? publication?.reactionsEnabled ?? false,
      moderationStatus:
        photo?.moderationStatus ?? publication?.moderationStatus ?? 'PRIVATE',
    };
  }

  private canCommentOnPhoto(photo: IProfilePhotoItem | null): boolean {
    const state = this.getPhotoInteractionState(photo);

    return (
      state.moderationStatus === 'APPROVED' &&
      state.commentsEnabled === true &&
      state.commentsPolicy === 'EVERYONE'
    );
  }

  private canReactToPhoto(photo: IProfilePhotoItem | null): boolean {
    const state = this.getPhotoInteractionState(photo);

    return state.moderationStatus === 'APPROVED' && state.reactionsEnabled === true;
  }

  private getCommentDisabledReason(photo: IProfilePhotoItem | null): string {
    if (!photo) {
      return 'Nenhuma foto ativa.';
    }

    const state = this.getPhotoInteractionState(photo);

    if (state.moderationStatus !== 'APPROVED') {
      return 'Comentários disponíveis apenas após aprovação da foto.';
    }

    if (!state.commentsEnabled) {
      return 'Comentários desativados nesta foto.';
    }

    if (state.commentsPolicy !== 'EVERYONE') {
      return 'Comentários restritos pela configuração da foto.';
    }

    return '';
  }

  private buildCommentThreads(comments: IPhotoComment[]): TPhotoCommentThread[] {
    const rootComments = comments.filter((comment) => !comment.parentCommentId);
    const rootIds = new Set(
      rootComments
        .map((comment) => comment.id)
        .filter((id): id is string => !!id)
    );

    const repliesByParentId = new Map<string, IPhotoComment[]>();

    for (const comment of comments) {
      const parentCommentId = comment.parentCommentId;

      if (!parentCommentId || !rootIds.has(parentCommentId)) {
        continue;
      }

      const currentReplies = repliesByParentId.get(parentCommentId) ?? [];
      currentReplies.push(comment);
      repliesByParentId.set(parentCommentId, currentReplies);
    }

    return rootComments.map((root) => ({
      root,
      replies: root.id ? repliesByParentId.get(root.id) ?? [] : [],
    }));
  }

  private resolveViewerNickname(user: unknown): string {
    const currentUser = user as ViewerUserLike | null;

    const nickname =
      currentUser?.nickname ??
      currentUser?.displayName ??
      currentUser?.nome ??
      currentUser?.name ??
      'Usuário';

    const safeNickname = String(nickname ?? '').trim();

    return safeNickname ? safeNickname.slice(0, 40) : 'Usuário';
  }

  private announceCurrentPhoto(): void {
    const current = this.current;

    if (!current) {
      this.navigationAnnouncement.set('');
      return;
    }

    const label = String(current.alt ?? '').trim() || 'Foto do perfil';
    this.navigationAnnouncement.set(
      `${this.index + 1} de ${this.data.items.length}. ${label}.`
    );
  }

  private debug(message: string, extra?: unknown): void {
    this.privacyDebug.log('media', `PhotoViewer: ${message}`, extra);
  }
}
