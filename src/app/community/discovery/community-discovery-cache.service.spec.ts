import { TestBed } from '@angular/core/testing';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { NotificationSessionLifecycleService } from 'src/app/core/services/error-handler/notification-session-lifecycle.service';
import { CommunityDiscoveryCacheService } from './community-discovery-cache.service';
import type { CommunityDiscoveryCacheContext } from './community-discovery-cache.model';

describe('CommunityDiscoveryCacheService / origem operacional', () => {
  it('não lê nem modifica o cache com origem revogada, inclusive após restauração do mesmo UID', () => {
    let active = true;
    let token = {};
    const dispatch = vi.fn();
    const select = vi.fn(() => of({ items: [], nextCursor: null, lastLoadedAt: Date.now() }));
    TestBed.configureTestingModule({ providers: [
      { provide: Store, useValue: { dispatch, select } },
      { provide: NotificationSessionLifecycleService, useValue: {
        captureSessionOrigin: () => active ? token : null,
        isCurrentOrigin: (origin: object | null) => active && origin === token,
        getOperationalUidSnapshot: () => active ? 'viewer-a' : null,
      } },
    ] });
    const service = TestBed.inject(CommunityDiscoveryCacheService);
    const lifecycle = TestBed.inject(NotificationSessionLifecycleService);
    const context: CommunityDiscoveryCacheContext = { sourceType: 'community', discoveryMode: 'explore', tagId: null, pageSize: 24 };
    const old = lifecycle.captureSessionOrigin();
    const page = { items: [], nextCursor: null, generatedAt: 1 };
    const values: unknown[] = [];
    service.readSnapshot$(context, old).subscribe(value => values.push(value));
    expect(select).toHaveBeenCalledTimes(1);
    active = false;
    service.readSnapshot$(context, old).subscribe(value => values.push(value));
    service.rememberPage(context, page, false, old);
    service.removeCurrentViewerMineCommunity('old', old);
    service.invalidateCurrentViewer({}, old);
    expect(dispatch).not.toHaveBeenCalled();
    active = true;
    token = {};
    service.readSnapshot$(context, old).subscribe(value => values.push(value));
    service.rememberPage(context, page, false, old);
    expect(values.slice(1)).toEqual([null, null]);
    expect(select).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
    service.rememberPage(context, page, false);
    expect(dispatch).toHaveBeenCalledTimes(1);
  });
});
