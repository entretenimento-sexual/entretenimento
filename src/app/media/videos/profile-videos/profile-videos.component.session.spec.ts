import { TestBed } from '@angular/core/testing';
import { FormBuilder } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { BehaviorSubject, Subject, of } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CurrentUserStoreService } from 'src/app/core/services/autentication/auth/current-user-store.service';
import { PlatformSubscriptionAccessService } from 'src/app/core/services/subscriptions/platform-subscription-access.service';
import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import { MediaApplicationErrorService } from 'src/app/core/services/media/media-application-error.service';
import { MediaPolicyService } from 'src/app/core/services/media/media-policy.service';
import { MediaPublicQueryService } from 'src/app/core/services/media/media-public-query.service';
import { PublicProfileVideoPaginationService } from 'src/app/core/services/media/public-profile-video-pagination.service';
import { VideoLibraryService } from 'src/app/core/services/media/video-library.service';
import { VideoPublicationService } from 'src/app/core/services/media/video-publication.service';
import { VideoEditorLauncherService } from 'src/app/core/services/media/video-editor-launcher.service';
import { EMPTY_VIDEO_EDITOR_STATE } from 'src/app/core/services/media/video-editor-result.model';
import { VideoUploadFlowService, type IVideoUploadFlowEvent } from 'src/app/core/services/media/video-upload-flow.service';
import { PublicVideoViewerLauncherService } from '../public-video-viewer/public-video-viewer-launcher.service';
import { ProfileVideoLibraryFacade } from '../state/profile-video-library.facade';
import { ProfileVideosComponent } from './profile-videos.component';

function harness() {
  const user = { uid: 'owner-a', emailVerified: true, profileCompleted: true };
  const uid = new BehaviorSubject(user);
  const route = new BehaviorSubject(convertToParamMap({ id: user.uid }));
  let origin: object | null = {};
  let identity: object | null = null;
  const revoked$ = new Subject<void>();
  const draft$ = new BehaviorSubject<{ ownerUid: string; file: File } | null>(null);
  const editorState$ = new BehaviorSubject({ ...EMPTY_VIDEO_EDITOR_STATE, valid: true });
  const poster = new Blob(['cover'], { type: 'image/webp' });
  const file = new File(['video'], 'video.mp4', { type: 'video/mp4' });
  const upload$ = new Subject<IVideoUploadFlowEvent>();
  const retry$ = new Subject<IVideoUploadFlowEvent>();
  const complete = vi.fn(() => {
    identity = null;
    draft$.next(null);
    return { kind: 'video', file, posterBlob: poster, recipe: EMPTY_VIDEO_EDITOR_STATE.recipe, context: 'profile-video' };
  });
  const editor = {
    posterBlobForSource$: () => of(null),
    stateForSource$: () => editorState$,
    draftForSource$: () => draft$,
    lastTeardownReason: 'completed',
    launchFile$: (selected: File) => {
      identity = {};
      const draft = { ownerUid: user.uid, file: selected };
      draft$.next(draft);
      return of(draft);
    },
    captureDraftIdentity: () => identity,
    isCurrentDraftIdentity: (candidate: object) => !!identity && candidate === identity,
    cancel: vi.fn(() => { identity = null; draft$.next(null); }),
    complete,
  };
  const uploadPrivateVideo$ = vi.fn().mockReturnValueOnce(upload$).mockReturnValueOnce(retry$);
  const notices = { showWarning: vi.fn(), showSuccess: vi.fn() };
  TestBed.configureTestingModule({ providers: [
    FormBuilder,
    { provide: ActivatedRoute, useValue: { paramMap: route } },
    { provide: MatDialog, useValue: {} },
    { provide: CurrentUserStoreService, useValue: { user$: uid, getLoggedUserUIDSnapshot: () => uid.value.uid } },
    { provide: PlatformSubscriptionAccessService, useValue: { isSubscriber$: of(true) } },
    { provide: ErrorNotificationService, useValue: notices },
    { provide: MediaApplicationErrorService, useValue: {
      captureSessionOrigin: () => origin,
      isCurrentSessionOrigin: (candidate: object) => !!origin && candidate === origin,
      observeSessionOriginRevocation$: () => revoked$,
    } },
    { provide: MediaPolicyService, useValue: { canUploadProfileVideosForViewer$: () => of({ decision: 'ALLOW' }) } },
    { provide: MediaPublicQueryService, useValue: {} },
    { provide: PublicProfileVideoPaginationService, useValue: {} },
    { provide: PublicVideoViewerLauncherService, useValue: {} },
    { provide: VideoLibraryService, useValue: {} },
    { provide: VideoPublicationService, useValue: {} },
    { provide: ProfileVideoLibraryFacade, useValue: {
      viewItems$: of([]), status$: of('ready'), errorMessage$: of(null),
      watchOwner: vi.fn(), stop: vi.fn(),
    } },
    { provide: VideoEditorLauncherService, useValue: editor },
    { provide: VideoUploadFlowService, useValue: { uploadPrivateVideo$ } },
  ] });
  const component = TestBed.runInInjectionContext(() => new ProfileVideosComponent());
  const choose = () => {
    component.onVideoSelected({ target: { files: [file], value: 'file' } } as unknown as Event);
    component.uploadPublicationForm.controls.visibility.setValue('PUBLIC');
  };
  const revoke = () => { origin = null; revoked$.next(); };
  const renew = () => { origin = {}; };
  return { component, choose, revoke, renew, uid, route, upload$, retry$, complete, uploadPrivateVideo$, notices, file, poster };
}

