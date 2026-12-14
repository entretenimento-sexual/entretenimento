import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { IPublicVideoItem } from 'src/app/core/interfaces/media/i-public-video-item';
import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { CurrentUserStoreService } from 'src/app/core/services/autentication/auth/current-user-store.service';
import { PublicVideoShareService } from 'src/app/core/services/media/public-video-share.service';
import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import { MediaReactionsService } from 'src/app/core/services/media/media-reactions.service';
import { MediaVideoCommentsService } from 'src/app/core/services/media/media-video-comments.service';
import { MediaVideoRatingsService } from 'src/app/core/services/media/media-video-ratings.service';
import { PublicVideoAccessService } from 'src/app/core/services/media/public-video-access.service';
import { PublicVideoPlaybackExposureService } from 'src/app/core/services/media/public-video-playback-exposure.service';
import {
  PublicVideoContinuationResult,
  PublicVideoContinuationService,
} from 'src/app/core/services/media/public-video-continuation.service';
import { PublicProfileVideoPaginationService } from 'src/app/core/services/media/public-profile-video-pagination.service';
import { VideoViewTrackingService } from 'src/app/core/services/media/video-view-tracking.service';
import {
  IPublicVideoViewerData,
  PublicVideoViewerComponent,
} from './public-video-viewer.component';
import { PublicVideoQualifiedViewDetail } from './public-video-view-qualification.directive';

const NOW = 1_800_000_000_000;

function createVideo(overrides: Partial<IPublicVideoItem> = {}): IPublicVideoItem {
  return {
    id: 'video-1',
    ownerUid: 'owner-1',
    mediaType: 'VIDEO',
    assetAccess: 'SIGNED_URL',
    posterAccess: 'SIGNED_URL',
    title: 'Vídeo vertical público',
    description: 'Descrição pública do vídeo.',
    alt: 'Vídeo vertical público',
    mimeType: 'video/mp4',
    sizeBytes: 4_096,
    durationMs: 25_000,
    createdAt: NOW - 10_000,
    publishedAt: NOW - 8_000,
    updatedAt: NOW - 5_000,
    lastViewedAt: NOW - 1_000,
    visibility: 'PUBLIC',
    orderIndex: 0,
    moderationStatus: 'APPROVED',
    moderationReason: null,
    reactionsEnabled: true,
    commentsEnabled: true,
    ratingsEnabled: true,
    viewsCount: 120,
    uniqueViewersCount: 80,
    reactionsCount: 12,
    commentsCount: 4,
    ratingsCount: 3,
    ratingAverage: 4.5,
    reportsCount: 0,
    openReportsCount: 0,
    confirmedReportsCount: 0,
    viewScore: 70,
    engagementScore: 68,
    score: 72,
    scoreBreakdown: {
      rankingScore: 72,
      qualityScore: 70,
      engagementScore: 68,
      safetyScore: 100,
    },
    owner: {
      nickname: 'Perfil teste',
      photoURL: null,
      gender: null,
      orientation: null,
      municipio: 'Niterói',
      estado: 'RJ',
    },
    url: 'https://example.test/video.mp4?token=temporary',
    posterUrl: 'https://example.test/poster.jpg?token=temporary',
    accessExpiresAt: NOW + 300_000,
    ...overrides,
  };
}

function dispatchPointer(
  target: Element,
  type: 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel',
  coordinates: { x: number; y: number },
  overrides: Partial<{
    pointerId: number;
    pointerType: string;
    isPrimary: boolean;
    button: number;
  }> = {}
): Event {
  const event = new Event(type, {
    bubbles: true,
    cancelable: true,
  });

  Object.defineProperties(event, {
    pointerId: { value: overrides.pointerId ?? 1 },
    pointerType: { value: overrides.pointerType ?? 'touch' },
    isPrimary: { value: overrides.isPrimary ?? true },
    button: { value: overrides.button ?? 0 },
    clientX: { value: coordinates.x },
    clientY: { value: coordinates.y },
  });

  target.dispatchEvent(event);
  return event;
}

function dispatchKey(target: EventTarget, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
  });
  target.dispatchEvent(event);
  return event;
}

