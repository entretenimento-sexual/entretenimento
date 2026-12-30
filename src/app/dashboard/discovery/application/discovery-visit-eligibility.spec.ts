import { BehaviorSubject, EMPTY, Observable, Subject, of, switchMap } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import {
  eligibleVisitPromotions$, visitConfirmation, visitCooldown, type VisitEligibility, type VisitPage, type VisitRequest,
} from './discovery-visit-eligibility';

const session = { uid: 'viewer' };
const other = { uid: session.uid };
const ready = {
  session, storeUid: session.uid, canRun: true, visible: true, recommended: true,
  grant: { session, allowed: true },
  history: { session, ready: true, generation: 1, visits: new Set(['a', 'b', 'c', 'viewer']) },
  blocks: { session, phase: 'ready', uids: new Set(['b']) },
} satisfies VisitEligibility;
const page = (request: VisitRequest): VisitPage => ({
  request, authorized: new Set(['a', 'b', 'd', 'viewer']),
  advanced: new Set(['a', 'b', 'c', 'd', 'viewer']),
});

describe('R4.13 — elegibilidade de visitas', () => {
  it('mantém só avanços autorizados, visitados e sem bloqueio', () => {
    const values: unknown[] = [];
    const state = new BehaviorSubject<VisitEligibility | null>(ready);
    const sub = eligibleVisitPromotions$(state, req => of(page(req)), vi.fn())
      .subscribe(value => values.push(value));
    expect(values).toEqual([null, new Set(['a'])]);
    state.complete();
    expect(values.at(-1)).toBeNull();
    sub.unsubscribe();
  });

  it('revoga imediatamente e não solicita página durante impedimentos', () => {
    const state = new BehaviorSubject<VisitEligibility | null>(ready);
    const load = vi.fn((request: VisitRequest) => of(page(request)));
    const result = vi.fn();
    const sub = eligibleVisitPromotions$(state, load, vi.fn()).subscribe(result);
    const patches: Partial<VisitEligibility>[] = [
      { session: null }, { session: other }, { storeUid: 'other' }, { canRun: false },
      { recommended: false }, { visible: false }, { grant: null },
      { grant: { session, allowed: false } }, { grant: { session: other, allowed: true } },
      { history: null }, { history: { ...ready.history, ready: false } },
      { history: { ...ready.history, visits: new Set(), generation: 2 } },
      { history: { ...ready.history, session: other } },
      { blocks: null }, { blocks: { ...ready.blocks, phase: 'loading' } },
      { blocks: { ...ready.blocks, phase: 'error' } }, { blocks: { ...ready.blocks, session: other } },
    ];
    for (const patch of patches) {
      state.next({ ...ready, ...patch });
      expect(result).toHaveBeenLastCalledWith(null);
      state.next(ready);
      expect(result).toHaveBeenLastCalledWith(new Set(['a']));
    }
    expect(load).toHaveBeenCalledTimes(patches.length + 1);
    sub.unsubscribe();
  });

  it('descarta respostas antigas após limpeza ou retorno à rota', () => {
    const state = new BehaviorSubject<VisitEligibility | null>(ready);
    const pages = new Subject<VisitPage>();
    const requests: VisitRequest[] = [];
    const result = vi.fn();
    const sub = eligibleVisitPromotions$(state, req => {
      requests.push(req);
      return pages;
    }, vi.fn()).subscribe(result);
    pages.next(page(requests[0]));
    state.next(null);
    state.next(ready);
    pages.next(page(requests[0]));
    expect(result).toHaveBeenLastCalledWith(null);
    pages.next(page(requests[1]));
    expect(result).toHaveBeenLastCalledWith(new Set(['a']));
    state.next({ ...ready, history: { ...ready.history, generation: 2 } });
    pages.next(page(requests[1]));
    expect(result).toHaveBeenLastCalledWith(null);
    pages.next(page(requests[2]));
    expect(result).toHaveBeenLastCalledWith(new Set(['a']));
    sub.unsubscribe();
  });

  it('compartilha uma assinatura e libera a página no último descarte', () => {
    const state = new BehaviorSubject<VisitEligibility | null>(ready);
    const release = vi.fn();
    const load = vi.fn(() => new Observable<VisitPage>(() => () => release()));
    const shared = eligibleVisitPromotions$(state, load, vi.fn());
    const cards = Array.from({ length: 60 }, () => shared.subscribe());
    expect(load).toHaveBeenCalledTimes(1);
    expect(state.observed).toBe(true);
    cards.slice(1).forEach(card => card.unsubscribe());
    expect(release).not.toHaveBeenCalled();
    cards[0].unsubscribe();
    expect(release).toHaveBeenCalledTimes(1);
    expect(state.observed).toBe(false);
  });

  it('reporta falhas, suspende e exige novo contexto após erro de página', () => {
    const state = new BehaviorSubject<VisitEligibility | null>(ready);
    const pages = new Subject<VisitPage>();
    const report = vi.fn();
    const result = vi.fn();
    let first!: VisitRequest;
    const sub = eligibleVisitPromotions$(state, req => {
      if (req.generation !== 1) return of(page(req));
      first = req;
      return pages;
    }, report).subscribe(result);
    pages.next(page(first));
    expect(result).toHaveBeenLastCalledWith(new Set(['a']));
    pages.error(new Error('page'));
    expect(result).toHaveBeenLastCalledWith(null);
    state.next({ ...ready, history: { ...ready.history, generation: 2 } });
    expect(result).toHaveBeenLastCalledWith(new Set(['a']));
    state.error(new Error('source'));
    expect(result).toHaveBeenLastCalledWith(null);
    expect(report).toHaveBeenCalledTimes(2);
    sub.unsubscribe();
  });

  it('interrompe a observação ativa antes da nova página e ao bloquear o destino', () => {
    const state = new BehaviorSubject<VisitEligibility | null>(ready);
    const pages = new Subject<VisitPage | null>();
    let request!: VisitRequest;
    const stop = vi.fn();
    const watch = vi.fn(() => new Observable<void>(() => () => stop()));
    const sub = eligibleVisitPromotions$(state, req => {
      request = req;
      return pages;
    }, vi.fn()).pipe(switchMap(ids => ids?.has('a') ? watch() : EMPTY)).subscribe();
    pages.next(page(request));
    expect(watch).toHaveBeenCalledTimes(1);
    state.next({ ...ready });
    expect(stop).toHaveBeenCalledTimes(1);
    pages.next(page(request));
    expect(watch).toHaveBeenCalledTimes(2);
    state.next({ ...ready, blocks: { ...ready.blocks, uids: new Set(['a', 'b']) } });
    expect(stop).toHaveBeenCalledTimes(2);
    pages.next(page(request));
    expect(watch).toHaveBeenCalledTimes(2);
    sub.unsubscribe();
  });
});

