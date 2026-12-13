import { Subject, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import type { IPublicPhotoItem } from 'src/app/core/interfaces/media/i-public-photo-item';
import type { IPublicVideoItem } from 'src/app/core/interfaces/media/i-public-video-item';
import type { PublicPhotoAccessService } from 'src/app/core/services/media/public-photo-access.service';
import type { MediaApplicationErrorService } from 'src/app/core/services/media/media-application-error.service';
import type { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import type { PublicPhotoViewerLauncherService } from 'src/app/media/photos/photo-viewer/public-photo-viewer-launcher.service';
import type { PublicVideoViewerLauncherService } from 'src/app/media/videos/public-video-viewer/public-video-viewer-launcher.service';
import { PublicProfileTimelineViewerService } from './public-profile-timeline-viewer.service';

const PHOTO: IPublicPhotoItem = {
  id: 'photo', ownerUid: 'owner', mediaType: 'PHOTO',
  url: 'https://example.test/old.jpg', createdAt: 1, publishedAt: 1,
  orderIndex: 0, visibility: 'PUBLIC', moderationStatus: 'APPROVED',
};

function setup() {
  const invalidate = vi.fn();
  const hydrate = vi.fn<PublicPhotoAccessService['hydratePublicPhotoUrls$']>().mockReturnValue(of([]));
  const openPhoto = vi.fn<PublicPhotoViewerLauncherService['open$']>().mockReturnValue(of(void 0));
  const openVideo = vi.fn<PublicVideoViewerLauncherService['open$']>().mockReturnValue(of(void 0));
  const report = vi.fn();
  const warn = vi.fn();
  const service = new PublicProfileTimelineViewerService(
    { invalidatePublicPhotoAccess: invalidate, hydratePublicPhotoUrls$: hydrate } as unknown as PublicPhotoAccessService,
    { open$: openPhoto } as unknown as PublicPhotoViewerLauncherService,
    { open$: openVideo } as unknown as PublicVideoViewerLauncherService,
    { report } as unknown as MediaApplicationErrorService,
    { showWarning: warn } as unknown as ErrorNotificationService,
  );
  return { service, invalidate, hydrate, openPhoto, openVideo, report, warn };
}

describe('PublicProfileTimelineViewerService', () => {
  it('revalida uma foto FRIENDS e abre apenas o item autorizado', () => {
    const s = setup();
    const photo: IPublicPhotoItem = { ...PHOTO, visibility: 'FRIENDS' };
    const fresh: IPublicPhotoItem = { ...photo, url: 'https://example.test/fresh.jpg' };
    s.hydrate.mockReturnValue(of([fresh]));
    const read$ = s.service.open$(photo);
    expect(s.invalidate).not.toHaveBeenCalled();
    read$.subscribe();
    expect(s.invalidate).toHaveBeenCalledWith(photo);
    expect(s.hydrate).toHaveBeenCalledWith([photo]);
    expect(s.openPhoto).toHaveBeenCalledWith({
      items: [fresh], selected: fresh, source: 'profile', closeOnUnsubscribe: true,
    });
  });

  it('rejeita foto sem aprovação e vídeo FRIENDS sem consultar ativos', () => {
    const s = setup();
    s.service.open$({ ...PHOTO, moderationStatus: undefined }).subscribe();
    const video = {
      id: 'video', ownerUid: 'owner', mediaType: 'VIDEO',
      visibility: 'FRIENDS', moderationStatus: 'APPROVED',
    } as IPublicVideoItem;
    s.service.open$(video).subscribe();
    expect(s.hydrate).not.toHaveBeenCalled();
    expect(s.openPhoto).not.toHaveBeenCalled();
    expect(s.openVideo).not.toHaveBeenCalled();
  });

  it('não substitui a foto por outra identidade ou audiência nem usa URL vazia', () => {
    const s = setup();
    s.hydrate.mockReturnValue(of([
      { ...PHOTO, id: 'other' },
      { ...PHOTO, ownerUid: 'other' },
      { ...PHOTO, visibility: 'FRIENDS' },
      { ...PHOTO, moderationStatus: undefined },
      { ...PHOTO, url: '' },
    ]));
    s.service.open$(PHOTO).subscribe();
    expect(s.openPhoto).not.toHaveBeenCalled();
    expect(s.warn).toHaveBeenCalledTimes(1);
  });

  it('delega o vídeo PUBLIC ao launcher canônico sem hidratar foto', () => {
    const s = setup();
    const video = {
      id: 'video', ownerUid: 'owner', mediaType: 'VIDEO',
      visibility: 'PUBLIC', moderationStatus: 'APPROVED',
    } as IPublicVideoItem;
    s.service.open$(video).subscribe();
    expect(s.openVideo).toHaveBeenCalledWith({
      items: [video], startIndex: 0, source: 'profile', closeOnUnsubscribe: true,
    });
    expect(s.hydrate).not.toHaveBeenCalled();
  });

  it('não abre a foto quando o host cancela antes da hidratação', () => {
    const s = setup();
    const pending = new Subject<IPublicPhotoItem[]>();
    s.hydrate.mockReturnValue(pending);
    const sub = s.service.open$(PHOTO).subscribe();
    sub.unsubscribe();
    pending.next([PHOTO]);
    expect(s.openPhoto).not.toHaveBeenCalled();
  });

  it('encaminha erros de leitura ao tratamento centralizado', () => {
    const s = setup();
    const error = new Error('access failed');
    s.hydrate.mockReturnValue(throwError(() => error));
    s.service.open$(PHOTO).subscribe();
    expect(s.report).toHaveBeenCalledWith(error, expect.objectContaining({
      operation: 'openVisitedProfileTimelineMedia', reasonHint: 'media_navigation_failed',
    }));
    expect(s.openPhoto).not.toHaveBeenCalled();
  });
});
