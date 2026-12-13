import { BehaviorSubject, Subject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import type { User } from 'firebase/auth';
import type { IPublicPhotoItem } from 'src/app/core/interfaces/media/i-public-photo-item';
import type { IPublicVideoItem } from 'src/app/core/interfaces/media/i-public-video-item';
import type { IPublicMediaOwnerPage, IPublicMediaOwnerCursor } from 'src/app/core/interfaces/media/i-public-media-owner-page';
import type { PublicMediaOwnerPageQueryService } from 'src/app/core/services/media/public-media-owner-page-query.service';
import type { PublicProfileVisibilityService } from 'src/app/core/services/discovery/public-profile-visibility.service';
import type { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import type { MediaApplicationErrorService } from 'src/app/core/services/media/media-application-error.service';
import { VisitedProfileTimelineFacade, type VisitedProfileTimelineScope, type VisitedProfileTimelineState } from './visited-profile-timeline.facade';

function photo(id: string, publishedAt: number, visibility = 'PUBLIC'): IPublicPhotoItem {
  return { id, ownerUid: 'owner', mediaType: 'PHOTO', publishedAt, visibility } as IPublicPhotoItem;
}
function video(id: string, publishedAt: number): IPublicVideoItem {
  return { id, ownerUid: 'owner', mediaType: 'VIDEO', publishedAt, visibility: 'PUBLIC' } as IPublicVideoItem;
}
function page<T>(items: readonly T[], cursor: IPublicMediaOwnerCursor | null = null, failed = false): IPublicMediaOwnerPage<T> {
  return { items, nextCursor: cursor, hasMore: !!cursor, failed, loadedAt: 0 };
}
function cursor(id: string, publishedAt: number): IPublicMediaOwnerCursor {
  return { kind: 'PHOTO', publishedAt, documentPath: 'public_profiles/owner/public_photos/' + id };
}
function setup() {
  const viewer = { uid: 'viewer', emailVerified: true } as User;
  const auth = new BehaviorSubject<User | null>(viewer);
  const scope = new BehaviorSubject<VisitedProfileTimelineScope | null>({
    viewer, ownerUid: 'owner', statusVerified: true, blockedByViewer: false, isFriend: true,
  });
  const index = new BehaviorSubject({ available: true, mediaRevision: 1 });
  const loadPhotoPage$ = vi.fn<PublicMediaOwnerPageQueryService['loadPhotoPage$']>().mockReturnValue(of(page([])));
  const loadVideoPage$ = vi.fn<PublicMediaOwnerPageQueryService['loadVideoPage$']>().mockReturnValue(of(page([])));
  const report = vi.fn();
  const facade = new VisitedProfileTimelineFacade(
    { loadPhotoPage$, loadVideoPage$ } as unknown as PublicMediaOwnerPageQueryService,
    { watchMediaIndex$: () => index } as unknown as PublicProfileVisibilityService,
    { authUser$: auth } as unknown as AuthSessionService,
    { report } as unknown as MediaApplicationErrorService
  );
  const values: VisitedProfileTimelineState[] = [];
  const subscribe = () => facade.observe$(scope).subscribe(value => values.push(value));
  const last = () => values.at(-1)!;
  return { facade, auth, scope, index, loadPhotoPage$, loadVideoPage$, report, subscribe, last };
}

describe('VisitedProfileTimelineFacade', () => {
  it('intercala cronologicamente páginas independentes e preserva buffers sem reler vídeos', () => {
    const s = setup();
    s.loadPhotoPage$.mockReturnValueOnce(of(page([photo('p9', 9), photo('p7', 7), photo('p5', 5), photo('p3', 3)], cursor('p3', 3))))
      .mockReturnValueOnce(of(page([photo('p1', 1)])));
    s.loadVideoPage$.mockReturnValueOnce(of(page([video('v10', 10), video('v8', 8), video('v6', 6), video('v4', 4), video('v2', 2)])));
    const sub = s.subscribe();
    expect(s.last().items.map(i => i.id)).toEqual(['v10', 'p9', 'v8', 'p7', 'v6', 'p5']);
    expect(s.last().hasMore).toBe(true);
    s.facade.loadMore();
    expect(s.last().items.map(i => i.id)).toEqual(['v10', 'p9', 'v8', 'p7', 'v6', 'p5', 'v4', 'p3', 'v2', 'p1']);
    expect(s.loadPhotoPage$).toHaveBeenNthCalledWith(2, { ownerUids: ['owner'], pageSize: 6, cursor: cursor('p3', 3) });
    expect(s.loadVideoPage$).toHaveBeenCalledTimes(1);
    expect(s.last().hasMore).toBe(false);
    sub.unsubscribe();
  });

  it('não ultrapassa a fonte ainda desconhecida depois de páginas vazias e limita leituras', () => {
    const s = setup();
    for (let i = 10; i > 6; i--) s.loadPhotoPage$.mockReturnValueOnce(of(page([], cursor('p' + i, i))));
    s.loadPhotoPage$.mockReturnValueOnce(of(page([photo('p5', 5)])));
    s.loadVideoPage$.mockReturnValueOnce(of(page([video('v4', 4)])));
    const sub = s.subscribe();
    expect(s.loadPhotoPage$).toHaveBeenCalledTimes(4);
    expect(s.last().items).toEqual([]);
    expect(s.last().hasMore).toBe(true);
    s.facade.loadMore();
    expect(s.last().items.map(i => i.id)).toEqual(['p5', 'v4']);
    sub.unsubscribe();
  });

  it('cancela leitura obsoleta e não duplica requisição durante carregamento', () => {
    const s = setup();
    const pending = new Subject<IPublicMediaOwnerPage<IPublicPhotoItem>>();
    s.loadPhotoPage$.mockReturnValueOnce(pending);
    const sub = s.subscribe();
    s.facade.loadMore();
    expect(s.loadPhotoPage$).toHaveBeenCalledTimes(1);
    s.auth.next({ uid: 'viewer', emailVerified: true } as User);
    expect(s.last().status).toBe('unavailable');
    pending.next(page([photo('stale', 1)]));
    expect(s.last().items).toEqual([]);
    expect(s.loadVideoPage$).not.toHaveBeenCalled();
    sub.unsubscribe();
  });

  it('reinicia na revisão e descarta fotos FRIENDS quando a amizade termina', () => {
    const s = setup();
    s.loadPhotoPage$.mockReturnValue(of(page([photo('private', 2, 'FRIENDS'), photo('public', 1)])));
    const sub = s.subscribe();
    expect(s.last().items.map(i => i.id)).toEqual(['private', 'public']);
    s.scope.next({ ...s.scope.value!, isFriend: false });
    expect(s.last().items.map(i => i.id)).toEqual(['public']);
    s.index.next({ available: true, mediaRevision: 2 });
    expect(s.loadPhotoPage$).toHaveBeenCalledTimes(3);
    s.index.next({ available: false, mediaRevision: 2 });
    expect(s.last().items).toEqual([]);
    expect(s.last().status).toBe('unavailable');
    sub.unsubscribe();
  });

  it('distingue IDs iguais por tipo e deduplica itens da mesma fonte', () => {
    const s = setup();
    s.loadPhotoPage$.mockReturnValue(of(page([photo('same', 1), photo('same', 1)])));
    s.loadVideoPage$.mockReturnValue(of(page([video('same', 1)])));
    const sub = s.subscribe();
    expect(s.last().items.map(i => i.mediaType)).toEqual(['VIDEO', 'PHOTO']);
    sub.unsubscribe();
  });

  it('descarta conteúdo em erro e permite retry desde a primeira página', () => {
    const s = setup();
    s.loadPhotoPage$.mockReturnValueOnce(of(page([photo('old', 5)])));
    s.loadVideoPage$.mockReturnValueOnce(of(page([], null, true)));
    const sub = s.subscribe();
    expect(s.last()).toEqual({ status: 'error', items: [], hasMore: true });
    s.loadPhotoPage$.mockReturnValueOnce(of(page([photo('new', 6)])));
    s.facade.retry();
    expect(s.last().items.map(i => i.id)).toEqual(['new']);
    expect(s.loadPhotoPage$).toHaveBeenLastCalledWith({ ownerUids: ['owner'], pageSize: 6, cursor: null });
    sub.unsubscribe();
  });

  it('rejeita cursor sem progresso e não consulta continuamente', () => {
    const s = setup();
    s.loadPhotoPage$.mockReturnValue(of(page([], cursor('p', 1))));
    const sub = s.subscribe();
    expect(s.last().status).toBe('error');
    expect(s.loadPhotoPage$).toHaveBeenCalledTimes(2);
    expect(s.report).toHaveBeenCalledTimes(1);
    sub.unsubscribe();
  });
});
