import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PublicPhotoCardComponent } from './public-photo-card.component';
import { IPublicPhotoItem } from 'src/app/core/interfaces/media/i-public-photo-item';
import { MediaReactionsService } from 'src/app/core/services/media/media-reactions.service';
import { ErrorNotificationService } from 'src/app/core/services/error-handler/error-notification.service';

describe('PublicPhotoCardComponent', () => {
  let fixture: ComponentFixture<PublicPhotoCardComponent>;

  const reactions = {
    isPhotoLikedByViewer$: vi.fn(() => of(false)),
    isVideoLikedByViewer$: vi.fn(() => of(false)),
    toggleLikePhotoWithState$: vi.fn(() =>
      of({ liked: true, reactionsCount: 4, score: 0 })
    ),
    toggleLikeVideoWithState$: vi.fn(() =>
      of({ liked: true, reactionsCount: 4, score: 0 })
    ),
  };

  const notifications = {
    showWarning: vi.fn(),
  };

  const photo: IPublicPhotoItem = {
    id: 'photo-1',
    ownerUid: 'user-1',
    ownerNickname: 'Pessoa teste',
    ownerPhotoURL: 'https://example.test/avatar.jpg',
    ownerGender: 'Mulher',
    ownerOrientation: 'Bissexual',
    ownerMunicipio: 'Rio de Janeiro',
    ownerEstado: 'RJ',
    url: 'https://example.test/photo.jpg',
    caption: 'Legenda persistente da publicação.',
    createdAt: Date.now() - 60_000,
    publishedAt: Date.now() - 60_000,
    visibility: 'PUBLIC',
    orderIndex: 0,
    reactionsEnabled: true,
    commentsEnabled: true,
    reactionsCount: 3,
    commentsCount: 2,
  };

  beforeEach(async () => {
    vi.clearAllMocks();

    await TestBed.configureTestingModule({
      imports: [PublicPhotoCardComponent],
      providers: [
        provideRouter([]),
        { provide: MediaReactionsService, useValue: reactions },
        { provide: ErrorNotificationService, useValue: notifications },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PublicPhotoCardComponent);
    fixture.componentRef.setInput('photo', photo);
    fixture.componentRef.setInput('variant', 'feed');
    fixture.componentRef.setInput('viewerUid', 'viewer-1');
    fixture.componentRef.setInput('engagementActions', true);
    fixture.detectChanges();
  });

  it('oculta apenas o contexto de recomendação quando solicitado na timeline', () => {
    fixture.componentRef.setInput('variant', 'feed');
    fixture.componentRef.setInput('recommendationSource', 'profile');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Do perfil');

    fixture.componentRef.setInput('showRecommendationContext', false);
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.css('.feed-card-context'))).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Do perfil');
    expect(fixture.debugElement.query(By.css('.photo-card-link--feed'))).toBeTruthy();
    expect(fixture.debugElement.query(By.css('app-public-media-engagement-actions'))).toBeTruthy();

    fixture.componentRef.setInput('showRecommendationContext', true);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Do perfil');
  });

  it('agrupa avatar, autor e horário em uma identidade compacta', () => {
    const header = fixture.debugElement.query(By.css('.feed-card-header'));
    const owner = fixture.debugElement.query(By.css('.feed-card-owner'))
      .nativeElement as HTMLAnchorElement;
    const identity = fixture.debugElement.query(
      By.css('.feed-card-owner__identity')
    ).nativeElement as HTMLElement;
    const avatar = fixture.debugElement.query(By.css('.feed-card-avatar'))
      .nativeElement as HTMLImageElement;

    expect(header).toBeTruthy();
    expect(owner.textContent).toContain('Pessoa teste');
    expect(identity.textContent).toContain('há 1 min');
    expect(owner.textContent).not.toContain('Rio de Janeiro');
    expect(avatar.src).toContain('avatar.jpg');
  });

  it('exibe a legenda persistente antes da mídia', () => {
    const caption = fixture.debugElement.query(
      By.css('.feed-card-caption')
    ).nativeElement as HTMLElement;
    const media = fixture.debugElement.query(By.css('.photo-card-link--feed'));

    expect(caption.textContent?.trim()).toBe('Legenda persistente da publicação.');
    expect(
      caption.compareDocumentPosition(media.nativeElement) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('usa a inicial do autor quando não existe avatar público', () => {
    fixture.componentRef.setInput('photo', {
      ...photo,
      ownerPhotoURL: null,
    });
    fixture.detectChanges();

    const fallback = fixture.debugElement.query(
      By.css('.feed-card-avatar--fallback')
    ).nativeElement as HTMLElement;

    expect(fallback.textContent?.trim()).toBe('P');
  });

  it('identifica placement patrocinado somente na variante sponsored', () => {
    fixture.componentRef.setInput('variant', 'sponsored');
    fixture.detectChanges();

    const sponsoredHost = fixture.debugElement.query(
      By.css('.meta-sponsored')
    );
    const sponsored = sponsoredHost.query(
      By.css('.public-media-badge')
    ).nativeElement as HTMLElement;

    expect(sponsored.textContent).toContain('Patrocinado');
    expect(sponsored.getAttribute('aria-label')).toBe('Conteúdo patrocinado');
    expect(sponsored.querySelector('i')).toBeNull();
    expect(fixture.nativeElement.querySelector('.photo-card-link')
      .getAttribute('aria-label')).toContain('Patrocinado');
    expect(fixture.debugElement.query(By.css('.feed-card-header'))).toBeNull();
  });

  it('mantém Oficial e Patrocinado ortogonais na mesma publicação', () => {
    fixture.componentRef.setInput('photo', {
      ...photo,
      officialMediaContext: {
        contexts: [{
          identity: { verified: true, type: 'organization' },
          association: { verified: true },
          target: { type: 'organization', id: 'organization-1' },
        }],
      },
    });
    fixture.componentRef.setInput('variant', 'sponsored');
    fixture.detectChanges();

    expect(
      fixture.debugElement.query(By.css('.photo-official-badge'))
        .nativeElement.textContent
    ).toContain('Oficial');
    expect(
      fixture.debugElement.query(By.css('.meta-sponsored'))
        .nativeElement.textContent
    ).toContain('Patrocinado');
  });

  it('não repete o horário da variante latest em um segundo rodapé', () => {
    fixture.componentRef.setInput('variant', 'latest');
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.css('.photo-overlay'))).toBeTruthy();
    expect(fixture.debugElement.query(By.css('.stat-chip--time'))).toBeTruthy();
    expect(fixture.debugElement.query(By.css('.photo-meta'))).toBeNull();
  });

  it('mostra rodapé discreto de galeria sem chips zerados, mantendo a data', () => {
    fixture.componentRef.setInput('variant', 'profile');
    fixture.componentRef.setInput('photo', {
      ...photo,
      reactionsCount: 0,
      commentsCount: 0,
      viewsCount: 0,
    });
    fixture.detectChanges();

    const meta = fixture.debugElement.query(By.css('.photo-stats'))
      .nativeElement as HTMLElement;

    expect(meta.querySelectorAll('.stat-chip')).toHaveLength(1);
    expect(meta.querySelector('.stat-chip--time')?.textContent)
      .toContain('há 1 min');
    expect(meta.textContent).not.toContain('0');
    expect(fixture.debugElement.query(By.css('.photo-card-link')))
      .toBeTruthy();
  });

  it('exibe métricas positivas na galeria e não altera chips do card latest', () => {
    fixture.componentRef.setInput('variant', 'profile');
    fixture.componentRef.setInput('photo', {
      ...photo,
      reactionsCount: 2,
      commentsCount: 0,
      viewsCount: 7,
    });
    fixture.detectChanges();

    let stats = fixture.debugElement.queryAll(By.css('.stat-chip'));
    expect(stats).toHaveLength(3);
    expect(stats[0].nativeElement.getAttribute('aria-label'))
      .toBe('Curtidas: 2');
    expect(stats[1].nativeElement.getAttribute('aria-label'))
      .toBe('Visualizações: 7');

    fixture.componentRef.setInput('variant', 'latest');
    fixture.componentRef.setInput('photo', {
      ...photo,
      reactionsCount: 0,
      commentsCount: 0,
      viewsCount: 0,
    });
    fixture.detectChanges();

    stats = fixture.debugElement.queryAll(By.css('.stat-chip'));
    expect(stats).toHaveLength(4);
  });

  it('distingue carregamento da miniatura e falha visível sem mudar o botão do viewer', () => {
    fixture.componentRef.setInput('variant', 'profile');
    fixture.detectChanges();
    const button = fixture.debugElement.query(By.css('.photo-card-link'))
      .nativeElement as HTMLButtonElement;
    const image = button.querySelector('img.photo') as HTMLImageElement;

    expect(button.querySelector('.photo-card-loading')).not.toBeNull();
    expect(button.querySelector('.photo-card-unavailable')).toBeNull();

    image.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(button.querySelector('.photo-card-loading')).toBeNull();
    expect(button.querySelector('.photo-card-unavailable')?.textContent)
      .toContain('Miniatura indisponível');
    expect(button.getAttribute('aria-label')).toContain('Miniatura indisponível');
    expect(button.type).toBe('button');

    image.dispatchEvent(new Event('load'));
    fixture.detectChanges();
    expect(button.querySelector('.photo-card-unavailable')).toBeNull();
    expect(button.querySelector('.photo-card-loading')).toBeNull();
  });

  it('não reutiliza erro de thumbnail ao trocar de foto e mantém outras variantes', () => {
    fixture.componentRef.setInput('variant', 'profile');
    fixture.detectChanges();
    const original = fixture.nativeElement.querySelector('img.photo') as HTMLImageElement;
    original.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.photo-card-unavailable')).not.toBeNull();

    fixture.componentRef.setInput('photo', {
      ...photo,
      id: 'photo-2',
      url: 'https://example.test/photo-2.jpg',
    });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.photo-card-unavailable')).toBeNull();
    expect(fixture.nativeElement.querySelector('.photo-card-loading')).not.toBeNull();

    fixture.componentRef.setInput('variant', 'latest');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.photo-card-loading')).toBeNull();
    expect(fixture.nativeElement.querySelector('.photo-card-unavailable')).toBeNull();
  });

  it('mantém ações disponíveis mesmo quando os contadores começam zerados', () => {
    fixture.componentRef.setInput('photo', {
      ...photo,
      reactionsCount: 0,
      commentsCount: 0,
    });
    fixture.detectChanges();

    const footer = fixture.debugElement.query(By.css('.feed-card-footer'));
    const actions = fixture.debugElement.queryAll(
      By.css('app-public-media-engagement-actions button')
    );

    expect(footer).toBeTruthy();
    expect(actions).toHaveLength(2);
    expect(actions[0].nativeElement.textContent).toContain('0');
    expect(actions[1].nativeElement.textContent).toContain('0');
    expect(fixture.debugElement.query(By.css('.meta-sponsored'))).toBeNull();
  });

  it('preserva o comportamento legado quando ações não são habilitadas', () => {
    fixture.componentRef.setInput('engagementActions', false);
    fixture.componentRef.setInput('photo', {
      ...photo,
      reactionsCount: 0,
      commentsCount: 0,
    });
    fixture.detectChanges();

    expect(
      fixture.debugElement.query(By.css('app-public-media-engagement-actions'))
    ).toBeNull();
    expect(fixture.debugElement.query(By.css('.feed-card-footer'))).toBeNull();
  });

  it('usa a superfície compartilhada e exibe visualizações apenas quando informadas', () => {
    expect(fixture.debugElement.query(By.css('.publication-card--feed'))).toBeTruthy();
    expect(fixture.debugElement.query(By.css('.publication-card__views'))).toBeNull();

    fixture.componentRef.setInput('photo', { ...photo, viewsCount: 0 });
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.css('.publication-card__views')).nativeElement.textContent.trim()).toBe('0');

    fixture.componentRef.setInput('photo', { ...photo, viewsCount: 42 });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Visualizações: 42');

    fixture.componentRef.setInput('variant', 'profile');
    fixture.detectChanges();
    expect(fixture.debugElement.query(By.css('.publication-card--feed'))).toBeNull();
    expect(fixture.debugElement.query(By.css('.publication-card__views'))).toBeNull();
  });

  it('mantém a mídia como botão acessível para abrir o visualizador', () => {
    const mediaButton = fixture.debugElement.query(
      By.css('.photo-card-link--feed')
    ).nativeElement as HTMLButtonElement;

    expect(mediaButton.type).toBe('button');
    expect(mediaButton.getAttribute('aria-label')).toContain('Pessoa teste');
  });

  it('emite preview ao abrir a publicação', () => {
    const previewSpy = vi.fn();
    fixture.componentInstance.preview.subscribe(previewSpy);

    fixture.debugElement
      .query(By.css('.photo-card-link--feed'))
      .triggerEventHandler('click', null);

    expect(previewSpy).toHaveBeenCalledTimes(1);
  });

  it('propaga o pedido de comentários para o container abrir o viewer canônico', () => {
    const commentsSpy = vi.fn();
    fixture.componentInstance.commentsRequested.subscribe(commentsSpy);

    fixture.debugElement
      .queryAll(By.css('app-public-media-engagement-actions button'))[1]
      .triggerEventHandler('click', null);

    expect(commentsSpy).toHaveBeenCalledTimes(1);
  });
});
