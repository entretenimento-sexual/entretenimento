import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, Subject, of } from 'rxjs';
import type { User } from 'firebase/auth';
import { describe, expect, it, vi } from 'vitest';

import { NotificationSessionLifecycleService } from 'src/app/core/services/error-handler/notification-session-lifecycle.service';
import { ApplicationErrorService } from 'src/app/core/services/error-handler/application-error.service';
import { CommunityPreviewRepository } from '../data-access/community-preview.repository';
import type { CommunityDiscoveryPage } from '../data-access/community-preview.model';
import { CommunityDiscoveryCacheService } from './community-discovery-cache.service';
import { CommunityDiscoveryDataFacade, type CommunityDiscoveryDataConfig } from './community-discovery-data.facade';

describe('CommunityDiscoveryDataFacade - troca de conta', () => {
  it.each(['viewer-b', 'viewer-a'])('cancela consulta e cards da sessão anterior ao receber %s', (nextUid) => {
    const user$ = new BehaviorSubject<User | null>({ uid: 'viewer-a' } as User);
    const pageA$ = new Subject<CommunityDiscoveryPage>();
    const pageB$ = new Subject<CommunityDiscoveryPage>();
    const rememberPage = vi.fn();
    const invalidateCurrentViewer = vi.fn();
    const getDiscoveryPage$ = vi.fn()
      .mockReturnValueOnce(pageA$.asObservable())
      .mockReturnValueOnce(pageB$.asObservable());

    TestBed.configureTestingModule({
      providers: [
        CommunityDiscoveryDataFacade,
        { provide: NotificationSessionLifecycleService, useValue: { observeOperationalUser$: () => user$.asObservable(), captureSessionOrigin: () => user$.value, isCurrentOrigin: (origin: unknown) => origin === user$.value } },
        { provide: CommunityPreviewRepository, useValue: { getDiscoveryPage$ } },
        {
          provide: CommunityDiscoveryCacheService,
          useValue: { readSnapshot$: vi.fn(() => of(null)), rememberPage, invalidateCurrentViewer },
        },
        { provide: ApplicationErrorService, useValue: { normalize: vi.fn(), report: vi.fn() } },
      ],
    });
    const facade = TestBed.inject(CommunityDiscoveryDataFacade);
    const config: CommunityDiscoveryDataConfig = {
      sourceType: 'venue',
      discoveryMode: 'explore',
      canFilterByTags: false,
      title: 'Locais',
      initialTagId: null,
    };
    const states: Array<{ status: string; items: readonly unknown[] }> = [];
    const sub = facade.connect(config).subscribe((state) => states.push(state));

    expect(getDiscoveryPage$).toHaveBeenCalledTimes(1);
    user$.next({ uid: nextUid } as User);
    expect(invalidateCurrentViewer).toHaveBeenCalledTimes(nextUid === 'viewer-a' ? 1 : 0);
    expect(getDiscoveryPage$).toHaveBeenCalledTimes(2);
    expect(states.at(-1)).toMatchObject({ status: 'loading', items: [] });

    pageA$.next({ items: [{ communityId: 'old-a' } as never], nextCursor: null, generatedAt: 1 });
    pageA$.complete();
    expect(rememberPage).not.toHaveBeenCalled();
    expect(states.at(-1)).toMatchObject({ status: 'loading', items: [] });

    pageB$.next({ items: [{ communityId: 'new-b' } as never], nextCursor: null, generatedAt: 2 });
    pageB$.complete();
    expect(rememberPage).toHaveBeenCalledTimes(1);
    expect(states.at(-1)?.items.map((item) => (item as { communityId: string }).communityId)).toEqual(['new-b']);
    sub.unsubscribe();
  });
  it('limpa cards, impede reload e descarta erros durante bloqueio operacional', () => {
    const user = { uid: 'viewer-a' } as User;
    const operational$ = new BehaviorSubject<User | null>(user);
    let generation = {};
    const pending = new Subject<CommunityDiscoveryPage>();
    const restored = new Subject<CommunityDiscoveryPage>();
    const getDiscoveryPage$ = vi.fn().mockReturnValueOnce(pending).mockReturnValueOnce(restored);
    const rememberPage = vi.fn();
    const report = vi.fn();
    TestBed.configureTestingModule({ providers: [
      CommunityDiscoveryDataFacade,
      { provide: NotificationSessionLifecycleService, useValue: { observeOperationalUser$: () => operational$, captureSessionOrigin: () => operational$.value ? generation : null, isCurrentOrigin: (origin: unknown) => !!operational$.value && origin === generation } },
      { provide: CommunityPreviewRepository, useValue: { getDiscoveryPage$ } },
      { provide: CommunityDiscoveryCacheService, useValue: {
        readSnapshot$: vi.fn(() => of(null)), rememberPage, invalidateCurrentViewer: vi.fn(),
      } },
      { provide: ApplicationErrorService, useValue: { normalize: vi.fn(), report } },
    ] });
    const facade = TestBed.inject(CommunityDiscoveryDataFacade);
    const states: Array<{ status: string; items: readonly unknown[] }> = [];
    const sub = facade.connect({ sourceType: 'venue', discoveryMode: 'explore', canFilterByTags: false, title: 'Locais', initialTagId: null })
      .subscribe(state => states.push(state));
    pending.next({ items: [{ communityId: 'old' } as never], nextCursor: 'cursor', generatedAt: 1 });
    expect(states.at(-1)?.status).toBe('ready');
    operational$.next(null);
    generation = {};
    expect(states.at(-1)).toMatchObject({ status: 'empty', items: [] });
    facade.reload(null);
    facade.loadMore('cursor', null);
    pending.error(new Error('old session'));
    expect(getDiscoveryPage$).toHaveBeenCalledTimes(1);
    expect(report).not.toHaveBeenCalled();
    operational$.next(user);
    expect(getDiscoveryPage$).toHaveBeenCalledTimes(2);
    restored.next({ items: [{ communityId: 'new' } as never], nextCursor: null, generatedAt: 2 });
    expect(states.at(-1)?.items).toEqual([{ communityId: 'new' }]);
    expect(rememberPage).toHaveBeenCalledTimes(2);
    expect(rememberPage.mock.calls[0][3]).not.toBe(rememberPage.mock.calls[1][3]);
    expect(rememberPage.mock.calls[1][3]).toBe(generation);
    sub.unsubscribe();
  });
});
