import { describe, expect, it, vi } from 'vitest';
import { BehaviorSubject, NEVER } from 'rxjs';
import { DirectChatOperationalPairScope } from './direct-chat-operational-pair-scope';
import { DirectChatAvailabilityService } from './direct-chat-availability.service';
import { DirectChatReconciliationCoordinator } from './direct-chat-reconciliation-coordinator';

describe('DirectChatReconciliationCoordinator', () => {
  it('compartilha uma solicitação em andamento entre observadores do mesmo par', async () => {
    const coordinator = new DirectChatReconciliationCoordinator();
    let release!: () => void;
    const request = vi.fn(() => new Promise<void>(resolve => { release = resolve; }));
    const first = coordinator.run('user-a', 'user-b', request);
    const second = coordinator.run('user-a', 'user-b', request);
    expect(first).toBe(second);
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    release();
    await Promise.all([first, second]);
  });

  it('não repete chamadas durante cooldown depois de falha', async () => {
    const coordinator = new DirectChatReconciliationCoordinator();
    const request = vi.fn().mockRejectedValue(new Error('indisponível'));
    await coordinator.run('user-a', 'user-b', request);
    await coordinator.run('user-a', 'user-b', request);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('ignora respostas tardias e não transforma resultado de callable em permissão', async () => {
    const coordinator = new DirectChatReconciliationCoordinator();
    let resolve!: (value: unknown) => void;
    const request = vi.fn(() => new Promise<unknown>(r => { resolve = r; }));
    const pending = coordinator.run('user-a', 'user-b', request);
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    resolve({ data: { reconciled: true } });
    await expect(pending).resolves.toBeUndefined();
  });
});


function fixtureFor(
  authUid$: BehaviorSubject<string | null>,
  canRunChatRealtime$: BehaviorSubject<boolean>,
  projection$: BehaviorSubject<boolean>
) {
  const operationalScope$ = new BehaviorSubject<DirectChatOperationalPairScope | null>(null);
  const replace = (owner: string | null) => {
    if (!owner) { operationalScope$.next(null); return; }
    const scope: DirectChatOperationalPairScope = new DirectChatOperationalPairScope(owner,
      (): boolean => operationalScope$.value === scope, NEVER);
    operationalScope$.next(scope);
  };
  const identity = authUid$.subscribe(replace);
  const observe$ = vi.fn(() => projection$);
  const service = Object.assign(Object.create(DirectChatAvailabilityService.prototype), {
    accessControl: { authUid$, canRunChatRealtime$ }, operationalScope$, observe$,
  }) as DirectChatAvailabilityService;
  return { service, observe$, replace, identity };
}

describe('DirectChatAvailabilityService session-bound entry points', () => {
  it('requires current owner, gate and confirmed pair; revokes and restores without polling', () => {
    const authUid$ = new BehaviorSubject<string | null>('owner');
    const canRunChatRealtime$ = new BehaviorSubject(false);
    const projection$ = new BehaviorSubject(true);
    const { service, observe$, identity } = fixtureFor(authUid$, canRunChatRealtime$, projection$);
    const values: boolean[] = [];
    const sub = DirectChatAvailabilityService.prototype.observeForCurrentUser$
      .call(service, 'peer', 'owner').subscribe(value => values.push(value));
    expect(values.at(-1)).toBe(false);
    expect(observe$).not.toHaveBeenCalled();
    canRunChatRealtime$.next(true);
    expect(observe$).toHaveBeenCalledWith('owner', 'peer');
    expect(values.at(-1)).toBe(true);
    projection$.next(false);
    expect(values.at(-1)).toBe(false);
    projection$.next(true);
    expect(values.at(-1)).toBe(true);
    authUid$.next('other');
    expect(values.at(-1)).toBe(false);
    expect(projection$.observers.length).toBe(0);
    projection$.next(true);
    expect(values.at(-1)).toBe(false);
    authUid$.next('owner');
    expect(values.at(-1)).toBe(true);
    canRunChatRealtime$.next(false);
    expect(values.at(-1)).toBe(false);
    expect(projection$.observers.length).toBe(0);
    sub.unsubscribe();
    identity.unsubscribe();
  });
});

it('an entry point without explicit owner stays revoked after logout and new login', () => {
  const authUid$ = new BehaviorSubject<string | null>('owner');
  const canRunChatRealtime$ = new BehaviorSubject(true);
  const projection$ = new BehaviorSubject(true);
  const { service, observe$, identity } = fixtureFor(authUid$, canRunChatRealtime$, projection$);
  const values: boolean[] = [];
  const sub = service.observeForCurrentUser$('peer').subscribe(value => values.push(value));
  expect(values.at(-1)).toBe(true);
  authUid$.next(null);
  expect(values.at(-1)).toBe(false);
  authUid$.next('other');
  authUid$.next('owner');
  expect(values.at(-1)).toBe(false);
  expect(observe$).toHaveBeenCalledTimes(1);
  expect(projection$.observers.length).toBe(0);
  sub.unsubscribe();
  identity.unsubscribe();
});

it('binds an explicit dialog owner to one session, including same-UID relogin', () => {
  const authUid$ = new BehaviorSubject<string | null>('owner');
  const canRunChatRealtime$ = new BehaviorSubject(true);
  const projection$ = new BehaviorSubject(true);
  const { service, observe$, identity } = fixtureFor(authUid$, canRunChatRealtime$, projection$);
  const values: boolean[] = [];
  const ownerValues: boolean[] = [];
  const mismatched: boolean[] = [];
  service.observeForCurrentUser$('peer', 'other', true).subscribe(value => mismatched.push(value));
  expect(mismatched).toEqual([false]);
  expect(observe$).not.toHaveBeenCalled();
  const sub = service.observeForCurrentUser$('peer', 'owner', true).subscribe(value => values.push(value));
  const ownerSub = service.observeSessionOwner$('owner').subscribe(value => ownerValues.push(value));
  expect(values.at(-1)).toBe(true);
  canRunChatRealtime$.next(false);
  expect(values.at(-1)).toBe(false);
  canRunChatRealtime$.next(true);
  expect(values.at(-1)).toBe(true);
  authUid$.next(null);
  expect(values.at(-1)).toBe(false);
  authUid$.next('owner');
  expect(values.at(-1)).toBe(false);
  expect(ownerValues).toEqual([true, false]);
  expect(projection$.observers.length).toBe(0);
  expect(observe$).toHaveBeenCalledTimes(2);
  expect(sub.closed).toBe(true);
  expect(ownerSub.closed).toBe(true);
  identity.unsubscribe();
});

it('revokes a dialog on same-UID operational replacement even without a UID emission', () => {
  const authUid$ = new BehaviorSubject<string | null>('owner');
  const gate$ = new BehaviorSubject(true);
  const projection$ = new BehaviorSubject(true);
  const { service, replace, observe$, identity } = fixtureFor(authUid$, gate$, projection$);
  const dialogValues: boolean[] = [];
  const persistentValues: boolean[] = [];
  const dialog = service.observeForCurrentUser$('peer', 'owner', true)
    .subscribe(value => dialogValues.push(value));
  const persistent = service.observeForCurrentUser$('peer', 'owner')
    .subscribe(value => persistentValues.push(value));
  expect(dialogValues.at(-1)).toBe(true);
  expect(persistentValues.at(-1)).toBe(true);
  replace('owner');
  expect(dialog.closed).toBe(true);
  expect(dialogValues.at(-1)).toBe(false);
  expect(persistentValues.at(-1)).toBe(true);
  expect(observe$).toHaveBeenCalledTimes(3);
  persistent.unsubscribe();
  identity.unsubscribe();
});