describe('PublicVideoViewerComponent', () => {
  let fixture: ComponentFixture<PublicVideoViewerComponent>;
  let continuationSubject: Subject<PublicVideoContinuationResult>;

  const dialogRef = { close: vi.fn() };
  const videoViewTracking = {
    prepareVideoViewSession$: vi.fn(() => of(void 0)),
    recordVideoView$: vi.fn(() => of(true)),
    recordVideoRetention$: vi.fn(() => of(true)),
  };
  const publicVideoAccess = {
    hydratePublicVideoUrls$: vi.fn((items: readonly IPublicVideoItem[]) =>
      of(items.map((item) => ({
        ...item,
        url: `https://example.test/${item.id}.mp4?token=hydrated`,
        accessExpiresAt: NOW + 600_000,
      })))
    ),
    refreshPublicVideoUrl$: vi.fn((video: IPublicVideoItem) => of(video)),
    invalidatePublicVideoAccess: vi.fn(),
  };
  const publicVideoContinuation = {
    loadContinuation$: vi.fn(() => continuationSubject.asObservable()),
  };
  const reactions = {
    getVideoLikesCount$: vi.fn(() => of(12)),
    isVideoLikedByViewer$: vi.fn(() => of(false)),
    toggleLikeVideo$: vi.fn(() => of({ liked: true })),
  };
  const comments = {
    watchVisibleComments$: vi.fn(() => of([])),
    createComment$: vi.fn(() => of('comment-1')),
    replyToComment$: vi.fn(() => of('reply-1')),
    hideComment$: vi.fn(() => of(true)),
    deleteComment$: vi.fn(() => of(true)),
  };
  const ratings = {
    watchSummary$: vi.fn(() => of({
      ratingsCount: 3,
      ratingAverage: 4.5,
    })),
    watchViewerRating$: vi.fn(() => of(null)),
    rateVideo$: vi.fn(() => of({ rating: 5 })),
  };
  const errorNotification = {
    showWarning: vi.fn(),
    showError: vi.fn(),
  };
  const data: IPublicVideoViewerData = {
    ownerUid: 'owner-1',
    items: [
      createVideo(),
      createVideo({
        id: 'video-2',
        title: 'Segundo vídeo',
        alt: 'Segundo vídeo',
        orderIndex: 1,
        url: 'https://example.test/video-2.mp4?token=temporary',
      }),
      createVideo({
        id: 'video-3',
        title: 'Terceiro vídeo',
        alt: 'Terceiro vídeo',
        orderIndex: 2,
        url: 'https://example.test/video-3.mp4?token=temporary',
      }),
    ],
    startIndex: 0,
    source: 'top',
    continuationContext: {
      connectionOwnerUids: ['friend-1'],
      compatibleOwnerUids: ['compatible-1'],
    },
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    continuationSubject = new Subject<PublicVideoContinuationResult>();
    vi.spyOn(HTMLMediaElement.prototype, 'pause')
      .mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'load')
      .mockImplementation(() => undefined);
    vi.spyOn(HTMLMediaElement.prototype, 'play')
      .mockImplementation(() => Promise.resolve());

    await TestBed.configureTestingModule({
      imports: [PublicVideoViewerComponent],
      providers: [
        provideRouter([]),
        {
          provide: AuthSessionService,
          useValue: { uid$: of('viewer-1') },
        },
        {
          provide: PublicVideoShareService,
          useValue: { sharePublicVideo: vi.fn().mockResolvedValue('failed') },
        },
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: dialogRef },
        {
          provide: CurrentUserStoreService,
          useValue: { user$: of({ uid: 'viewer-1', accountStatus: 'active', profileCompleted: true }) },
        },
        { provide: VideoViewTrackingService, useValue: videoViewTracking },
        { provide: PublicVideoAccessService, useValue: publicVideoAccess },
        {
          provide: PublicVideoPlaybackExposureService,
          useValue: { watchActiveVideo$: vi.fn(() => of(true)) },
        },
        {
          provide: PublicProfileVideoPaginationService,
          useValue: { loadPage$: vi.fn(() => of({ items: [], nextCursor: null, hasMore: false })) },
        },
        {
          provide: PublicVideoContinuationService,
          useValue: publicVideoContinuation,
        },
        { provide: MediaReactionsService, useValue: reactions },
        { provide: MediaVideoCommentsService, useValue: comments },
        { provide: MediaVideoRatingsService, useValue: ratings },
        { provide: ErrorNotificationService, useValue: errorNotification },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PublicVideoViewerComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    continuationSubject.complete();
    fixture.destroy();
    vi.restoreAllMocks();
  });

  it('renderiza o palco vertical com conteúdo essencial e trilho de ações', () => {
    const element = fixture.nativeElement as HTMLElement;
    const stage = element.querySelector('.public-video-viewer__stage');
    const video = element.querySelector('video');
    const actionRail = element.querySelector('.public-video-viewer__interactions');
    const metadataStats = element.querySelectorAll(
      '.public-video-viewer__metadata-stats span'
    );

    expect(stage).not.toBeNull();
    expect(video?.getAttribute('playsinline')).not.toBeNull();
    expect(actionRail).not.toBeNull();
    expect(element.textContent).toContain('Vídeo vertical público');
    expect(element.textContent).toContain('Perfil teste');
    expect(element.textContent).toContain('120 visualizações');
    expect(element.textContent).toContain('setas para cima e para baixo');
    expect(element.querySelector('.public-video-viewer__eyebrow')).toBeNull();
    expect(metadataStats).toHaveLength(1);
  });

  it('reutiliza identidade canônica pública sem presumir orientação', () => {
    const element = fixture.nativeElement as HTMLElement;
    const owner = element.querySelector('.public-video-viewer__owner') as HTMLAnchorElement;
    const identity = owner.querySelector('app-public-user-identity');
    const meta = owner.querySelector('.public-user-identity__meta') as HTMLElement;

    expect(identity).not.toBeNull();
    expect(owner.textContent).toContain('Perfil teste');
    expect(meta.textContent).toContain('Niterói/RJ');
    expect(meta.textContent).not.toContain('Bi');
    expect(meta.textContent).not.toContain('Hétero');
    expect(owner.querySelector('app-public-media-recommendation-badge')).not.toBeNull();
    expect(owner.getAttribute('href')).toBe('/outro-perfil/owner-1');
  });

  it('mantém os controles acessíveis sem contar a simples abertura', () => {
    const element = fixture.nativeElement as HTMLElement;
    const closeButton = element.querySelector<HTMLButtonElement>(
      '[aria-label="Fechar visualizador de vídeo"]'
    );
    const previousButton = element.querySelector<HTMLButtonElement>(
      '[aria-label="Abrir vídeo anterior"]'
    );
    const nextButton = element.querySelector<HTMLButtonElement>(
      '[aria-label="Abrir próximo vídeo"]'
    );

    expect(closeButton).not.toBeNull();
    expect(previousButton?.disabled).toBe(true);
    expect(previousButton?.getAttribute('aria-keyshortcuts')).toBe(
      'ArrowUp ArrowLeft'
    );
    expect(nextButton?.disabled).toBe(false);
    expect(nextButton?.getAttribute('aria-keyshortcuts')).toBe(
      'ArrowDown ArrowRight'
    );
    expect(videoViewTracking.recordVideoView$).not.toHaveBeenCalled();
  });

  it('navega com seta para baixo quando o foco não está em controle interativo', () => {
    const event = dispatchKey(document, 'ArrowDown');
    fixture.detectChanges();

    expect(event.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.current?.id).toBe('video-2');
  });

  it('aceita seta lateral como atalho equivalente fora dos controles', () => {
    const event = dispatchKey(document, 'ArrowRight');
    fixture.detectChanges();

    expect(event.defaultPrevented).toBe(true);
    expect(fixture.componentInstance.current?.id).toBe('video-2');
  });

  it('não troca de vídeo quando a seta parte do elemento de mídia', () => {
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    const event = dispatchKey(video, 'ArrowDown');
    fixture.detectChanges();

    expect(event.defaultPrevented).toBe(false);
    expect(fixture.componentInstance.current?.id).toBe('video-1');
  });

  it('não usa atalhos de galeria com painel de comentários aberto', () => {
    fixture.componentInstance.commentsExpanded.set(true);
    fixture.detectChanges();

    const event = dispatchKey(document, 'ArrowDown');
    fixture.detectChanges();

    expect(event.defaultPrevented).toBe(false);
    expect(fixture.componentInstance.current?.id).toBe('video-1');
    expect(
      fixture.nativeElement.querySelector('.public-video-viewer__panel-heading')
        ?.textContent
    ).toContain('Comentários');
  });

  it('associa os controles apenas aos painéis renderizados', () => {
    const host = fixture.nativeElement as HTMLElement;
    const controls = Array.from(host.querySelectorAll<HTMLButtonElement>(
      '.public-video-viewer__interaction[aria-expanded]'
    ));
    expect(controls).toHaveLength(2);
    const [commentsControl, ratingsControl] = controls;
    for (const control of controls) {
      expect(control.getAttribute('aria-expanded')).toBe('false');
      expect(control.hasAttribute('aria-controls')).toBe(false);
    }

    commentsControl.click();
    fixture.detectChanges();
    expect(commentsControl.getAttribute('aria-expanded')).toBe('true');
    expect(commentsControl.getAttribute('aria-controls')).toBe('public-video-comments');
    expect(host.querySelector('#public-video-comments')).not.toBeNull();
    expect(ratingsControl.hasAttribute('aria-controls')).toBe(false);

    ratingsControl.click();
    fixture.detectChanges();
    expect(commentsControl.getAttribute('aria-expanded')).toBe('false');
    expect(commentsControl.hasAttribute('aria-controls')).toBe(false);
    expect(host.querySelector('#public-video-comments')).toBeNull();
    expect(ratingsControl.getAttribute('aria-expanded')).toBe('true');
    expect(ratingsControl.getAttribute('aria-controls')).toBe('public-video-ratings');
    expect(host.querySelector('#public-video-ratings')).not.toBeNull();
  });

  it('mantém um painel por vez e permite fechar o painel ativo', () => {
    const component = fixture.componentInstance;
    const host = fixture.nativeElement as HTMLElement;
    component.toggleRatings();
    component.toggleComments();
    fixture.detectChanges();
    expect(component.ratingsExpanded()).toBe(false);
    expect(component.commentsExpanded()).toBe(true);
    expect(host.querySelector('.public-video-viewer__panel-heading')?.textContent)
      .toContain('Comentários');

    const close = host.querySelector<HTMLButtonElement>('.public-video-viewer__panel-close');
    expect(close?.getAttribute('aria-label')).toBe('Fechar comentários');
    close?.click();
    fixture.detectChanges();
    expect(component.commentsExpanded()).toBe(false);
    expect(component.ratingsExpanded()).toBe(false);
    expect(host.querySelector('.public-video-viewer__footer')).toBeNull();
  });

  it('expõe as notas como botões de seleção e não como rádios incompletos', () => {
    fixture.componentInstance.toggleRatings();
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const group = host.querySelector('.public-video-viewer__rating-options');
    expect(group?.getAttribute('role')).toBe('group');
    expect(group?.getAttribute('aria-label')).toBe('Nota de 1 a 5');
    const options = Array.from(group?.querySelectorAll('button') ?? []);
    expect(options).toHaveLength(5);
    options.forEach((option, index) => {
      expect(option.getAttribute('aria-label')).toBe('Avaliar com nota ' + (index + 1));
      expect(option.getAttribute('aria-pressed')).toBe('false');
    });
  });

  it.each(['Comentários', 'Avaliação'])(
    'restaura o foco ao fechar o painel de %s',
    (panel) => {
      const host = fixture.nativeElement as HTMLElement;
      const selector = panel === 'Comentários' ? 'public-video-comments' : 'public-video-ratings';
      const component = fixture.componentInstance;
      if (panel === 'Comentários') component.toggleComments();
      else component.toggleRatings();
      fixture.detectChanges();

      const trigger = host.querySelector<HTMLButtonElement>(`[aria-controls="${selector}"]`)!;
      const close = host.querySelector<HTMLButtonElement>('.public-video-viewer__panel-close')!;
      expect(trigger.isConnected).toBe(true);
      close.focus();
      expect(document.activeElement).toBe(close);
      close.click();
      fixture.detectChanges();

      expect(host.querySelector('.public-video-viewer__footer')).toBeNull();
      expect(trigger.getAttribute('aria-expanded')).toBe('false');
      expect(document.activeElement).toBe(trigger);
    }
  );

  it('usa o fechamento do visualizador como alternativa se o controle estiver indisponível', () => {
    fixture.componentInstance.toggleComments();
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const trigger = host.querySelector<HTMLButtonElement>('[aria-controls="public-video-comments"]')!;
    const close = host.querySelector<HTMLButtonElement>('.public-video-viewer__panel-close')!;
    const viewerClose = host.querySelector<HTMLButtonElement>('.public-video-viewer__close')!;
    trigger.disabled = true;
    close.focus();
    close.click();
    fixture.detectChanges();
    expect(host.querySelector('.public-video-viewer__footer')).toBeNull();
    expect(document.activeElement).toBe(viewerClose);
  });

  it('navega ao próximo vídeo com gesto vertical para cima fora dos controles', () => {
    const metadata = fixture.nativeElement.querySelector(
      '.public-video-viewer__metadata'
    ) as HTMLElement;

    dispatchPointer(metadata, 'pointerdown', { x: 120, y: 520 });
    dispatchPointer(metadata, 'pointermove', { x: 124, y: 450 });
    dispatchPointer(metadata, 'pointerup', { x: 126, y: 390 });
    fixture.detectChanges();

    expect(fixture.componentInstance.current?.id).toBe('video-2');
    expect(fixture.componentInstance.navigationAnnouncement()).toBe(
      '2 de 3. Segundo vídeo.'
    );
  });

  it('ignora gesto iniciado sobre o vídeo para preservar controles nativos', () => {
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;

    dispatchPointer(video, 'pointerdown', { x: 120, y: 520 });
    dispatchPointer(video, 'pointerup', { x: 120, y: 380 });
    fixture.detectChanges();

    expect(fixture.componentInstance.current?.id).toBe('video-1');
  });

  it('ignora gesto predominantemente horizontal', () => {
    const metadata = fixture.nativeElement.querySelector(
      '.public-video-viewer__metadata'
    ) as HTMLElement;

    dispatchPointer(metadata, 'pointerdown', { x: 40, y: 500 });
    dispatchPointer(metadata, 'pointerup', { x: 170, y: 470 });
    fixture.detectChanges();

    expect(fixture.componentInstance.current?.id).toBe('video-1');
  });

  it('desativa o gesto enquanto o painel de comentários está aberto', () => {
    const metadata = fixture.nativeElement.querySelector(
      '.public-video-viewer__metadata'
    ) as HTMLElement;
    fixture.componentInstance.commentsExpanded.set(true);

    dispatchPointer(metadata, 'pointerdown', { x: 120, y: 520 });
    dispatchPointer(metadata, 'pointerup', { x: 120, y: 380 });
    fixture.detectChanges();

    expect(fixture.componentInstance.current?.id).toBe('video-1');
  });

  it('registra uma única vez após reprodução qualificada', () => {
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    const evidence: PublicVideoQualifiedViewDetail = {
      sessionId: 'session_1234567890abcdef',
      playbackMs: 6_250,
      durationMs: 25_000,
      qualifiedAt: NOW,
    };

    const qualifiedEvent = () => new CustomEvent<PublicVideoQualifiedViewDetail>(
      'publicVideoQualifiedView',
      {
        detail: evidence,
        bubbles: true,
        composed: true,
      }
    );

    video.dispatchEvent(qualifiedEvent());
    video.dispatchEvent(qualifiedEvent());

    expect(videoViewTracking.recordVideoView$).toHaveBeenCalledTimes(1);
    expect(videoViewTracking.recordVideoView$).toHaveBeenCalledWith(
      'owner-1',
      'video-1',
      'top',
      evidence
    );
  });

  it('libera nova tentativa ao revisitar o vídeo após falha transitória', () => {
    videoViewTracking.recordVideoView$
      .mockReturnValueOnce(of(false))
      .mockReturnValueOnce(of(true));

    const firstEvidence: PublicVideoQualifiedViewDetail = {
      sessionId: 'session_first_1234567890',
      playbackMs: 6_250,
      durationMs: 25_000,
      qualifiedAt: NOW,
    };
    const retryEvidence: PublicVideoQualifiedViewDetail = {
      ...firstEvidence,
      sessionId: 'session_retry_1234567890',
      qualifiedAt: NOW + 1_000,
    };
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;

    video.dispatchEvent(new CustomEvent<PublicVideoQualifiedViewDetail>(
      'publicVideoQualifiedView',
      {
        detail: firstEvidence,
        bubbles: true,
        composed: true,
      }
    ));

    expect(videoViewTracking.recordVideoView$).toHaveBeenCalledTimes(1);

    fixture.componentInstance.next();
    fixture.componentInstance.previous();
    fixture.detectChanges();

    video.dispatchEvent(new CustomEvent<PublicVideoQualifiedViewDetail>(
      'publicVideoQualifiedView',
      {
        detail: retryEvidence,
        bubbles: true,
        composed: true,
      }
    ));

    expect(fixture.componentInstance.current?.id).toBe('video-1');
    expect(videoViewTracking.recordVideoView$).toHaveBeenCalledTimes(2);
    expect(videoViewTracking.recordVideoView$).toHaveBeenLastCalledWith(
      'owner-1',
      'video-1',
      'top',
      retryEvidence
    );
  });

  it('renova a URL quando o elemento de vídeo informa erro de acesso', async () => {
    const renewed = createVideo({
      url: 'https://example.test/video.mp4?token=renewed',
      posterUrl: 'https://example.test/poster.jpg?token=renewed',
      accessExpiresAt: NOW + 600_000,
    });
    publicVideoAccess.refreshPublicVideoUrl$.mockReturnValueOnce(of(renewed));

    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;
    Object.defineProperty(video, 'error', {
      configurable: true,
      value: { code: 2 }, // MEDIA_ERR_NETWORK
    });
    video.dispatchEvent(new Event('error'));
    await Promise.resolve();
    fixture.detectChanges();

    expect(publicVideoAccess.refreshPublicVideoUrl$).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'video-1', ownerUid: 'owner-1' })
    );
    expect(fixture.componentInstance.current?.url).toContain('token=renewed');
    expect(video.load).toHaveBeenCalled();
  });

  it('não rouba foco para o elemento de vídeo ao carregar playback', async () => {
    const focusSpy = vi.spyOn(HTMLMediaElement.prototype, 'focus');

    fixture.componentInstance.next();
    await Promise.resolve();
    fixture.detectChanges();

    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('remove o estado ocupado quando o navegador sinaliza que pode reproduzir', () => {
    const video = fixture.nativeElement.querySelector('video') as HTMLVideoElement;

    expect(video.getAttribute('aria-busy')).toBe('true');

    video.dispatchEvent(new Event('canplay'));
    fixture.detectChanges();

    expect(video.getAttribute('aria-busy')).toBeNull();
  });

  it('continua além do lote inicial e hidrata playback somente ao abrir o recomendado', async () => {
    const component = fixture.componentInstance;
    const recommendation = createVideo({
      id: 'video-4',
      ownerUid: 'owner-4',
      title: 'Vídeo recomendado',
      alt: 'Vídeo recomendado',
      url: null,
      accessExpiresAt: 0,
      orderIndex: 0,
    });

    component.next();
    component.next();
    expect(component.current?.id).toBe('video-3');

    component.next();
    fixture.detectChanges();

    expect(component.waitingForContinuation).toBe(true);

    const nextButton = fixture.nativeElement.querySelector(
      '[aria-keyshortcuts="ArrowDown ArrowRight"]'
    ) as HTMLButtonElement | null;
    expect(nextButton).not.toBeNull();
    expect(nextButton?.disabled).toBe(true);
    expect(nextButton?.getAttribute('aria-busy')).toBe('true');
    expect(nextButton?.getAttribute('aria-label')).toBe(
      'Carregando próximo vídeo'
    );
    expect(publicVideoAccess.hydratePublicVideoUrls$).not.toHaveBeenCalled();
    expect(publicVideoContinuation.loadContinuation$).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'top',
        excludeOwnerUid: 'viewer-1',
        limit: 8,
        continuationContext: data.continuationContext,
      })
    );

    continuationSubject.next({
      items: [recommendation],
      exhausted: false,
      failed: false,
    });
    continuationSubject.complete();
    await Promise.resolve();
    await Promise.resolve();
    fixture.detectChanges();

    expect(component.current?.id).toBe('video-4');
    expect(publicVideoAccess.hydratePublicVideoUrls$).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'video-4', url: null }),
    ]);
    expect(component.current?.url).toContain('token=hydrated');
  });

  it('fecha o diálogo pelo controle principal sem ruído da API de mídia', () => {
    const closeButton = fixture.nativeElement.querySelector(
      '[aria-label="Fechar visualizador de vídeo"]'
    ) as HTMLButtonElement;

    closeButton.click();

    expect(dialogRef.close).toHaveBeenCalledTimes(1);
  });
});