describe('ProfileVideosComponent / origem operacional', () => {
  afterEach(() => { TestBed.resetTestingModule(); vi.restoreAllMocks(); });

  it('descarta seleção, progresso e resultado processado durante revogação com o mesmo UID', () => {
    const h = harness();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-test');
    const release = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    let selected: File | null = null;
    let phase = '';
    let prepared: unknown;
    let progress = -1;
    h.component.selectedFile$.subscribe(value => selected = value);
    h.component.uploadPhase$.subscribe(value => phase = value);
    h.component.preparedVideo$.subscribe(value => prepared = value);
    h.component.uploadProgress$.subscribe(value => progress = value);
    h.choose();
    h.component.startUpload();
    h.upload$.next({ type: 'progress', phase: 'uploading-video', progress: 40 });
    expect(phase).toBe('UPLOADING');
    expect(prepared).not.toBeNull();
    h.revoke();
    expect(h.uid.value.uid).toBe('owner-a');
    expect(release).toHaveBeenCalledWith('blob:video-test');
    expect(selected).toBeNull();
    expect(prepared).toBeNull();
    expect(phase).toBe('IDLE');
    expect(progress).toBe(0);
    expect(h.component.uploadPublicationForm.controls.visibility.value).toBeNull();
    h.upload$.error(new Error('old upload'));
    expect(h.notices.showSuccess).not.toHaveBeenCalled();
    expect(h.notices.showWarning).not.toHaveBeenCalled();
  });

  it('reutiliza a preparação apenas na mesma origem, mesmo após consumir a identidade do editor', () => {
    const h = harness();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-test');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    h.choose();
    h.component.startUpload();
    h.upload$.error(new Error('network'));
    h.component.retryUpload();
    expect(h.complete).toHaveBeenCalledOnce();
    expect(h.uploadPrivateVideo$).toHaveBeenCalledTimes(2);
    expect(h.uploadPrivateVideo$.mock.calls[1]?.[0]).toMatchObject({ file: h.file, posterBlob: h.poster });
    h.revoke();
    h.component.retryUpload();
    expect(h.uploadPrivateVideo$).toHaveBeenCalledTimes(2);
  });

  it('isola nova seleção e descarta o rascunho ao trocar o perfil', () => {
    const h = harness();
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:video-test');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    let phase = '';
    h.component.uploadPhase$.subscribe(value => phase = value);
    h.choose();
    h.component.startUpload();
    h.revoke();
    h.renew();
    h.choose();
    h.upload$.next({ type: 'progress', phase: 'uploading-video', progress: 90 });
    expect(phase).toBe('READY');
    h.route.next(convertToParamMap({ id: 'other-owner' }));
    expect(phase).toBe('IDLE');
    expect(h.component.uploadPublicationForm.controls.visibility.value).toBeNull();
  });
});
