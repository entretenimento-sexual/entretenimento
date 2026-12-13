import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject, of, Subject, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { IPublicVideoItem } from 'src/app/core/interfaces/media/i-public-video-item';
import { IPublicProfileVideoPage, PublicProfileVideoPaginationService } from 'src/app/core/services/media/public-profile-video-pagination.service';
import { OwnProfileVideoPreviewComponent } from './own-profile-video-preview.component';

function video(id: string, visibility: 'PUBLIC' | 'FRIENDS', ownerUid = 'u1'): IPublicVideoItem {
  return { id, ownerUid, visibility, moderationStatus: 'APPROVED', title: id,
    posterUrl: null, url: null } as IPublicVideoItem;
}

function page(items: readonly IPublicVideoItem[] = []): IPublicProfileVideoPage {
  return { items, nextCursor: null, hasMore: false };
}

describe('OwnProfileVideoPreviewComponent', () => {
  let fixture: ComponentFixture<OwnProfileVideoPreviewComponent>;
  let uid: BehaviorSubject<string | null>;
  const loadPage = vi.fn();

  beforeEach(async () => {
    uid = new BehaviorSubject<string | null>('u1');
    loadPage.mockReset();
    loadPage.mockReturnValue(of(page()));
    await TestBed.configureTestingModule({
      imports: [OwnProfileVideoPreviewComponent],
      providers: [
        { provide: AuthSessionService, useValue: { uid$: uid } },
        { provide: PublicProfileVideoPaginationService, useValue: { loadPage$: loadPage } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(OwnProfileVideoPreviewComponent);
    fixture.componentRef.setInput('ownerUid', 'u1');
  });

  async function render(): Promise<HTMLElement> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('reuses one bounded authorized page for both audiences without playback', async () => {
    loadPage.mockReturnValue(of(page([
      video('publicado', 'PUBLIC'), video('amigos', 'FRIENDS'),
      video('amigos', 'FRIENDS'), video('outro', 'PUBLIC', 'u2'),
      video('terceiro', 'PUBLIC'), video('excedente', 'PUBLIC'),
    ])));
    const host = await render();
    expect(loadPage).toHaveBeenCalledTimes(1);
    expect(loadPage).toHaveBeenCalledWith('u1', { pageSize: 3 });
    expect(host.querySelectorAll('[role="listitem"]')).toHaveLength(3);
    expect(host.textContent).toContain('amigos');
    expect(host.textContent).not.toContain('outro');
    expect(host.textContent).not.toContain('excedente');
    expect(host.querySelector('video')).toBeNull();
  });

  it('cancels stale results on session change and denies mismatched owner reads', async () => {
    const pending = new Subject<IPublicProfileVideoPage>();
    loadPage.mockReturnValue(pending);
    await render();
    uid.next('u2');
    pending.next(page([video('antigo', 'PUBLIC')]));
    const host = await render();
    expect(host.textContent).not.toContain('antigo');
    expect(loadPage).toHaveBeenCalledTimes(1);
    fixture.componentRef.setInput('ownerUid', 'u2');
    loadPage.mockReturnValue(of(page([video('atual', 'FRIENDS', 'u2')])));
    expect((await render()).textContent).toContain('atual');
  });

  it('renders a compact empty state without suggesting a separate gallery', async () => {
    const host = await render();
    expect(host.textContent).toContain('Nenhum vídeo publicado para exibição.');
    expect(host.querySelector('[role="list"]')).toBeNull();
  });

  it('renders an actionable error and retries without reporting a duplicate notification', async () => {
    loadPage.mockReturnValueOnce(throwError(() => new Error('offline')));
    const host = await render();
    expect(host.textContent).toContain('Não foi possível carregar os vídeos');
    loadPage.mockReturnValue(of(page([video('recuperado', 'PUBLIC')])));
    fixture.componentInstance.retry();
    expect((await render()).textContent).toContain('recuperado');
    expect(loadPage).toHaveBeenCalledTimes(2);
  });
});
