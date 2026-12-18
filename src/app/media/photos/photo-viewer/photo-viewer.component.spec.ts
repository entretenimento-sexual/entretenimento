import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';
import { BehaviorSubject, Subject, firstValueFrom, of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { IPublicPhotoItem } from 'src/app/core/interfaces/media/i-public-photo-item';
import { CurrentUserStoreService } from 'src/app/core/services/autentication/auth/current-user-store.service';
import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';
import { MediaPhotoCommentsService } from 'src/app/core/services/media/media-photo-comments.service';
import { MediaPublicationService } from 'src/app/core/services/media/media-publication.service';
import { PublicPhotoAccessService } from 'src/app/core/services/media/public-photo-access.service';
import { PublicVideoPlaybackExposureService } from 'src/app/core/services/media/public-video-playback-exposure.service';
import { MediaReactionsService } from 'src/app/core/services/media/media-reactions.service';
import {
  PublicPhotoContinuationResult,
  PublicPhotoContinuationService,
} from 'src/app/core/services/media/public-photo-continuation.service';
import { PrivacyDebugLoggerService } from 'src/app/core/services/privacy/privacy-debug-logger.service';
import {
  IPhotoViewerData,
  IProfilePhotoItem,
  PhotoViewerComponent,
} from './photo-viewer.component';

function photo(ownerUid: string, id: string): IProfilePhotoItem {
  return {
    id,
    ownerUid,
    url: `https://example.test/${ownerUid}/${id}.jpg`,
    alt: `Foto ${id}`,
    ownerNickname: `Perfil ${ownerUid}`,
    ownerPhotoURL: null,
    ownerGender: ownerUid === 'owner-a' ? 'mulher' : 'casal-ele-ela',
    ownerOrientation: 'bissexual',
    ownerMunicipio: 'Rio de Janeiro',
    ownerEstado: 'RJ',
    commentsEnabled: true,
    commentsPolicy: 'EVERYONE',
    reactionsEnabled: true,
    moderationStatus: 'APPROVED',
  };
}

function pointerEvent(
  type: string,
  values: Partial<PointerEvent>
): PointerEvent {
  const event = new Event(type, { bubbles: true, cancelable: true });

  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(event, key, {
      configurable: true,
      value,
    });
  }

  return event as PointerEvent;
}

function publicPhoto(ownerUid: string, id: string): IPublicPhotoItem {
  return {
    ...photo(ownerUid, id),
    mediaType: 'PHOTO',
    assetAccess: 'SIGNED_URL',
    createdAt: 100,
    publishedAt: 100,
    visibility: 'PUBLIC',
    orderIndex: 0,
  } as IPublicPhotoItem;
}

