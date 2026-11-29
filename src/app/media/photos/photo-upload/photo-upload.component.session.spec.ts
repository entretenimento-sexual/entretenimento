import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { BehaviorSubject, Subject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PhotoUploadComponent } from './photo-upload.component';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { CurrentUserStoreService } from 'src/app/core/services/autentication/auth/current-user-store.service';
import { PlatformSubscriptionAccessService } from 'src/app/core/services/subscriptions/platform-subscription-access.service';
import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import { MediaApplicationErrorService } from 'src/app/core/services/media/media-application-error.service';
import { MediaPublicationService } from 'src/app/core/services/media/media-publication.service';
import { MediaPolicyService } from 'src/app/core/services/media/media-policy.service';
import { PhotoEditorLauncherService } from 'src/app/core/services/image-handling/photo-editor-launcher.service';
import { PhotoFirestoreService } from 'src/app/core/services/image-handling/photo-firestore.service';
import { PhotoUploadFlowService, type IPhotoUploadFlowEvent } from 'src/app/core/services/image-handling/photo-upload-flow.service';

function harness() {
  const uid$ = new BehaviorSubject<string | null>('owner-a');
  let origin: object | null = Object.freeze({});
  const revoked$ = new Subject<void>();
  const upload$ = new Subject<IPhotoUploadFlowEvent>();
  const publication$ = new Subject<void>();
  const publishPhoto$ = vi.fn(() => publication$.asObservable());
  const deletePhoto = vi.fn(() => Promise.resolve());
  const navigate = vi.fn(() => Promise.resolve(true));
  const notices = { showWarning: vi.fn(), showSuccess: vi.fn() };
  const report = vi.fn();
  TestBed.configureTestingModule({ providers: [
    { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: 'owner-a' })) } },
    { provide: Router, useValue: { navigate } },
    { provide: CurrentUserStoreService, useValue: {
      user$: of({ uid: 'owner-a', emailVerified: true, profileCompleted: true }),
      getLoggedUserUIDSnapshot: () => uid$.value,
    } },
    { provide: AuthSessionService, useValue: { uid$: uid$.asObservable() } },
    { provide: PlatformSubscriptionAccessService, useValue: { isSubscriber$: of(true) } },
    { provide: MediaPolicyService, useValue: { canUploadProfilePhotosForViewer$: () => of({ decision: 'ALLOW' }) } },
    { provide: ErrorNotificationService, useValue: notices },
    { provide: MediaApplicationErrorService, useValue: {
      report, reportReason: vi.fn(), captureSessionOrigin: () => origin,
      isCurrentSessionOrigin: (candidate: object | null) => !!candidate && candidate === origin,
      observeSessionOriginRevocation$: () => revoked$,
    } },
    { provide: PhotoUploadFlowService, useValue: { uploadProcessedPhotoWithProgress$: () => upload$ } },
    { provide: PhotoFirestoreService, useValue: { deletePhoto } },
    { provide: MediaPublicationService, useValue: { publishPhoto$ } },
    { provide: PhotoEditorLauncherService, useValue: {} },
  ] });
  const component = TestBed.runInInjectionContext(() => new PhotoUploadComponent());
  const file = new File(['photo'], 'photo.jpg', { type: 'image/jpeg' });
  const choose = () => component.onFileSelected({ target: { files: [file], value: 'file' } } as unknown as Event);
  const revoke = () => { origin = null; revoked$.next(); };
  return { component, choose, revoke, uid$, upload$, publication$, publishPhoto$, deletePhoto, navigate, notices, report };
}

describe('PhotoUploadComponent / origem operacional', () => {
  it('libera seleção, audiência e progresso ao revogar a sessão com o mesmo UID', () => {
    const h = harness();
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:photo-test');
    const release = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    try {
      const values: unknown[] = [];
      h.component.file$.subscribe(value => values.push(value));
      h.component.phase$.subscribe(value => values.push(value));
      h.component.audience$.subscribe(value => values.push(value));
      h.choose();
      expect(create).toHaveBeenCalledOnce();
      h.component.selectAudience('PUBLIC');
      h.component.startUpload();
      h.upload$.next({ type: 'progress', progress: 50 });
      h.revoke();
      expect(h.uid$.value).toBe('owner-a');
      expect(release).toHaveBeenCalledWith('blob:photo-test');
      expect(values.slice(-3)).toEqual([null, 'IDLE', null]);
      h.upload$.next({ type: 'progress', progress: 90 });
      expect(h.navigate).not.toHaveBeenCalled();
      expect(h.report).not.toHaveBeenCalled();
    } finally { create.mockRestore(); release.mockRestore(); }
  });

  it('descarta falha tardia da publicação sem rollback, aviso ou navegação', () => {
    const h = harness();
    h.choose();
    h.component.selectAudience('PUBLIC');
    h.component.startUpload();
    h.upload$.next({ type: 'success', result: {
      photoId: 'photo-1', url: 'https://example.test/photo.jpg',
      path: 'users/owner-a/uploads/images/photo.jpg', fileName: 'photo.jpg', createdAt: new Date(0),
    } });
    expect(h.publishPhoto$).toHaveBeenCalledOnce();
    h.revoke();
    h.publication$.error(new Error('old publication'));
    expect(h.deletePhoto).not.toHaveBeenCalled();
    expect(h.navigate).not.toHaveBeenCalled();
    expect(h.notices.showSuccess).not.toHaveBeenCalled();
    expect(h.report).not.toHaveBeenCalled();
  });
});
