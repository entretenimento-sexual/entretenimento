import { TestBed } from '@angular/core/testing';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { BehaviorSubject, Subject, filter, firstValueFrom, take } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AuthSessionService } from '../autentication/auth/auth-session.service';
import { MediaApplicationErrorService } from '../media/media-application-error.service';
import { PhotoEditorLauncherService } from './photo-editor-launcher.service';
import { PhotoEditorSessionService } from './photo-editor-session.service';

describe('PhotoEditorLauncherService / fim de sessão durante modal', () => {
  it('fecha modal ativo e descarta resultado após logout', async () => {
    const uid$ = new BehaviorSubject<string | null>('owner-a');
    const dismiss = vi.fn();
    const open = vi.fn(() => ({
      result: new Promise<unknown>(() => {}),
      dismiss,
    }));
    const session = {
      setCreateDraft: vi.fn(),
      clearDraft: vi.fn(),
    };
    const report = vi.fn();
    const origin = Object.freeze({});
    const mediaError = {
      report,
      captureSessionOrigin: () => origin,
      isCurrentSessionOrigin: () => uid$.value === 'owner-a',
      observeSessionOriginRevocation$: () => uid$.pipe(filter(uid => uid !== 'owner-a'), take(1)),
    };
    TestBed.configureTestingModule({
      providers: [
        PhotoEditorLauncherService,
        { provide: AuthSessionService, useValue: { uid$: uid$.asObservable() } },
        { provide: NgbModal, useValue: { open } },
        { provide: PhotoEditorSessionService, useValue: session },
        { provide: MediaApplicationErrorService, useValue: mediaError },
      ],
    });
    const launcher = TestBed.inject(PhotoEditorLauncherService);
    const resultPromise = firstValueFrom(
      launcher.editFile$(new File(['photo'], 'a.jpg', { type: 'image/jpeg' }))
    );
    await vi.waitFor(() => expect(open).toHaveBeenCalledOnce());
    uid$.next(null);

    await expect(resultPromise).resolves.toBeNull();
    expect(dismiss).toHaveBeenCalledWith('auth-changed');
    expect(session.clearDraft).toHaveBeenCalled();
    expect(report).not.toHaveBeenCalled();
  });

  it('revoga modal com mesmo UID e rejeita resultado tardio sem afetar nova abertura', async () => {
    const uid$ = new BehaviorSubject<string | null>('owner-a');
    const revocation = new Subject<void>();
    let currentOrigin = Object.freeze({});
    const previousOrigin = currentOrigin;
    let resolveOld!: (value: unknown) => void;
    let resolveNew!: (value: unknown) => void;
    const dismiss = vi.fn();
    const open = vi.fn()
      .mockReturnValueOnce({ result: new Promise(resolve => { resolveOld = resolve; }), dismiss })
      .mockReturnValueOnce({ result: new Promise(resolve => { resolveNew = resolve; }), dismiss });
    const session = { setCreateDraft: vi.fn(), clearDraft: vi.fn() };
    const report = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        PhotoEditorLauncherService,
        { provide: AuthSessionService, useValue: { uid$: uid$.asObservable() } },
        { provide: NgbModal, useValue: { open } },
        { provide: PhotoEditorSessionService, useValue: session },
        { provide: MediaApplicationErrorService, useValue: {
          report,
          captureSessionOrigin: () => currentOrigin,
          isCurrentSessionOrigin: (origin: object) => origin === currentOrigin,
          observeSessionOriginRevocation$: () => revocation,
        } },
      ],
    });
    const launcher = TestBed.inject(PhotoEditorLauncherService);
    const file = new File(['old'], 'old.jpg');
    const pending = firstValueFrom(launcher.editFile$(file));
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    await expect(firstValueFrom(launcher.editFile$(new File(['concurrent'], 'c.jpg')))).resolves.toBeNull();
    expect(session.setCreateDraft).toHaveBeenCalledTimes(1);
    currentOrigin = Object.freeze({ generation: 2 });
    expect(currentOrigin).not.toBe(previousOrigin);
    revocation.next();
    await expect(pending).resolves.toBeNull();
    expect(dismiss).toHaveBeenCalledWith('auth-changed');
    const next = firstValueFrom(launcher.editFile$(new File(['new'], 'new.jpg')));
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(2));
    const clears = session.clearDraft.mock.calls.length;
    resolveOld({ reason: 'processSuccess', result: { file } });
    await Promise.resolve();
    expect(session.clearDraft).toHaveBeenCalledTimes(clears);
    resolveNew(null);
    await expect(next).resolves.toBeNull();
    expect(report).not.toHaveBeenCalled();
  });

  it('não admite modal quando a origem operacional está indisponível', async () => {
    const open = vi.fn();
    const session = { setCreateDraft: vi.fn(), clearDraft: vi.fn() };
    const report = vi.fn();
    TestBed.configureTestingModule({
      providers: [
        PhotoEditorLauncherService,
        { provide: AuthSessionService, useValue: { uid$: new BehaviorSubject('owner-a') } },
        { provide: NgbModal, useValue: { open } },
        { provide: PhotoEditorSessionService, useValue: session },
        { provide: MediaApplicationErrorService, useValue: {
          report, captureSessionOrigin: () => null, isCurrentSessionOrigin: () => false,
        } },
      ],
    });
    const launcher = TestBed.inject(PhotoEditorLauncherService);
    await expect(firstValueFrom(launcher.editFile$(new File(['a'], 'a.jpg')))).rejects.toMatchObject({
      reason: 'photo_editor_auth_required',
    });
    expect(open).not.toHaveBeenCalled();
    expect(session.setCreateDraft).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ sessionOrigin: null }));
  });
});
