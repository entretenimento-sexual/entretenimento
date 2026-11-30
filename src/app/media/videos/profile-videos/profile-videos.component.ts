// src/app/media/videos/profile-videos/profile-videos.component.ts
// -----------------------------------------------------------------------------
// Vídeos do usuário: publicar ou descartar, sem estado privado gerenciável.
// -----------------------------------------------------------------------------

import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  FormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterModule } from '@angular/router';
import {
  BehaviorSubject,
  EMPTY,
  Observable,
  Subscription,
  combineLatest,
  of,
} from 'rxjs';
import {
  catchError,
  distinctUntilChanged,
  finalize,
  map,
  shareReplay,
  switchMap,
  take,
  takeUntil,
} from 'rxjs/operators';
import type { ErrorSessionOrigin } from 'src/app/core/services/error-handler/notification-session-lifecycle.service';

import { IVideoItem } from 'src/app/core/interfaces/media/i-video-item';
import { IVideoPublicationSettingsInput } from 'src/app/core/interfaces/media/i-video-publication-config';
import { CurrentUserStoreService } from 'src/app/core/services/autentication/auth/current-user-store.service';
import { PlatformSubscriptionAccessService } from 'src/app/core/services/subscriptions/platform-subscription-access.service';
import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import { MediaApplicationErrorService } from 'src/app/core/services/media/media-application-error.service';
import {
  resolveVideoProcessingFailureFeedback,
  type VideoProcessingFailureFeedback,
} from 'src/app/core/services/media/video-processing-failure-feedback.policy';
import { resolveMediaPolicyDeniedMessage } from 'src/app/core/services/media/media-policy-feedback.policy';
import { MEDIA_VIDEO_MAX_BYTES } from 'src/app/core/services/media/media-format.policy';
import {
  IMediaPolicyResult,
  IMediaPolicyViewerSnapshot,
  MediaPolicyService,
} from 'src/app/core/services/media/media-policy.service';
import { VideoEditorLauncherService } from 'src/app/core/services/media/video-editor-launcher.service';
import { IVideoEditorState, type VideoEditorProcessedResult } from 'src/app/core/services/media/video-editor-result.model';
import { VideoPublicationService } from 'src/app/core/services/media/video-publication.service';
import { MediaPublicQueryService } from 'src/app/core/services/media/media-public-query.service';
import {
  PublicProfileVideoPaginationService,
} from 'src/app/core/services/media/public-profile-video-pagination.service';
import { buildOwnerVideoViewerRequest, resolveOwnerVideoGallerySelection$ } from './owner-video-gallery-navigation';
import {
  VIDEO_UPLOAD_ACCEPT,
  VIDEO_UPLOAD_FORMAT_LABEL,
} from 'src/app/core/services/media/video-upload-format.policy';
import {
  IVideoUploadFlowEvent,
  VideoUploadFlowService,
  VideoUploadProgressPhase,
} from 'src/app/core/services/media/video-upload-flow.service';
import {
  ConfirmationDialogComponent,
  ConfirmationDialogData,
} from 'src/app/shared/components-globais/confirmation-dialog/confirmation-dialog.component';
import { ProfileVideoLibraryFacade } from '../state/profile-video-library.facade';
import {
  PrivateVideoPreviewVisibilityDirective,
  type PrivateVideoPreviewVisibilityChange,
} from './private-video-preview-visibility.directive';
import type { IProfileVideoViewItem } from '../state/profile-video-library.models';
import {
  canPlayPublishedVideo,
  filterProfileVideoGallery,
  type ProfileVideoGalleryFilter,
} from './profile-video-gallery.policy';
import { VideoSimpleEditorControlsComponent, type VideoEditorControlContext, type VideoEditorScopedChange } from '../video-editor/video-editor-controls.entrypoint';
import { PublicVideoViewerLauncherService } from '../public-video-viewer/public-video-viewer-launcher.service';
import { VideoLibraryService } from 'src/app/core/services/media/video-library.service';
import { OwnerPrivateVideoViewerComponent } from './owner-private-video-viewer.component';
import { PageHeaderComponent } from 'src/app/shared/page-header/page-header.component';
import { MediaActionMenuComponent } from 'src/app/media/shared/components/media-action-menu/media-action-menu.component';

interface VideoUploadFailureFeedback {
  title: string;
  message: string;
  recovery: string;
  retryable: boolean;
}

interface VideoUploadDraftContext {
  readonly origin: ErrorSessionOrigin;
  readonly ownerUid: string;
}

type VideoBusyAction = 'delete' | 'save';
type VideoUploadUiPhase =
  | 'IDLE'
  | 'READY'
  | 'PREPARING'
  | 'UPLOADING'
  | 'SAVING'
  | 'DONE';

const DENY_UNKNOWN: IMediaPolicyResult = {
  decision: 'DENY',
  reason: 'UNKNOWN',
};

