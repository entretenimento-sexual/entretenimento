import { TestBed } from '@angular/core/testing';
import { Auth } from '@angular/fire/auth';
import { Firestore } from '@angular/fire/firestore';
import { Functions } from '@angular/fire/functions';
import { Storage } from '@angular/fire/storage';
import { BehaviorSubject, Subject, filter, merge, take } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AuthSessionService } from 'src/app/core/services/autentication/auth/auth-session.service';
import { MediaApplicationErrorService } from './media-application-error.service';
import { PrivacyDebugLoggerService } from 'src/app/core/services/privacy/privacy-debug-logger.service';
import {
  IPreparedVideoMetadata,
  VideoMetadataPreparationService,
} from './video-metadata-preparation.service';
import { VideoUploadFlowService } from './video-upload-flow.service';

describe('VideoUploadFlowService / lifecycle', () => {
  it('encerra upload quando a sessão muda de A para B durante preparação', () => {
    const uid$ = new BehaviorSubject<string | null>('owner-a');
    const metadata$ = new Subject<IPreparedVideoMetadata>();
    const origin = Object.freeze({});
    const mediaError = {
      reportSilently: vi.fn(),
      captureSessionOrigin: () => origin,
      isCurrentSessionOrigin: () => uid$.value === 'owner-a',
      observeSessionOriginRevocation$: () => uid$.pipe(filter(uid => uid !== 'owner-a'), take(1)),
    };
    const complete = vi.fn();
    const next = vi.fn();
    const error = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        VideoUploadFlowService,
        {
          provide: Auth,
          useValue: {
            currentUser: { uid: 'owner-a' },
          },
        },
        {
          provide: AuthSessionService,
          useValue: {
            uid$: uid$.asObservable(),
          },
        },
        {
          provide: Firestore,
          useValue: {},
        },
        {
          provide: Functions,
          useValue: {},
        },
        {
          provide: Storage,
          useValue: {},
        },
        {
          provide: VideoMetadataPreparationService,
          useValue: {
            prepare$: vi.fn(() => metadata$.asObservable()),
          },
        },
        {
          provide: MediaApplicationErrorService,
          useValue: mediaError,
        },
        {
          provide: PrivacyDebugLoggerService,
          useValue: { log: vi.fn() },
        },
      ],
    });

    const service = TestBed.inject(VideoUploadFlowService);
    const file = new File(['video'], 'video.mp4', { type: 'video/mp4' });

    const subscription = service.uploadPrivateVideo$({
      ownerUid: 'owner-a',
      file,
      visibility: 'PUBLIC',
      publication: {
        title: null,
        description: null,
        reactionsEnabled: true,
        commentsEnabled: true,
        ratingsEnabled: true,
      },
    }).subscribe({ next, error, complete });

    expect(next).toHaveBeenCalledWith({
      type: 'progress',
      phase: 'preparing',
      progress: 2,
    });

    uid$.next('owner-b');

    expect(complete).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    expect(subscription.closed).toBe(true);

    metadata$.next({
      durationMs: 10_000,
      widthPixels: 1280,
      heightPixels: 720,
      posterBlob: null,
      posterMimeType: null,
      playbackReady: true,
    });
    metadata$.complete();

    expect(
      next.mock.calls.some(([event]) => event?.type === 'success')
    ).toBe(false);
    expect(mediaError.reportSilently).not.toHaveBeenCalled();
  });

  it('revoga a preparação sob o mesmo UID e impede admissão bloqueada', async () => {
    const metadata$ = new Subject<IPreparedVideoMetadata>();
    const revoked$ = new Subject<void>();
    const uid$ = new BehaviorSubject<string | null>('owner-a');
    const origin = Object.freeze({});
    let valid = true;
    const prepare$ = vi.fn(() => metadata$.asObservable());
    const reportSilently = vi.fn();
    const mediaError = {
      reportSilently,
      captureSessionOrigin: () => valid ? origin : null,
      isCurrentSessionOrigin: (candidate: object | null) => valid && candidate === origin,
      observeSessionOriginRevocation$: () => merge(revoked$, uid$.pipe(filter(uid => uid !== 'owner-a'))).pipe(take(1)),
    };
    TestBed.configureTestingModule({
      providers: [
        VideoUploadFlowService,
        { provide: Auth, useValue: { currentUser: { uid: 'owner-a' } } },
        { provide: AuthSessionService, useValue: { uid$: uid$.asObservable() } },
        { provide: Firestore, useValue: {} },
        { provide: Functions, useValue: {} },
        { provide: Storage, useValue: {} },
        { provide: VideoMetadataPreparationService, useValue: { prepare$ } },
        { provide: MediaApplicationErrorService, useValue: mediaError },
        { provide: PrivacyDebugLoggerService, useValue: { log: vi.fn() } },
      ],
    });
    const service = TestBed.inject(VideoUploadFlowService);
    const command = {
      ownerUid: 'owner-a',
      file: new File(['video'], 'video.mp4', { type: 'video/mp4' }),
      visibility: 'PUBLIC' as const,
      publication: { title: null, description: null, reactionsEnabled: true, commentsEnabled: true, ratingsEnabled: true },
    };
    const next = vi.fn(), complete = vi.fn(), error = vi.fn();
    const subscription = service.uploadPrivateVideo$(command).subscribe({ next, complete, error });
    expect(prepare$).toHaveBeenCalledTimes(1);
    valid = false;
    revoked$.next();
    await Promise.resolve();
    expect(uid$.value).toBe('owner-a');
    expect(subscription.closed).toBe(true);
    expect(complete).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(1);
    expect(reportSilently).not.toHaveBeenCalled();
    service.uploadPrivateVideo$(command).subscribe({ error });
    expect(error).toHaveBeenCalledTimes(1);
    expect(prepare$).toHaveBeenCalledTimes(1);
    expect(reportSilently).toHaveBeenCalledWith(expect.anything(), expect.anything(), undefined, expect.anything(), 'video_upload_failed', null);
  });
});