describe('PhotoViewerComponent mixed-owner safety', () => {
  let fixture: ComponentFixture<PhotoViewerComponent>;
  let userSubject: BehaviorSubject<{ uid: string; nickname: string }>;
  let continuationSubject: Subject<PublicPhotoContinuationResult>;
  let photoAccess$: BehaviorSubject<boolean>;
  let data: IPhotoViewerData;

  const dialogRef = { close: vi.fn() };
  const publicPhotoAccess = { invalidatePublicPhotoAccess: vi.fn() };
  const mediaPublication = {
    recordPhotoView$: vi.fn(() => of(true)),
  };
  const comments = {
    watchVisibleComments$: vi.fn(() => of([])),
    createComment$: vi.fn(() => of('comment-1')),
    replyToComment$: vi.fn(() => of('reply-1')),
    hideComment$: vi.fn(() => of(true)),
    deleteComment$: vi.fn(() => of(true)),
  };
  const reactions = {
    getPhotoLikesCount$: vi.fn(() => of(0)),
    isPhotoLikedByViewer$: vi.fn(() => of(false)),
    ratePhoto$: vi.fn((_request: unknown) => of({
      rating: null as number | null, ratingsCount: 0, ratingAverage: 0, assetVersion: 123,
    })),
    toggleLikePhoto$: vi.fn(() => of({ liked: true })),
  };
  const publicPhotoContinuation = {
    loadContinuation$: vi.fn(() => continuationSubject.asObservable()),
  };
  const errorNotifier = {
    showWarning: vi.fn(),
    showError: vi.fn(),
    showSuccess: vi.fn(),
  };
  const privacyDebug = { log: vi.fn() };

  beforeEach(async () => {
    vi.clearAllMocks();
    continuationSubject = new Subject<PublicPhotoContinuationResult>();
    photoAccess$ = new BehaviorSubject<boolean>(true);
    userSubject = new BehaviorSubject({
      uid: 'viewer-1',
      nickname: 'Viewer',
    });
    data = {
      ownerUid: 'owner-a',
      items: [
        photo('owner-a', 'a-1'),
        photo('owner-b', 'b-1'),
      ],
      startIndex: 0,
      source: 'latest',
      continuationContext: {
        connectionOwnerUids: ['owner-b', 'friend-1'],
        compatibleOwnerUids: ['compatible-1'],
      },
    };

    await TestBed.configureTestingModule({
      imports: [PhotoViewerComponent],
      providers: [
        provideRouter([]),
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: dialogRef },
        {
          provide: CurrentUserStoreService,
          useValue: { user$: userSubject.asObservable() },
        },
        { provide: MediaPublicationService, useValue: mediaPublication },
        { provide: PublicPhotoAccessService, useValue: publicPhotoAccess },
        { provide: PublicVideoPlaybackExposureService, useValue: {
          watchActivePhoto$: vi.fn(() => photoAccess$.asObservable()),
        } },
        { provide: MediaPhotoCommentsService, useValue: comments },
        { provide: MediaReactionsService, useValue: reactions },
        {
          provide: PublicPhotoContinuationService,
          useValue: publicPhotoContinuation,
        },
        { provide: ErrorNotificationService, useValue: errorNotifier },
        { provide: PrivacyDebugLoggerService, useValue: privacyDebug },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PhotoViewerComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    continuationSubject.complete();
    fixture.destroy();
  });

  it('lê notas sob demanda, ignora cliques simultâneos e descarta resposta da foto anterior', () => {
    data.items[0].visibility = 'PUBLIC';
    data.items[1].visibility = 'PUBLIC';
    const component = fixture.componentInstance;
    component.next();
    component.prev();
    fixture.detectChanges();
    const button = () => fixture.nativeElement.querySelector('.photo-rating button') as HTMLButtonElement;
    expect(reactions.ratePhoto$).not.toHaveBeenCalled();
    button().click();
    fixture.detectChanges();
    expect(reactions.ratePhoto$).toHaveBeenCalledWith(expect.objectContaining({
      ownerUid: 'owner-a', photoId: 'a-1', action: 'read',
    }));
    const pending = new Subject<{ rating: number; ratingsCount: number; ratingAverage: number; assetVersion: number }>();
    reactions.ratePhoto$.mockReturnValueOnce(pending.asObservable());
    const vote = fixture.nativeElement.querySelector('[aria-label="Nota 4 de 5"]');
    vote.click();
    vote.click();
    expect(reactions.ratePhoto$).toHaveBeenCalledTimes(2);
    expect(reactions.ratePhoto$).toHaveBeenLastCalledWith({
      ownerUid: 'owner-a', photoId: 'a-1', action: 'set', rating: 4, assetVersion: 123,
    });
    component.next();
    pending.next({ rating: 4, ratingsCount: 1, ratingAverage: 4, assetVersion: 123 });
    fixture.detectChanges();
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(fixture.nativeElement.textContent).not.toContain('Sua nota');
    pending.complete();
  });

  it('não oferece notas em fotos de amigos e reseta a seleção na troca de sessão', () => {
    data.items[1].visibility = 'PUBLIC';
    data.items[0].visibility = 'FRIENDS';
    const component = fixture.componentInstance;
    component.next();
    fixture.detectChanges();
    fixture.nativeElement.querySelector('.photo-rating button').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[aria-label="Nota 1 de 5"]')).not.toBeNull();
    userSubject.next({ uid: 'owner-b', nickname: 'Owner' });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[aria-label="Nota 1 de 5"]')).toBeNull();
    component.prev();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.photo-rating')).toBeNull();
  });

  it('fecha a foto já aberta quando o autor fica indisponível', () => {
    expect(fixture.nativeElement.querySelector('.viewer-img')).not.toBeNull();
    photoAccess$.next(false);
    fixture.detectChanges();
    expect(dialogRef.close).toHaveBeenCalledTimes(1);
    expect(publicPhotoAccess.invalidatePublicPhotoAccess).toHaveBeenCalledExactlyOnceWith({
      ownerUid: 'owner-a', id: 'a-1',
    });
    expect(errorNotifier.showWarning).toHaveBeenCalledWith(
      'Esta foto não está mais disponível para visualização.'
    );
  });

  it('invalida somente a identidade da foto ativa após navegação', () => {
    fixture.componentInstance.next();
    photoAccess$.next(false);
    expect(publicPhotoAccess.invalidatePublicPhotoAccess).toHaveBeenCalledExactlyOnceWith({
      ownerUid: 'owner-b', id: 'b-1',
    });
  });

  it('mostra o autor ativo, CTA de perfil e motivo de descoberta', () => {
    const component = fixture.componentInstance;
    let ownerLink = fixture.nativeElement.querySelector(
      '.viewer-owner'
    ) as HTMLAnchorElement | null;

    expect(ownerLink?.getAttribute('href')).toBe('/outro-perfil/owner-a');
    expect(ownerLink?.textContent).toContain('Perfil owner-a');
    expect(ownerLink?.textContent).toContain('Recente');
    expect(ownerLink?.getAttribute('aria-label')).toBe(
      'Abrir perfil de Perfil owner-a'
    );

    component.next();
    fixture.detectChanges();
    ownerLink = fixture.nativeElement.querySelector(
      '.viewer-owner'
    ) as HTMLAnchorElement | null;

    expect(ownerLink?.getAttribute('href')).toBe('/outro-perfil/owner-b');
    expect(ownerLink?.textContent).toContain('Perfil owner-b');
    expect(ownerLink?.textContent).toContain('Da sua rede');
  });

  it('não duplica a origem Do perfil quando aberta a partir do perfil visitado', () => {
    Object.assign(data, { source: 'profile' });
    fixture.detectChanges();

    const owner = fixture.nativeElement.querySelector('.viewer-owner') as HTMLAnchorElement;
    expect(owner).not.toBeNull();
    expect(owner.getAttribute('href')).toBe('/outro-perfil/owner-a');
    expect(
      fixture.nativeElement.querySelector('.viewer-discovery-reason')
    ).toBeNull();
    expect(
      fixture.nativeElement.querySelector('.viewer-close-btn')
    ).not.toBeNull();
  });

  it('usa o cabeçalho canônico da foto ativa sem inferir orientação de casal', () => {
    const component = fixture.componentInstance;
    let header = fixture.nativeElement.querySelector('.viewer-owner') as HTMLElement;
    let meta = header.querySelector('.public-user-identity__meta') as HTMLElement;

    expect(header.querySelector('app-public-user-identity')).not.toBeNull();
    expect(meta.textContent).toContain('Mulher');
    expect(meta.textContent).toContain('Bi');
    expect(meta.textContent).toContain('Rio de Janeiro/RJ');

    component.next();
    fixture.detectChanges();
    header = fixture.nativeElement.querySelector('.viewer-owner') as HTMLElement;
    meta = header.querySelector('.public-user-identity__meta') as HTMLElement;

    expect(meta.textContent).toContain('Casal');
    expect(meta.textContent).not.toContain('Bi');
    expect(header.getAttribute('href')).toBe('/outro-perfil/owner-b');
    expect(header.querySelector('app-public-media-recommendation-badge')).not.toBeNull();
  });

  it('escopa reação, comentário e denúncia pelo owner da foto ativa', () => {
    const component = fixture.componentInstance;

    component.next();
    fixture.detectChanges();

    expect(component.current?.id).toBe('b-1');
    expect(component.currentOwnerUid).toBe('owner-b');

    component.toggleLike();
    expect(reactions.toggleLikePhoto$).toHaveBeenCalledWith(
      'owner-b',
      'b-1',
      'viewer-1'
    );

    component.commentControl.setValue('Comentário da fila mista');
    component.submitComment();
    expect(comments.createComment$).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerUid: 'owner-b',
        photoId: 'b-1',
        authorUid: 'viewer-1',
      })
    );

    fixture.detectChanges();
    const reportLink = fixture.nativeElement.querySelector(
      'a[aria-label="Denunciar foto"]'
    ) as HTMLAnchorElement | null;

    expect(reportLink?.getAttribute('href')).toBe(
      '/media/denunciar/photo/owner-b/b-1'
    );
  });

  it('recalcula viewerIsOwner e usa a rota do próprio perfil', async () => {
    const component = fixture.componentInstance;
    userSubject.next({ uid: 'owner-b', nickname: 'Owner B' });

    component.next();
    fixture.detectChanges();

    await expect(firstValueFrom(component.viewerIsOwner$)).resolves.toBe(true);
    expect(mediaPublication.recordPhotoView$).not.toHaveBeenCalledWith(
      'owner-b',
      'b-1',
      'latest'
    );

    const ownerLink = fixture.nativeElement.querySelector(
      '.viewer-owner'
    ) as HTMLAnchorElement | null;
    expect(ownerLink?.getAttribute('href')).toBe('/perfil');
    expect(ownerLink?.getAttribute('aria-label')).toBe('Abrir seu perfil');
  });

  it('reativa streams quando autores diferentes reutilizam o mesmo photoId', () => {
    const component = fixture.componentInstance;
    component.data.items[1] = photo('owner-b', 'a-1');
    comments.watchVisibleComments$.mockClear();

    component.next();
    fixture.detectChanges();

    expect(component.current?.id).toBe('a-1');
    expect(component.currentOwnerUid).toBe('owner-b');
    expect(comments.watchVisibleComments$).toHaveBeenCalledWith(
      'owner-b',
      'a-1'
    );
  });

  it('aceita setas horizontais e verticais sem capturar campos editáveis', () => {
    const component = fixture.componentInstance;

    component.onArrowRight(new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      cancelable: true,
    }));
    expect(component.current?.id).toBe('b-1');

    component.onArrowLeft(new KeyboardEvent('keydown', {
      key: 'ArrowUp',
      cancelable: true,
    }));
    expect(component.current?.id).toBe('a-1');

    const textarea = document.createElement('textarea');
    const event = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      cancelable: true,
    });
    Object.defineProperty(event, 'target', {
      configurable: true,
      value: textarea,
    });

    component.onArrowRight(event);
    expect(component.current?.id).toBe('a-1');
  });

  it('navega por swipe horizontal sem converter gesto vertical em troca de foto', () => {
    const component = fixture.componentInstance;
    const target = fixture.nativeElement.querySelector(
      '.viewer-media-frame'
    ) as HTMLElement;

    component.onSwipePointerDown(pointerEvent('pointerdown', {
      pointerType: 'touch',
      pointerId: 1,
      isPrimary: true,
      button: 0,
      clientX: 240,
      clientY: 120,
      target,
    }));
    component.onSwipePointerUp(pointerEvent('pointerup', {
      pointerType: 'touch',
      pointerId: 1,
      isPrimary: true,
      button: 0,
      clientX: 120,
      clientY: 124,
      target,
    }));

    expect(component.current?.id).toBe('b-1');

    component.prev();
    expect(component.current?.id).toBe('a-1');

    component.onSwipePointerDown(pointerEvent('pointerdown', {
      pointerType: 'touch',
      pointerId: 2,
      isPrimary: true,
      button: 0,
      clientX: 120,
      clientY: 80,
      target,
    }));
    component.onSwipePointerUp(pointerEvent('pointerup', {
      pointerType: 'touch',
      pointerId: 2,
      isPrimary: true,
      button: 0,
      clientX: 126,
      clientY: 180,
      target,
    }));

    expect(component.current?.id).toBe('a-1');
  });

  it('expõe anúncio de navegação e atalhos equivalentes para leitor de tela', () => {
    const component = fixture.componentInstance;
    component.next();
    fixture.detectChanges();

    expect(component.navigationAnnouncement()).toContain('2 de 2');
    expect(component.navigationAnnouncement()).toContain('Foto b-1');

    const previous = fixture.nativeElement.querySelector(
      '.viewer-nav-btn--prev'
    ) as HTMLButtonElement;
    const next = fixture.nativeElement.querySelector(
      '.viewer-nav-btn--next'
    ) as HTMLButtonElement;

    expect(previous.getAttribute('aria-keyshortcuts')).toBe(
      'ArrowLeft ArrowUp'
    );
    expect(next.getAttribute('aria-keyshortcuts')).toBe(
      'ArrowRight ArrowDown'
    );
  });

  it('prefaz continuação pública, repassa contexto e avança quando o lote chega', async () => {
    const component = fixture.componentInstance;
    await Promise.resolve();

    expect(publicPhotoContinuation.loadContinuation$).toHaveBeenCalledWith(
      expect.objectContaining({
        source: 'latest',
        excludeOwnerUid: 'viewer-1',
        limit: 8,
        continuationContext: data.continuationContext,
      })
    );

    component.next();
    component.next();
    fixture.detectChanges();

    expect(component.current?.id).toBe('b-1');
    expect(component.waitingForContinuation).toBe(true);

    const nextButton = fixture.nativeElement.querySelector(
      '.viewer-nav-btn--next'
    ) as HTMLButtonElement | null;
    expect(nextButton?.disabled).toBe(true);
    expect(nextButton?.getAttribute('aria-busy')).toBe('true');
    expect(nextButton?.getAttribute('aria-label')).toBe(
      'Carregando próxima foto'
    );

    continuationSubject.next({
      items: [publicPhoto('owner-c', 'c-1')],
      exhausted: false,
      failed: false,
    });
    continuationSubject.complete();
    await Promise.resolve();
    fixture.detectChanges();

    expect(component.current?.id).toBe('c-1');
    expect(component.currentOwnerUid).toBe('owner-c');
    expect(component.data.items).toHaveLength(3);
  });
});