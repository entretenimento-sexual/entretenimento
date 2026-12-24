import { TestBed } from '@angular/core/testing';
import { Functions } from '@angular/fire/functions';
import { BehaviorSubject, firstValueFrom, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthSessionService } from '@core/services/autentication/auth/auth-session.service';
import { FirestoreContextService } from 'src/app/core/services/data-handling/firestore/core/firestore-context.service';
import { MediaApplicationErrorService } from './media-application-error.service';
import { PublicPhotoAccessService } from './public-photo-access.service';
import { PublicMediaReadBoundaryService } from './public-media-read-boundary.service';
import { PublicVideoAccessService } from './public-video-access.service';
import { PublicMediaOwnerPageQueryService } from './public-media-owner-page-query.service';

describe('PublicMediaOwnerPageQueryService authorized photo reads', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    TestBed.resetTestingModule();
  });

  const request = { ownerUids: ['owner'], pageSize: 12 };
  const cursor = { publishedAt: 100, documentPath: 'users/owner/public_photos/photo' };
  const raw = { items: [], nextCursor: cursor, hasMore: true };

  function setup() {
    const session = {
      currentAuthUser: { uid: 'viewer-a' },
      uid$: new BehaviorSubject<string | null>('viewer-a'),
      terminationVersionSnapshot: 0,
      isTerminatingSnapshot: false,
    };
    // Stub the transport boundary, not the admission or in-flight logic.
    const transport = vi.fn<() => import('rxjs').Observable<typeof raw>>(() => of(raw));
    const hydrate = vi.fn(() => of([]));
    const report = vi.fn();
    const reportSilently = vi.fn<(...args: unknown[]) => void>();
    TestBed.configureTestingModule({ providers: [
      { provide: Functions, useValue: {} },
      { provide: AuthSessionService, useValue: session },
      { provide: FirestoreContextService, useValue: { deferPromise$: transport } },
      { provide: PublicMediaReadBoundaryService, useValue: {} },
      { provide: PublicPhotoAccessService, useValue: { hydratePublicPhotoUrls$: hydrate } },
      { provide: PublicVideoAccessService, useValue: {} },
      { provide: MediaApplicationErrorService, useValue: { report, reportSilently } },
    ] });
    return { service: TestBed.inject(PublicMediaOwnerPageQueryService), session, transport, hydrate, report, reportSilently };
  }

  it('shares simultaneous identical reads but does not cache completed authorization', async () => {
    const { service, transport } = setup();
    const pending = new Subject<typeof raw>();
    transport.mockReturnValueOnce(pending);
    const first = firstValueFrom(service.loadPhotoPage$(request));
    const second = firstValueFrom(service.loadPhotoPage$({ ...request }));
    expect(transport).toHaveBeenCalledTimes(1);
    pending.next(raw);
    pending.complete();
    for (const page of await Promise.all([first, second])) {
      expect(page).toMatchObject({ failed: false, hasMore: true, nextCursor: { ...cursor, kind: 'PHOTO' } });
    }
    await firstValueFrom(service.loadPhotoPage$(request));
    expect(transport).toHaveBeenCalledTimes(2);
  });

  it('preserves failure and cursor during cooldown, isolates viewers and resumes at expiry', async () => {
    const { service, session, transport, hydrate, reportSilently } = setup();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    const error = { code: 'functions/resource-exhausted', details: { retryAfterMs: 5000 } };
    transport.mockReturnValueOnce(throwError(() => error));
    const paged = { ...request, cursor: { ...cursor, kind: 'PHOTO' as const } };
    expect(await firstValueFrom(service.loadPhotoPage$(paged))).toMatchObject({ failed: true, hasMore: true, nextCursor: paged.cursor });
    expect(await firstValueFrom(service.loadPhotoPage$({ ...paged, ownerUids: ['other'] }))).toMatchObject({ failed: true });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(hydrate).not.toHaveBeenCalled();
    expect(reportSilently.mock.calls[0]?.[0]).toBe(error);
    session.currentAuthUser = { uid: 'viewer-b' };
    session.uid$.next('viewer-b');
    expect(await firstValueFrom(service.loadPhotoPage$(paged))).toMatchObject({ failed: false });
    session.currentAuthUser = { uid: 'viewer-a' };
    session.uid$.next('viewer-a');
    clock.mockReturnValue(5099);
    expect(await firstValueFrom(service.loadPhotoPage$(paged))).toMatchObject({ failed: true });
    expect(transport).toHaveBeenCalledTimes(2);
    clock.mockReturnValue(5100);
    expect(await firstValueFrom(service.loadPhotoPage$(paged))).toMatchObject({ failed: false });
    expect(transport).toHaveBeenCalledTimes(3);
  });

  it('does not impose quota cooldown on permission failures', async () => {
    const { service, transport, report } = setup();
    const error = { code: 'functions/permission-denied' };
    transport.mockReturnValueOnce(throwError(() => error));
    expect(await firstValueFrom(service.loadPhotoPage$({ ...request, notifyOnError: true }))).toMatchObject({ failed: true });
    expect(report).toHaveBeenCalledWith(error, expect.objectContaining({ operation: 'loadPhotoPage$' }));
    expect(await firstValueFrom(service.loadPhotoPage$(request))).toMatchObject({ failed: false });
    expect(transport).toHaveBeenCalledTimes(2);
  });
});
