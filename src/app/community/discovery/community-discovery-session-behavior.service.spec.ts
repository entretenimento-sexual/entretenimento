import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router } from '@angular/router';
import { BehaviorSubject, firstValueFrom, Subject, take, map } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NotificationSessionLifecycleService } from 'src/app/core/services/error-handler/notification-session-lifecycle.service';
import { CommunityDiscoverySessionBehaviorService } from './community-discovery-session-behavior.service';

describe('CommunityDiscoverySessionBehaviorService', () => {
  afterEach(() => {
    TestBed.resetTestingModule();
    vi.useRealTimers();
  });

  function harness(initialUid: string | null = 'user-a') {
    const uidSubject = new BehaviorSubject<string | null>(initialUid);
    const authUser$ = new BehaviorSubject(initialUid ? { uid: initialUid } : null);
    uidSubject.pipe(map(uid => uid ? { uid } : null)).subscribe(authUser$);
    const events = new Subject<NavigationEnd>();
    let navigationId = 0;

    TestBed.configureTestingModule({
      providers: [
        { provide: Router, useValue: { url: '/', events } },
        {
          provide: NotificationSessionLifecycleService,
          useValue: {
            observeOperationalUser$: () => authUser$.asObservable(),
          },
        },
      ],
    });

    return {
      behavior: TestBed.inject(CommunityDiscoverySessionBehaviorService),
      uidSubject,
      replaceSession: () => authUser$.next(uidSubject.value ? { uid: uidSubject.value } : null),
      revoke: () => authUser$.next(null),
      navigate: (id: string) => {
        const url = `/dashboard/comunidades/${id}`;
        events.next(new NavigationEnd(++navigationId, url, url));
      },
    };
  }

  it('deduplica aberturas próximas e mantém o estado somente na sessão', async () => {
    const { behavior } = harness();

    behavior.recordMeaningfulOpen('community-a', 1_000_000);
    behavior.recordMeaningfulOpen('community-a', 1_001_000);
    behavior.recordMeaningfulOpen('community-a', 1_301_000);

    const state = await firstValueFrom(behavior.state$.pipe(take(1)));
    expect(state.signals['community-a']?.meaningfulOpenCount).toBe(2);
  });

  it('reflete membership ativa sem inferir tags ou preferências', async () => {
    const { behavior } = harness();

    behavior.setMembershipActive('community-a', true);
    let state = await firstValueFrom(behavior.state$.pipe(take(1)));
    expect(state.signals['community-a']?.memberActive).toBe(true);

    behavior.setMembershipActive('community-a', false);
    state = await firstValueFrom(behavior.state$.pipe(take(1)));
    expect(state.signals['community-a']?.memberActive).toBe(false);
  });

  it('oculta e restaura uma Comunidade de forma reversível', async () => {
    const { behavior } = harness();

    behavior.hideCommunity('community-a');
    let state = await firstValueFrom(behavior.state$.pipe(take(1)));
    expect(state.hiddenCommunityIds).toEqual(['community-a']);

    behavior.restoreCommunity('community-a');
    state = await firstValueFrom(behavior.state$.pipe(take(1)));
    expect(state.hiddenCommunityIds).toEqual([]);
  });

  it('limpa sinais e ocultações imediatamente quando a sessão cai', async () => {
    const { behavior, uidSubject } = harness('user-a');

    behavior.recordMeaningfulOpen('community-a', 1_000_000);
    behavior.setMembershipActive('community-a', true);
    behavior.hideCommunity('community-b');

    uidSubject.next(null);

    const state = await firstValueFrom(behavior.state$.pipe(take(1)));
    expect(state.hiddenCommunityIds).toEqual([]);
    expect(state.signals).toEqual({});
  });

  it('cancela a abertura pendente ao perder a sessão', async () => {
    vi.useFakeTimers();
    const { behavior, uidSubject, navigate } = harness();
    navigate('community-a');
    await vi.advanceTimersByTimeAsync(2000);
    uidSubject.next(null);
    await vi.advanceTimersByTimeAsync(5000);
    expect((await firstValueFrom(behavior.state$)).signals).toEqual({});
  });

  it('não atribui a rota de A a B e aceita nova navegação de B para a mesma comunidade', async () => {
    vi.useFakeTimers();
    const { behavior, uidSubject, navigate } = harness();
    navigate('community-a');
    await vi.advanceTimersByTimeAsync(2000);
    uidSubject.next('user-b');
    await vi.advanceTimersByTimeAsync(5000);
    expect((await firstValueFrom(behavior.state$)).signals).toEqual({});

    navigate('community-a');
    await vi.advanceTimersByTimeAsync(3999);
    expect((await firstValueFrom(behavior.state$)).signals).toEqual({});
    await vi.advanceTimersByTimeAsync(1);
    expect((await firstValueFrom(behavior.state$)).signals['community-a']?.meaningfulOpenCount).toBe(1);
  });

  it('não restaura o temporizador anterior após logout e novo login do mesmo UID', async () => {
    vi.useFakeTimers();
    const { behavior, uidSubject, navigate } = harness();
    navigate('community-a');
    await vi.advanceTimersByTimeAsync(1000);
    uidSubject.next(null);
    navigate('community-b');
    uidSubject.next('user-a');
    await vi.advanceTimersByTimeAsync(5000);
    expect((await firstValueFrom(behavior.state$)).signals).toEqual({});
    navigate('community-b');
    await vi.advanceTimersByTimeAsync(4000);
    expect((await firstValueFrom(behavior.state$)).signals['community-b']?.meaningfulOpenCount).toBe(1);
  });

  it('não deixa estado comportamental atravessar troca direta de UID', async () => {
    const { behavior, uidSubject } = harness('user-a');

    behavior.recordMeaningfulOpen('community-a', 1_000_000);
    behavior.hideCommunity('community-b');

    uidSubject.next('user-b');

    const state = await firstValueFrom(behavior.state$.pipe(take(1)));
    expect(state.hiddenCommunityIds).toEqual([]);
    expect(state.signals).toEqual({});
  });
  it('limpa sinais e cancela o temporizador na substituição direta do mesmo UID', async () => {
    vi.useFakeTimers();
    const { behavior, replaceSession, navigate } = harness();
    behavior.hideCommunity('old');
    behavior.setMembershipActive('old', true);
    navigate('community-a');
    await vi.advanceTimersByTimeAsync(1000);
    replaceSession();
    await vi.advanceTimersByTimeAsync(5000);
    expect(await firstValueFrom(behavior.state$)).toEqual({ signals: {}, hiddenCommunityIds: [] });
    navigate('community-a');
    await vi.advanceTimersByTimeAsync(4000);
    expect((await firstValueFrom(behavior.state$)).signals['community-a']?.meaningfulOpenCount).toBe(1);
  });
  it('não contabiliza navegação nem mutações locais durante revogação operacional', async () => {
    vi.useFakeTimers();
    const { behavior, revoke, replaceSession, navigate, uidSubject } = harness();
    behavior.hideCommunity('old');
    navigate('community-a');
    await vi.advanceTimersByTimeAsync(1000);
    revoke();
    expect(uidSubject.value).toBe('user-a');
    behavior.hideCommunity('blocked');
    behavior.recordMeaningfulOpen('blocked');
    behavior.setMembershipActive('blocked', true);
    navigate('blocked');
    await vi.advanceTimersByTimeAsync(5000);
    expect(await firstValueFrom(behavior.state$)).toEqual({ signals: {}, hiddenCommunityIds: [] });
    replaceSession();
    await vi.advanceTimersByTimeAsync(5000);
    expect((await firstValueFrom(behavior.state$)).signals).toEqual({});
  });
});