describe('R4.14 — autoridade no instante da confirmação', () => {
  const targets = new Set(['a']);
  it('aceita uma única confirmação no contexto vigente', () => {
    const confirm = visitConfirmation('a', targets, () => ready, () => true, visitCooldown(() => 0));
    expect(confirm()).toBe(true);
    expect(confirm()).toBe(false);
  });

  it('rejeita troca ou invalidação antes do cancelamento da assinatura', () => {
    for (const next of [null, { ...ready }, { ...ready, session: other },
      { ...ready, grant: null }, { ...ready, visible: false },
      { ...ready, history: { ...ready.history, generation: 2 } },
      { ...ready, blocks: { ...ready.blocks, uids: new Set(['a']) } }]) {
      let state: VisitEligibility | null = ready;
      const confirm = visitConfirmation('a', targets, () => state, () => true, visitCooldown(() => 0));
      state = next;
      expect(confirm()).toBe(false);
      state = ready;
      expect(confirm()).toBe(false);
    }
  });

  it('exige promoção, visita, autorização, ausência de bloqueio e host ativo', () => {
    for (const uid of ['viewer', 'b', 'd', '']) {
      expect(visitConfirmation(uid, new Set([uid]), () => ready, () => true, visitCooldown(() => 0))()).toBe(false);
    }
    expect(visitConfirmation('a', new Set(), () => ready, () => true, visitCooldown(() => 0))()).toBe(false);
    const revoked = { ...ready, grant: null };
    expect(visitConfirmation('a', targets, () => revoked, () => true, visitCooldown(() => 0))()).toBe(false);
    let attached = true;
    const confirm = visitConfirmation('a', targets, () => ready, () => attached, visitCooldown(() => 0));
    attached = false;
    expect(confirm()).toBe(false);
    attached = true;
    expect(confirm()).toBe(false);
  });
});

describe('R4.15 — intervalo independente do cartão', () => {
  it('mantém o prazo original após remontagem e libera exatamente em 24 h', () => {
    let now = 5000;
    const claim = visitCooldown(() => now);
    const mount = () => visitConfirmation('a', new Set(['a']), () => ready, () => true, claim);
    const first = mount();
    now += 1000;
    expect(first()).toBe(true);
    expect(mount()()).toBe(false);
    now += 86_399_999;
    expect(mount()()).toBe(false);
    now++;
    expect(mount()()).toBe(true);
  });

  it('isola destinos e sessões e não grava tentativas inválidas', () => {
    const claim = visitCooldown(() => 10);
    expect(visitConfirmation('a', new Set(['a']), () => ready, () => false, claim)()).toBe(false);
    expect(claim(session, 'a')).toBe(true);
    expect(claim(session, 'a')).toBe(false);
    expect(claim(session, 'c')).toBe(true);
    expect(claim(other, 'a')).toBe(true);
    expect(claim({ uid: 'another' }, 'a')).toBe(true);
  });
});
