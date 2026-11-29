import { TestBed } from '@angular/core/testing';
import { BehaviorSubject, firstValueFrom } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AuthSessionService } from '../autentication/auth/auth-session.service';
import type { User } from 'firebase/auth';
import { VideoEditorSessionService } from './video-editor-session.service';

function harness(operational = false) {
  const uid$ = new BehaviorSubject<string | null>('owner-a');
  const user$ = new BehaviorSubject<User | null>({ uid: 'owner-a' } as User);
  const auth = {
    uid$: uid$.asObservable(),
    authUser$: operational ? user$.asObservable() : undefined,
    get currentAuthUser() { return user$.value; },
    terminationVersionSnapshot: 0,
    isTerminatingSnapshot: false,
  };
  TestBed.configureTestingModule({
    providers: [
      VideoEditorSessionService,
      { provide: AuthSessionService, useValue: auth },
    ],
  });
  return { session: TestBed.inject(VideoEditorSessionService), uid$, auth, user$ };
}

describe('VideoEditorSessionService / isolamento de rascunhos', () => {
  afterEach(() => vi.useRealTimers());

  it('libera File, poster Blob e timer em logout sem depender do launcher', async () => {
    vi.useFakeTimers();
    const { session, uid$ } = harness();
    const file = new File(['video-a'], 'video-a.mp4', { type: 'video/mp4' });
    const poster = new Blob(['poster-a'], { type: 'image/jpeg' });

    session.setDraft(file, 'owner-a', 'profile-videos');
    session.updatePoster(poster, 'owner-a');
    expect(session.peekDraft('owner-a')).toMatchObject({ file, posterBlob: poster });

    uid$.next(null);
    expect(session.peekDraft()).toBeNull();
    expect(session.lastTeardownReason).toBe('auth-changed');
    expect(await firstValueFrom(session.posterBlob$)).toBeNull();
    expect(await firstValueFrom(session.state$)).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('não permite que callbacks de A reconstituam draft sob B, inclusive após A→B→A', () => {
    const { session, uid$ } = harness();
    session.setDraft(new File(['a'], 'a.mp4'), 'owner-a');
    uid$.next('owner-b');
    expect(() => session.setDraft(new File(['old'], 'old.mp4'), 'owner-a')).toThrow('Sua sessão');
    expect(session.peekDraft()).toBeNull();

    session.setDraft(new File(['b'], 'b.mp4'), 'owner-b');
    uid$.next('owner-a');
    expect(session.peekDraft()).toBeNull();
    expect(() => session.updatePoster(new Blob(['late-a']), 'owner-b')).toThrow('Sua sessão');
    expect(session.peekDraft()).toBeNull();
  });

  it('revoga File, Blob, estado e timer quando outra identidade assume o mesmo UID', async () => {
    vi.useFakeTimers();
    const { session, user$ } = harness(true);
    session.setDraft(new File(['a'], 'a.mp4'), 'owner-a');
    session.updatePoster(new Blob(['poster']), 'owner-a');
    user$.next(user$.value);
    expect(session.peekDraft()?.posterBlob).not.toBeNull();
    user$.next({ uid: 'owner-a' } as User);
    expect(await firstValueFrom(session.draft$)).toBeNull();
    expect(await firstValueFrom(session.posterBlob$)).toBeNull();
    expect(await firstValueFrom(session.state$)).toBeNull();
    expect(session.lastTeardownReason).toBe('auth-changed');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('nega admissão e leitura quando a versão de encerramento muda sem nova emissão', () => {
    const { session, auth, user$ } = harness(true);
    session.setDraft(new File(['a'], 'a.mp4'), 'owner-a');
    auth.terminationVersionSnapshot++;
    expect(session.peekDraft()).toBeNull();
    expect(() => session.setDraft(new File(['b'], 'b.mp4'), 'owner-a')).toThrow('Sua sessão');
    user$.next(user$.value);
    session.setDraft(new File(['new'], 'new.mp4'), 'owner-a');
    expect(session.peekDraft()?.ownerUid).toBe('owner-a');
    session.clearDraft();
  });

  it('termination invalida o draft mesmo antes do signOut técnico', () => {
    const { session, auth } = harness();
    session.setDraft(new File(['a'], 'a.mp4'), 'owner-a');
    auth.isTerminatingSnapshot = true;

    expect(session.peekDraft()).toBeNull();
    expect(session.lastTeardownReason).toBe('auth-changed');
    expect(() => session.setDraft(new File(['a'], 'a.mp4'), 'owner-a')).toThrow('Sua sessão');
  });
});