@Component({
  selector: 'app-profile-videos',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterModule,
    VideoSimpleEditorControlsComponent,
    PageHeaderComponent,
    MediaActionMenuComponent,
    PrivateVideoPreviewVisibilityDirective,
  ],
  templateUrl: './profile-videos.component.html',
  styleUrls: [
    './profile-videos.component.css',
    './profile-videos-settings.component.css',
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfileVideosComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly publicMediaQuery = inject(MediaPublicQueryService);
  private readonly videoPagination = inject(PublicProfileVideoPaginationService);
  private readonly videoViewerLauncher = inject(PublicVideoViewerLauncherService);
  private readonly videoLibrary = inject(VideoLibraryService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly currentUserStore = inject(CurrentUserStoreService);
  private readonly subscriptionAccess = inject(PlatformSubscriptionAccessService);
  readonly canPublishToFriends$ = this.subscriptionAccess.isSubscriber$;
  private readonly profileVideoLibrary = inject(ProfileVideoLibraryFacade);
  private readonly videoPublication = inject(VideoPublicationService);
  private readonly videoUploadFlow = inject(VideoUploadFlowService);
  private readonly videoEditor = inject(VideoEditorLauncherService);
  private readonly mediaPolicy = inject(MediaPolicyService);
  private readonly errorNotification = inject(ErrorNotificationService);
  private readonly mediaError = inject(MediaApplicationErrorService);
  private readonly dialog = inject(MatDialog);

  private readonly uploadDialogRef =
    viewChild<ElementRef<HTMLDialogElement>>('uploadDialog');
  private readonly publicationSettingsDialogRef =
    viewChild<ElementRef<HTMLDialogElement>>('publicationSettingsDialog');
  private readonly videoInputRef =
    viewChild<ElementRef<HTMLInputElement>>('videoInput');

  readonly videoUploadAccept = VIDEO_UPLOAD_ACCEPT;
  readonly videoUploadFormatLabel = VIDEO_UPLOAD_FORMAT_LABEL;
  readonly videoUploadMaxMegabytes = Number(
    (MEDIA_VIDEO_MAX_BYTES / (1024 * 1024)).toFixed(1)
  );

  private readonly busyActionsSubject = new BehaviorSubject<
    ReadonlyMap<string, VideoBusyAction>
  >(new Map());
  readonly busyActions$ = this.busyActionsSubject.asObservable();

  private readonly editingVideoIdSubject = new BehaviorSubject<string | null>(
    null
  );
  readonly editingVideoId$ = this.editingVideoIdSubject.asObservable();

  readonly uploadPublicationForm = this.formBuilder.nonNullable.group({
    visibility: [null as 'PUBLIC' | 'FRIENDS' | null, [Validators.required]],
    title: ['', [Validators.maxLength(120)]],
    description: ['', [Validators.maxLength(1000)]],
    reactionsEnabled: [true],
    commentsEnabled: [true],
    ratingsEnabled: [true],
  });

  readonly publicationSettingsForm = this.formBuilder.nonNullable.group({
    title: ['', [Validators.maxLength(120)]],
    description: ['', [Validators.maxLength(1000)]],
    reactionsEnabled: [true],
    commentsEnabled: [true],
    ratingsEnabled: [true],
  });

  private readonly selectedFileSubject = new BehaviorSubject<File | null>(null);
  readonly selectedFile$ = this.selectedFileSubject.asObservable();
  editorDraftContext: VideoEditorControlContext | null = null;

  private readonly previewUrlSubject = new BehaviorSubject<string | null>(null);
  readonly previewUrl$ = this.previewUrlSubject.asObservable();

  readonly selectedPosterBlob$ = this.videoEditor.posterBlobForSource$('profile-videos');
  private readonly preparedVideoSubject = new BehaviorSubject<VideoEditorProcessedResult | null>(null);
  readonly preparedVideo$ = this.preparedVideoSubject.asObservable();
  readonly editorState$ = combineLatest([
    this.videoEditor.stateForSource$('profile-videos'), this.preparedVideo$,
  ]).pipe(map(([state, prepared]) => prepared
    ? { recipe: prepared.recipe, valid: true, loading: false, error: null }
    : state));

  private readonly uploadPhaseSubject = new BehaviorSubject<VideoUploadUiPhase>(
    'IDLE'
  );
  readonly uploadPhase$ = this.uploadPhaseSubject.asObservable();

  private readonly uploadProgressSubject = new BehaviorSubject<number>(0);
  readonly uploadProgress$ = this.uploadProgressSubject.asObservable();

  private readonly uploadStepSubject = new BehaviorSubject<string>('');
  readonly uploadStep$ = this.uploadStepSubject.asObservable();

  private readonly uploadFailureSubject =
    new BehaviorSubject<VideoUploadFailureFeedback | null>(null);
  readonly uploadFailure$ = this.uploadFailureSubject.asObservable();

  private uploadSubscription: Subscription | null = null;
  private editorLaunchSubscription: Subscription | null = null;
  private cancelRequestedByUser = false;
  private uploadDraftContext: VideoUploadDraftContext | null = null;
  private draftRevocation: Subscription | null = null;

  readonly viewer$: Observable<IMediaPolicyViewerSnapshot | null | undefined> =
    this.currentUserStore.user$.pipe(
      map((user) =>
        user
          ? {
              uid: user.uid,
              emailVerified: user.emailVerified === true,
              profileCompleted: user.profileCompleted === true,
              interactionBlocked: user.interactionBlocked === true,
            }
          : user
      ),
      distinctUntilChanged((previous, current) =>
        previous === current ||
        (!!previous &&
          !!current &&
          previous.uid === current.uid &&
          previous.emailVerified === current.emailVerified &&
          previous.profileCompleted === current.profileCompleted &&
          previous.interactionBlocked === current.interactionBlocked)
      ),
      shareReplay({ bufferSize: 1, refCount: true })
    );

  readonly viewerUid$: Observable<string | null> = this.viewer$.pipe(
    map((user) => user?.uid ?? null),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly ownerUid$: Observable<string> = combineLatest([
    this.route.paramMap.pipe(
      map((params) => params.get('id')),
      distinctUntilChanged()
    ),
    this.viewerUid$,
  ]).pipe(
    map(([routeUid, viewerUid]) => routeUid ?? viewerUid ?? ''),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly isOwner$: Observable<boolean> = combineLatest([
    this.viewerUid$,
    this.ownerUid$,
  ]).pipe(
    map(([viewerUid, ownerUid]) => !!viewerUid && viewerUid === ownerUid),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly uploadPolicyResult$: Observable<IMediaPolicyResult> = combineLatest([
    this.viewer$,
    this.ownerUid$,
  ]).pipe(
    switchMap(([viewer, ownerUid]) =>
      ownerUid
        ? this.mediaPolicy.canUploadProfileVideosForViewer$(viewer, ownerUid)
        : of(DENY_UNKNOWN)
    ),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly canUpload$ = this.uploadPolicyResult$.pipe(
    map((result) => result.decision === 'ALLOW'),
    distinctUntilChanged()
  );

  readonly selectedFileName$ = this.selectedFile$.pipe(
    map((file) => file?.name ?? null),
    distinctUntilChanged()
  );

  readonly viewItems$: Observable<IProfileVideoViewItem[]> =
    this.profileVideoLibrary.viewItems$;
  readonly videoLibraryStatus$ = this.profileVideoLibrary.status$;
  readonly videoLibraryError$ = this.profileVideoLibrary.errorMessage$;
  readonly openingVideoId = signal<string | null>(null);
  private readonly galleryFilterSubject =
    new BehaviorSubject<ProfileVideoGalleryFilter>('all');
  readonly galleryFilter$ = this.galleryFilterSubject.asObservable();
  readonly galleryItems$ = combineLatest([
    this.viewItems$, this.galleryFilter$,
  ]).pipe(
    map(([items, filter]) => filterProfileVideoGallery(items, filter)),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  setGalleryFilter(filter: ProfileVideoGalleryFilter): void {
    this.galleryFilterSubject.next(filter);
  }

  retryVideoLibrary(): void {
    this.profileVideoLibrary.retry();
  }

  constructor() {
    // Uma expiração de assinatura invalida imediatamente a seleção de Amigos.
    // Não alteramos a audiência para Público sem decisão expressa.
    this.canPublishToFriends$.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((allowed) => {
        if (!allowed && this.uploadPublicationForm.controls.visibility.value === 'FRIENDS') {
          this.uploadPublicationForm.controls.visibility.setValue(null);
        }
      });

    combineLatest([this.ownerUid$, this.isOwner$]).pipe(
      map(([ownerUid, isOwner]) => isOwner && ownerUid ? ownerUid : null),
      distinctUntilChanged(),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((ownerUid) => this.profileVideoLibrary.watchOwner(ownerUid));

    combineLatest([this.ownerUid$, this.isOwner$]).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(([ownerUid, isOwner]) => {
      const context = this.uploadDraftContext;
      if (context && (!isOwner || context.ownerUid !== ownerUid)) this.releaseEditorSelection(true);
    });

    this.videoEditor.draftForSource$('profile-videos').pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((draft) => {
      if (draft) {
        return;
      }

      const reason = this.videoEditor.lastTeardownReason;
      if (reason === 'expired' || reason === 'auth-changed') {
        this.releaseEditorSelection(reason === 'auth-changed');
      }
    });

    this.destroyRef.onDestroy(() => {
      this.profileVideoLibrary.stop();
      this.releaseEditorSelection();
    });
  }

  openUploadDialog(): void {
    const dialog = this.uploadDialogRef()?.nativeElement;
    if (!dialog || dialog.open) {
      return;
    }

    dialog.showModal();
  }

  closeUploadDialog(): void {
    if (this.isUploadActive()) {
      return;
    }

    const dialog = this.uploadDialogRef()?.nativeElement;
    if (dialog?.open) {
      dialog.close();
    }
    // Não conservar gravações da câmera quando o usuário fecha o editor.
    this.resetSelection(this.videoInputRef()?.nativeElement);
  }

  onVideoSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;

    if (!file) {
      return;
    }

    if (this.isUploadActive()) {
      input.value = '';
      return;
    }

    // Libera a seleção nativa para permitir gravar de novo o mesmo arquivo.
    // O File segue somente em memória até a publicação explícita.
    input.value = '';

    const origin = this.mediaError.captureSessionOrigin();
    const ownerUid = this.currentUserStore.getLoggedUserUIDSnapshot();
    if (!origin || !ownerUid || !this.mediaError.isCurrentSessionOrigin(origin)) return;
    this.releaseEditorSelection();
    const context: VideoUploadDraftContext = { origin, ownerUid };
    this.uploadDraftContext = context;
    const revocation = this.mediaError.observeSessionOriginRevocation$(origin).pipe(
      take(1), takeUntilDestroyed(this.destroyRef)
    ).subscribe(() => {
      if (this.uploadDraftContext === context) this.releaseEditorSelection(true);
    });
    if (!this.isCurrentUploadDraft(context)) { revocation.unsubscribe(); return; }
    this.draftRevocation = revocation;
    let subscription: Subscription | null = null;

    const launch$ = combineLatest([this.ownerUid$, this.isOwner$, this.uploadPolicyResult$]).pipe(
      take(1),
      switchMap(([routeOwner, isOwner, policy]) => {
        if (!this.isCurrentUploadDraft(context)) return EMPTY;
        if (!isOwner || routeOwner !== ownerUid || policy.decision !== 'ALLOW') {
          this.releaseEditorSelection();
          return EMPTY;
        }
        return this.videoEditor.launchFile$(file, { source: 'profile-videos' });
      }),
      take(1),
      takeUntil(this.mediaError.observeSessionOriginRevocation$(origin)),
      takeUntilDestroyed(this.destroyRef)
    );

    subscription = launch$.subscribe({
      next: (draft) => {
        if (!this.isCurrentUploadDraft(context) || draft.ownerUid !== ownerUid || draft.file !== file) return;
        if (this.editorLaunchSubscription === subscription) {
          this.editorLaunchSubscription = null;
        }

        const identity = this.videoEditor.captureDraftIdentity('profile-videos');
        if (!identity || !this.videoEditor.isCurrentDraftIdentity(identity)) {
          this.releaseEditorSelection();
          return;
        }
        this.editorDraftContext = {
          file,
          identity,
          isCurrent: candidate => this.isCurrentUploadDraft(context) &&
            this.videoEditor.isCurrentDraftIdentity(candidate),
        };
        this.uploadFailureSubject.next(null);
        this.revokePreviewUrl();
        this.selectedFileSubject.next(file);
        this.previewUrlSubject.next(URL.createObjectURL(file));
        this.uploadPublicationForm.reset({
      visibility: null,
          title: '',
          description: '',
          reactionsEnabled: true,
          commentsEnabled: true,
          ratingsEnabled: true,
        });
        this.uploadPhaseSubject.next('READY');
        this.uploadProgressSubject.next(0);
        this.uploadStepSubject.next('');
      },
      error: () => {
        if (this.editorLaunchSubscription === subscription) {
          this.editorLaunchSubscription = null;
        }

        if (!this.isCurrentUploadDraft(context)) return;
        input.value = '';
        this.releaseEditorSelection();
        // VideoEditorLauncherService já apresentou e diagnosticou a falha.
      },
    });

    if (this.isCurrentUploadDraft(context)) this.editorLaunchSubscription = subscription.closed ? null : subscription;
    else subscription.unsubscribe();
  }

  onEditorPosterChange(change: VideoEditorScopedChange<Blob | null>): void {
    if (!this.isCurrentUploadDraft(this.uploadDraftContext) || this.isUploadActive() ||
        this.preparedVideoSubject.value || change.identity !== this.editorDraftContext?.identity) return;
    this.videoEditor.updatePoster(change.value, 'profile-videos', change.identity);
  }

  onEditorStateChange(change: VideoEditorScopedChange<IVideoEditorState>): void {
    if (!this.isCurrentUploadDraft(this.uploadDraftContext) || this.isUploadActive() ||
        this.preparedVideoSubject.value || change.identity !== this.editorDraftContext?.identity) return;
    this.videoEditor.updateState(change.value, 'profile-videos', change.identity);
  }

  onUploadDialogCancel(event: Event): void {
    if (this.isUploadActive()) {
      event.preventDefault();
      return;
    }
    this.resetSelection(this.videoInputRef()?.nativeElement);
  }

  startUpload(): void {
    const context = this.uploadDraftContext;
    if (!context || !this.isCurrentUploadDraft(context)) return;
    if (this.uploadSubscription) {
      return;
    }

    if (this.uploadPublicationForm.invalid) {
      this.uploadPublicationForm.markAllAsTouched();
      this.errorNotification.showWarning(
        'Revise as informações do vídeo antes de continuar.'
      );
      return;
    }

    this.uploadFailureSubject.next(null);
    this.cancelRequestedByUser = false;
    const identity = this.editorDraftContext?.identity ?? null;
    let subscription: Subscription | null = null;

    const upload$ = combineLatest([
      this.editorState$,
      this.uploadPolicyResult$,
      this.ownerUid$,
      this.uploadPhase$,
      this.canPublishToFriends$,
    ]).pipe(
      take(1),
      switchMap(([editorState, policyResult, ownerUid, phase, canPublishToFriends]) => {
        if (!this.isCurrentUploadDraft(context) || ownerUid !== context.ownerUid) return EMPTY;
        const prepared = this.preparedVideoSubject.value;
        if (!prepared && (!identity || identity !== this.editorDraftContext?.identity ||
            !this.videoEditor.isCurrentDraftIdentity(identity))) return EMPTY;
        if (this.uploadPublicationForm.controls.visibility.value === 'FRIENDS' &&
            !canPublishToFriends) {
          this.errorNotification.showWarning('Publicações para amigos exigem assinatura ativa.');
          return EMPTY;
        }
        if (!editorState?.valid) {
          this.errorNotification.showWarning(
            editorState?.loading
              ? 'Aguarde a leitura do vídeo antes de enviar.'
              : editorState?.error || 'Revise a edição antes de enviar o vídeo.'
          );
          return EMPTY;
        }

        if (phase !== 'READY' || !this.selectedFileSubject.value) {
          this.errorNotification.showWarning(
            'Selecione um vídeo válido antes de enviar.'
          );
          return EMPTY;
        }

        if (policyResult.decision !== 'ALLOW') {
          this.errorNotification.showWarning(
            resolveMediaPolicyDeniedMessage(policyResult.reason, 'upload-video')
          );
          return EMPTY;
        }

        let editorResult: VideoEditorProcessedResult;
        try {
          editorResult = prepared ?? this.videoEditor.complete('profile-videos', identity);
        } catch (error) {
          if (!this.isCurrentUploadDraft(context)) return EMPTY;
          this.errorNotification.showWarning(
            error instanceof Error && error.message.trim()
              ? error.message.trim()
              : 'Revise a edição antes de enviar o vídeo.'
          );
          return EMPTY;
        }

        if (!this.isCurrentUploadDraft(context)) return EMPTY;
        this.preparedVideoSubject.next(editorResult);
        const publication = this.uploadPublicationSettings();
        this.uploadPhaseSubject.next('PREPARING');
        this.uploadProgressSubject.next(0);
        this.uploadStepSubject.next('Preparando vídeo.');

        if (!this.isCurrentUploadDraft(context)) return EMPTY;
        return this.videoUploadFlow.uploadPrivateVideo$({
          ownerUid,
          file: editorResult.file,
          posterBlob: editorResult.posterBlob,
          editRecipe: editorResult.recipe,
          visibility: this.uploadPublicationForm.controls.visibility.value!,
          publication,
        });
      }),
      takeUntil(this.mediaError.observeSessionOriginRevocation$(context.origin)),
      finalize(() => {
        if (!this.isCurrentUploadDraft(context)) return;
        if (this.uploadSubscription === subscription) {
          this.uploadSubscription = null;
        }

        if (
          this.cancelRequestedByUser &&
          this.uploadPhaseSubject.value !== 'DONE'
        ) {
          this.uploadPhaseSubject.next('READY');
          this.uploadProgressSubject.next(0);
          this.uploadStepSubject.next('');
        }
      }),
      takeUntilDestroyed(this.destroyRef)
    );

    subscription = upload$.subscribe({
      next: (event) => {
        if (this.isCurrentUploadDraft(context)) this.handleUploadEvent(event);
      },
      error: (error: unknown) => {
        if (!this.isCurrentUploadDraft(context)) return;
        const failure = this.describeUploadFailure(error);
        this.uploadFailureSubject.next(failure);
        this.uploadPhaseSubject.next('READY');
        this.uploadProgressSubject.next(0);
        this.uploadStepSubject.next('');
      },
    });

    if (this.isCurrentUploadDraft(context)) this.uploadSubscription = subscription.closed ? null : subscription;
    else subscription.unsubscribe();
  }

  retryUpload(): void {
    if (
      this.uploadSubscription ||
      this.uploadPhaseSubject.value !== 'READY' ||
      !this.selectedFileSubject.value
    ) {
      return;
    }

    this.startUpload();
  }

  cancelUpload(): void {
    if (!this.canCancelUpload()) {
      return;
    }

    const context = this.uploadDraftContext;
    if (!context || !this.isCurrentUploadDraft(context)) return;
    this.cancelRequestedByUser = true;
    this.uploadSubscription?.unsubscribe();
    if (this.isCurrentUploadDraft(context)) this.errorNotification.showWarning('Upload cancelado.');
  }

  resetSelection(fileInput?: HTMLInputElement): void {
    if (this.isUploadActive()) {
      return;
    }

    this.releaseEditorSelection();

    if (fileInput) {
      fileInput.value = '';
    }
  }

  startEditingPublication(item: IProfileVideoViewItem): void {
    if (this.isBusy(item.video.id)) {
      return;
    }

    this.editingVideoIdSubject.next(item.video.id);
    this.publicationSettingsForm.reset({
      title: item.publication?.title ?? this.defaultVideoTitle(item.video),
      description: item.publication?.description ?? '',
      reactionsEnabled: item.publication?.reactionsEnabled !== false,
      commentsEnabled: item.publication?.commentsEnabled !== false,
      ratingsEnabled: item.publication?.ratingsEnabled !== false,
    });

    const dialog = this.publicationSettingsDialogRef()?.nativeElement;
    if (!dialog) {
      this.editingVideoIdSubject.next(null);
      this.publicationSettingsForm.reset();
      this.mediaError.reportReason(
        'video_editor_open_failed',
        {
          operation: 'profileVideos.openPublicationSettings',
          metadata: { scope: 'ProfileVideosComponent' },
        }
      );
      return;
    }

    if (!dialog.open) {
      dialog.showModal();
    }
  }

  onPublicationSettingsDialogCancel(event: Event): void {
    const videoId = this.editingVideoIdSubject.value;
    if (!videoId) {
      return;
    }

    event.preventDefault();
    this.cancelEditingPublication(videoId);
  }

  cancelEditingPublication(videoId: string): void {
    if (
      this.editingVideoIdSubject.value === videoId &&
      !this.isBusy(videoId)
    ) {
      this.editingVideoIdSubject.next(null);
      this.publicationSettingsForm.reset();
      this.closePublicationSettingsDialog();
    }
  }

  savePublicationSettings(item: IProfileVideoViewItem): void {
    const videoId = item.video.id;

    if (
      this.editingVideoIdSubject.value !== videoId ||
      this.isBusy(videoId)
    ) {
      return;
    }

    if (this.publicationSettingsForm.invalid) {
      this.publicationSettingsForm.markAllAsTouched();
      this.errorNotification.showWarning(
        'Revise o título e a descrição antes de salvar.'
      );
      return;
    }

    const raw = this.publicationSettingsForm.getRawValue();
    const settings: IVideoPublicationSettingsInput = {
      title: raw.title.trim() || null,
      description: raw.description.trim() || null,
      reactionsEnabled: raw.reactionsEnabled,
      commentsEnabled: raw.commentsEnabled,
      ratingsEnabled: raw.ratingsEnabled,
    };

    this.setBusyAction(videoId, 'save');

    this.ownerUid$.pipe(
      take(1),
      switchMap((ownerUid) =>
        this.videoPublication.updateVideoPublicationSettings$(
          ownerUid,
          videoId,
          settings
        )
      ),
      finalize(() => this.clearBusyAction(videoId)),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: () => {
        this.editingVideoIdSubject.next(null);
        this.publicationSettingsForm.reset();
        this.closePublicationSettingsDialog();
        this.errorNotification.showSuccess('Informações salvas.');
      },
      error: (error: unknown) => {
        this.mediaError.report(error, {
          operation: 'profileVideos.savePublicationSettings',
          reasonHint: 'video_publication_settings_failed',
          metadata: {
            scope: 'ProfileVideosComponent',
            hasVideoId: !!videoId,
          },
        });
      },
    });
  }

  requestDelete(item: IProfileVideoViewItem): void {
    const videoId = item.video.id;

    if (this.isBusy(videoId)) {
      return;
    }

    const dialogData: ConfirmationDialogData = {
      title: 'Excluir vídeo?',
      message: `O vídeo "${this.displayVideoTitle(item)}" será removido definitivamente da plataforma.`,
      confirmLabel: 'Excluir',
      cancelLabel: 'Cancelar',
      icon: 'delete_forever',
      tone: 'danger',
    };

    const ref = this.dialog.open<
      ConfirmationDialogComponent,
      ConfirmationDialogData,
      boolean
    >(ConfirmationDialogComponent, {
      panelClass: 'confirmation-dialog-panel',
      width: 'min(92vw, 420px)',
      maxWidth: '92vw',
      autoFocus: true,
      restoreFocus: true,
      data: dialogData,
    });

    ref.afterClosed().pipe(
      take(1),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe((confirmed) => {
      if (confirmed) {
        this.confirmDelete(item);
      }
    });
  }

  confirmDelete(item: IProfileVideoViewItem): void {
    const videoId = item.video.id;

    if (this.isBusy(videoId)) {
      return;
    }

    this.setBusyAction(videoId, 'delete');

    this.ownerUid$.pipe(
      take(1),
      switchMap((ownerUid) =>
        this.videoPublication.deleteProfileVideo$(ownerUid, videoId)
      ),
      finalize(() => this.clearBusyAction(videoId)),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: (result) => {
        this.errorNotification.showSuccess(
          result.cleanupPending
            ? 'Vídeo removido da plataforma. A limpeza física restante continuará automaticamente.'
            : 'Vídeo excluído da plataforma.'
        );
      },
      error: (error: unknown) => {
        this.mediaError.report(error, {
          operation: 'profileVideos.delete',
          reasonHint: 'video_delete_failed',
          metadata: {
            scope: 'ProfileVideosComponent',
            hasVideoId: !!videoId,
          },
        });
      },
    });
  }

  isBusy(videoId: string): boolean {
    return this.busyActionsSubject.value.has(videoId);
  }

  canCancelUpload(): boolean {
    const phase = this.uploadPhaseSubject.value;

    return (
      !!this.uploadSubscription &&
      phase !== 'SAVING' &&
      phase !== 'DONE'
    );
  }

  isUploadActive(): boolean {
    return ['PREPARING', 'UPLOADING', 'SAVING'].includes(
      this.uploadPhaseSubject.value
    );
  }

  publicationLabel(item: IProfileVideoViewItem): string | null {
    const moderationStatus = item.publication?.moderationStatus;

    if (
      moderationStatus === 'REJECTED' ||
      item.video.status === 'failed'
    ) {
      return 'Indisponível';
    }

    if (moderationStatus === 'FLAGGED' || moderationStatus === 'HIDDEN') {
      return 'Em revisão';
    }

    if (
      item.video.status === 'uploaded' ||
      item.video.status === 'queued' ||
      item.video.status === 'processing'
    ) {
      return 'Preparando';
    }

    if (
      item.video.status === 'ready' &&
      item.publication?.isPublished !== true
    ) {
      return 'Finalizando';
    }

    return null;
  }

  canOpenPublishedVideo(item: IProfileVideoViewItem): boolean {
    return canPlayPublishedVideo(item);
  }

  onPreviewVisibilityChange(
    change: PrivateVideoPreviewVisibilityChange
  ): void {
    this.profileVideoLibrary.setPreviewNearby(change.videoId, change.nearby);
  }

  canPreviewOwnedVideo(item: IProfileVideoViewItem): boolean {
    return item.video.status === 'ready';
  }

  openOwnedVideo(item: IProfileVideoViewItem): void {
    if (!this.canPreviewOwnedVideo(item) || this.openingVideoId()) return;
    if (this.canOpenPublishedVideo(item)) {
      this.openPublishedVideo(item);
      return;
    }

    const ownerUid = item.video.ownerUid;
    const videoId = item.video.id;
    this.openingVideoId.set(videoId);
    // Playback signing is owner-only, on demand, and never persists in NgRx.
    this.viewerUid$.pipe(
      take(1),
      switchMap((uid) => {
        if (!uid || uid !== ownerUid) {
          this.errorNotification.showWarning(
            'Somente o proprietário pode visualizar esta prévia privada.'
          );
          return EMPTY;
        }
        return this.videoLibrary.hydrateOwnedVideoAccess$(
          ownerUid, [item.video]
        ).pipe(take(1));
      }),
      switchMap((videos) => {
        const video = videos[0];
        if (!video || video.id !== videoId ||
            video.ownerUid !== ownerUid || !/^https:\/\//i.test(video.url)) {
          this.errorNotification.showWarning(
            'Não foi possível liberar a prévia deste vídeo. Tente novamente.'
          );
          return EMPTY;
        }
        const ref = this.dialog.open(OwnerPrivateVideoViewerComponent, {
          data: {
            url: video.url,
            posterUrl: /^https:\/\//i.test(video.thumbnailUrl ?? '')
              ? video.thumbnailUrl : null,
            title: this.displayVideoTitle(item),
          },
          autoFocus: 'first-tabbable',
          restoreFocus: true,
          ariaLabel: 'Prévia privada de vídeo',
          width: 'min(96vw, 960px)',
          maxWidth: '100vw',
          maxHeight: '100dvh',
        });
        return ref.afterClosed().pipe(take(1));
      }),
      catchError((error: unknown) => {
        this.mediaError.report(error, {
          operation: 'openOwnedPrivateVideoViewer',
          reasonHint: 'video_playback_access_failed',
          metadata: {
            scope: 'ProfileVideosComponent',
            hasOwnerUid: !!ownerUid,
            hasVideoId: !!videoId,
          },
        });
        return EMPTY;
      }),
      finalize(() => this.openingVideoId.set(null)),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  openPublishedVideo(item: IProfileVideoViewItem): void {
    if (!this.canOpenPublishedVideo(item) || this.openingVideoId()) {
      return;
    }
    const ownerUid = item.video.ownerUid;
    const selectedId = item.video.id;
    this.openingVideoId.set(selectedId);

    // Browse approved public pages until the selected item is found. Older
    // videos must retain their gallery neighbors rather than opening alone.
    resolveOwnerVideoGallerySelection$(
      ownerUid,
      selectedId,
      (cursor) => this.videoPagination.loadPage$(ownerUid, {
        pageSize: 24, cursor,
      }),
      () => this.publicMediaQuery.getPublicVideoById$(ownerUid, selectedId)
    ).pipe(
      switchMap((selection) => {
        if (!selection) {
          this.errorNotification.showWarning(
            'Este vídeo não está mais disponível para visualização.'
          );
          return EMPTY;
        }
        return this.videoViewerLauncher.open$(
          buildOwnerVideoViewerRequest(selection)
        );
      }),
      catchError((error: unknown) => {
        this.mediaError.report(error, {
          operation: 'openOwnedPublicVideoViewer',
          reasonHint: 'video_playback_access_failed',
          metadata: {
            scope: 'ProfileVideosComponent',
            hasOwnerUid: !!ownerUid,
            hasVideoId: !!selectedId,
          },
        });
        return EMPTY;
      }),
      finalize(() => this.openingVideoId.set(null)),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe();
  }

  /** Feedback de falha persistida. Sem toast repetido a cada emissão do NgRx. */
  processingFailureFeedback(video: IVideoItem): VideoProcessingFailureFeedback | null {
    return video.status === 'failed'
      ? resolveVideoProcessingFailureFeedback(video.processingErrorCode)
      : null;
  }

  mediaStateLabel(video: IVideoItem): string {
    if (
      video.status === 'uploaded' ||
      video.status === 'queued' ||
      video.status === 'processing'
    ) {
      return 'Vídeo em preparação.';
    }

    if (video.status === 'failed') {
      return 'Vídeo indisponível.';
    }

    return 'Finalizando vídeo.';
  }

  displayVideoTitle(item: IProfileVideoViewItem): string {
    return item.publication?.title?.trim() ||
      this.defaultVideoTitle(item.video);
  }

  trackByVideoId(_index: number, item: IProfileVideoViewItem): string {
    return item.video.id;
  }

  formatFileSize(sizeBytes: number | null | undefined): string {
    const size = Number(sizeBytes ?? 0);

    if (!Number.isFinite(size) || size <= 0) {
      return 'Tamanho não informado';
    }

    if (size < 1024 * 1024) {
      return `${Math.round(size / 1024)} KB`;
    }

    return `${(size / 1024 / 1024).toFixed(1)} MB`;
  }

  formatDuration(durationMs: number | null | undefined): string {
    const totalSeconds = Math.max(
      0,
      Math.floor(Number(durationMs ?? 0) / 1000)
    );

    if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) {
      return 'Duração não informada';
    }

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (hours > 0) {
      return [hours, minutes, seconds]
        .map((value, index) => index === 0
          ? String(value)
          : String(value).padStart(2, '0'))
        .join(':');
    }

    return `${minutes}:${String(seconds).padStart(2, '0')}`;
  }

  private uploadPublicationSettings(): IVideoPublicationSettingsInput {
    const raw = this.uploadPublicationForm.getRawValue();

    return {
      title: raw.title.trim() || null,
      description: raw.description.trim() || null,
      reactionsEnabled: raw.reactionsEnabled,
      commentsEnabled: raw.commentsEnabled,
      ratingsEnabled: raw.ratingsEnabled,
    };
  }

  private defaultVideoTitle(_video: IVideoItem): string {
    return 'Vídeo';
  }

  private handleUploadEvent(event: IVideoUploadFlowEvent): void {
    if (event.type === 'progress') {
      this.uploadFailureSubject.next(null);
      this.uploadProgressSubject.next(event.progress);
      this.applyUploadProgressPhase(event.phase);
      return;
    }

    this.uploadFailureSubject.next(null);
    this.uploadPhaseSubject.next('DONE');
    this.uploadProgressSubject.next(100);
    this.uploadStepSubject.next('');
    this.errorNotification.showSuccess('Vídeo recebido. Publicação sujeita à revisão.');

    this.closeUploadDialog();
  }

  private applyUploadProgressPhase(phase: VideoUploadProgressPhase): void {
    if (phase === 'preparing') {
      this.uploadPhaseSubject.next('PREPARING');
      this.uploadStepSubject.next('Preparando vídeo.');
      return;
    }

    if (phase === 'uploading-video') {
      this.uploadPhaseSubject.next('UPLOADING');
      this.uploadStepSubject.next('Enviando vídeo.');
      return;
    }

    if (phase === 'uploading-poster') {
      this.uploadPhaseSubject.next('UPLOADING');
      this.uploadStepSubject.next('Enviando capa.');
      return;
    }

    this.uploadPhaseSubject.next('SAVING');
    this.uploadStepSubject.next('Registrando vídeo.');
  }

  private describeUploadFailure(error: unknown): VideoUploadFailureFeedback {
    const code = this.uploadErrorCode(error);

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return {
        title: 'Sem conexão',
        message: 'A internet caiu durante o envio.',
        recovery: 'Reconecte-se e tente novamente. O arquivo e as informações foram mantidos.',
        retryable: true,
      };
    }

    if ([
      'storage/retry-limit-exceeded',
      'storage/unknown',
      'functions/unavailable',
      'functions/deadline-exceeded',
      'unavailable',
      'deadline-exceeded',
      'network-request-failed',
    ].includes(code)) {
      return {
        title: 'Conexão instável',
        message: 'O envio foi interrompido antes da conclusão.',
        recovery: 'Use uma rede mais estável e tente novamente. A preparação local foi mantida.',
        retryable: true,
      };
    }

    if ([
      'storage/quota-exceeded',
      'functions/resource-exhausted',
      'resource-exhausted',
    ].includes(code)) {
      return {
        title: 'Limite temporário atingido',
        message: 'O serviço não conseguiu receber o vídeo agora.',
        recovery: 'Aguarde alguns minutos e tente novamente. Nenhuma cópia incompleta será mantida.',
        retryable: true,
      };
    }

    if ([
      'storage/unauthenticated',
      'storage/unauthorized',
      'functions/unauthenticated',
      'functions/permission-denied',
      'unauthenticated',
      'permission-denied',
    ].includes(code)) {
      return {
        title: 'Acesso expirado',
        message: 'Sua sessão ou permissão mudou durante o envio.',
        recovery: 'Entre novamente na conta e repita o envio.',
        retryable: false,
      };
    }

    const message = error instanceof Error && error.message.trim()
      ? error.message.trim()
      : 'Não foi possível concluir o envio do vídeo.';

    return {
      title: 'Falha no envio',
      message,
      recovery: 'Revise o arquivo e tente novamente. A preparação local foi mantida.',
      retryable: true,
    };
  }

  private uploadErrorCode(error: unknown): string {
    if (typeof error !== 'object' || error === null || !('code' in error)) {
      return '';
    }

    return String((error as { code?: unknown }).code ?? '')
      .trim()
      .toLowerCase();
  }

  private setBusyAction(videoId: string, action: VideoBusyAction): void {
    const next = new Map(this.busyActionsSubject.value);
    next.set(videoId, action);
    this.busyActionsSubject.next(next);
  }

  private clearBusyAction(videoId: string): void {
    const next = new Map(this.busyActionsSubject.value);
    next.delete(videoId);
    this.busyActionsSubject.next(next);
  }

  private closePublicationSettingsDialog(): void {
    const dialog = this.publicationSettingsDialogRef()?.nativeElement;
    if (dialog?.open) {
      dialog.close();
    }
  }

  private revokePreviewUrl(): void {
    const currentUrl = this.previewUrlSubject.value;

    if (currentUrl) {
      URL.revokeObjectURL(currentUrl);
      this.previewUrlSubject.next(null);
    }
  }

  private isCurrentUploadDraft(context: VideoUploadDraftContext | null): boolean {
    return !!context && this.uploadDraftContext === context &&
      this.mediaError.isCurrentSessionOrigin(context.origin);
  }

  private releaseEditorSelection(closeDialog = false): void {
    // Invalidar antes de cancelar: finalize e callbacks antigos não podem reabrir o rascunho.
    this.uploadDraftContext = null;
    const identity = this.editorDraftContext?.identity ?? null;
    this.editorDraftContext = null;
    this.draftRevocation?.unsubscribe();
    this.draftRevocation = null;
    this.editorLaunchSubscription?.unsubscribe();
    this.editorLaunchSubscription = null;
    this.uploadSubscription?.unsubscribe();
    this.uploadSubscription = null;
    this.cancelRequestedByUser = false;
    if (identity) this.videoEditor.cancel('profile-videos', identity);
    this.preparedVideoSubject.next(null);
    this.uploadFailureSubject.next(null);
    this.revokePreviewUrl();
    this.selectedFileSubject.next(null);
    this.previewUrlSubject.next(null);
    this.uploadPublicationForm.reset({
      visibility: null,
      title: '',
      description: '',
      reactionsEnabled: true,
      commentsEnabled: true,
      ratingsEnabled: true,
    });
    this.uploadPhaseSubject.next('IDLE');
    this.uploadProgressSubject.next(0);
    this.uploadStepSubject.next('');

    const input = this.videoInputRef()?.nativeElement;
    if (input) {
      input.value = '';
    }
    const dialog = this.uploadDialogRef()?.nativeElement;
    if (closeDialog && dialog?.open) dialog.close();
  }


}
