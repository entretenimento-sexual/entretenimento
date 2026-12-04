import { Subject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import {
  combinePublicVideoExposure$, watchPublicMediaAvailability$,
  type PublicMediaAvailabilitySnapshot,
} from './public-media-availability-observer';

describe('public media projection observer', () => {
  it('não reconcilia cache inicial nem escritas locais antes de confirmação do servidor', () => {
    const projection$ = new Subject<PublicMediaAvailabilitySnapshot>();
    const reconcile = vi.fn(() => new Subject<false>().asObservable());
    const seen: boolean[] = [];
    const subscription = watchPublicMediaAvailability$(projection$, reconcile)
      .subscribe(value => seen.push(value));

    projection$.next('unconfirmed');
    projection$.next('unconfirmed');
    expect(seen).toEqual([]);
    expect(reconcile).not.toHaveBeenCalled();
    projection$.next(true);
    expect(seen).toEqual([true]);
    expect(reconcile).not.toHaveBeenCalled();
    subscription.unsubscribe();
  });

  it('revoga imediatamente concessão anterior sem reconciliar snapshot local', () => {
    const projection$ = new Subject<PublicMediaAvailabilitySnapshot>();
    const reconcile = vi.fn(() => new Subject<false>().asObservable());
    const seen: boolean[] = [];
    const subscription = watchPublicMediaAvailability$(projection$, reconcile)
      .subscribe(value => seen.push(value));

    projection$.next(true);
    projection$.next('unconfirmed');
    projection$.next('unconfirmed');
    expect(seen).toEqual([true, false]);
    expect(reconcile).not.toHaveBeenCalled();
    projection$.next(null);
    expect(reconcile).toHaveBeenCalledOnce();
    expect(seen).toEqual([true, false]);
    projection$.next(true);
    expect(seen).toEqual([true, false, true]);
    subscription.unsubscribe();
  });

  it('cancela reconciliação obsoleta durante perda de confirmação', () => {
    const projection$ = new Subject<PublicMediaAvailabilitySnapshot>();
    const pending = new Subject<false>();
    const reconcile = vi.fn(() => pending.asObservable());
    const seen: boolean[] = [];
    const subscription = watchPublicMediaAvailability$(projection$, reconcile)
      .subscribe(value => seen.push(value));

    projection$.next(null);
    expect(pending.observed).toBe(true);
    projection$.next('unconfirmed');
    expect(pending.observed).toBe(false);
    pending.next(false);
    expect(seen).toEqual([]);
    projection$.next(false);
    expect(seen).toEqual([false]);
    expect(reconcile).toHaveBeenCalledOnce();
    subscription.unsubscribe();
  });

  it('aguarda projeção legada na primeira leitura sem revogar playback', () => {
    const projection$ = new Subject<boolean | null>();
    const reconciliation$ = new Subject<false>();
    const reconcile = vi.fn(() => reconciliation$.asObservable());
    const received: boolean[] = [];
    const subscription = watchPublicMediaAvailability$(
      projection$, reconcile
    ).subscribe((allowed) => received.push(allowed));

    projection$.next(null);
    projection$.next(null);
    expect(received).toEqual([]);
    expect(reconcile).toHaveBeenCalledTimes(1);

    projection$.next(true);
    expect(received).toEqual([true]);

    // This response came from the cancelled, initial reconciliation flight.
    reconciliation$.next(false);
    expect(received).toEqual([true]);
    subscription.unsubscribe();
  });

  it('revoga imediatamente quando projeção permitida é excluída', () => {
    const projection$ = new Subject<boolean | null>();
    const reconciliation$ = new Subject<false>();
    const received: boolean[] = [];
    const reconcile = vi.fn(() => reconciliation$.asObservable());
    const subscription = watchPublicMediaAvailability$(
      projection$, reconcile
    ).subscribe((allowed) => received.push(allowed));

    projection$.next(true);
    projection$.next(null);
    expect(received).toEqual([true, false]);
    expect(reconcile).toHaveBeenCalledTimes(1);

    // A late reconciliation is not a grant; only a new document can allow.
    reconciliation$.next(false);
    expect(received).toEqual([true, false]);
    projection$.next(true);
    expect(received).toEqual([true, false, true]);
    subscription.unsubscribe();
  });

  it('nega explicitamente falha de reconciliação inicial', () => {
    const projection$ = new Subject<boolean | null>();
    const received: boolean[] = [];
    const subscription = watchPublicMediaAvailability$(
      projection$, () => of(false as const)
    ).subscribe((allowed) => received.push(allowed));

    projection$.next(null);
    expect(received).toEqual([false]);
    subscription.unsubscribe();
  });

  it('não reemite revogação depois de false nem refaz callable para null repetido', () => {
    const projection$ = new Subject<boolean | null>();
    const reconcile = vi.fn(() => new Subject<false>().asObservable());
    const received: boolean[] = [];
    const subscription = watchPublicMediaAvailability$(
      projection$, reconcile
    ).subscribe((allowed) => received.push(allowed));

    projection$.next(false);
    projection$.next(null);
    projection$.next(null);
    expect(received).toEqual([false]);
    expect(reconcile).toHaveBeenCalledTimes(1);
    subscription.unsubscribe();
  });

  it('isola o histórico de autorização por assinatura', () => {
    const projection$ = new Subject<boolean | null>();
    const receivedA: boolean[] = [];
    const receivedB: boolean[] = [];
    const reconciliation$ = new Subject<false>();
    const observe = () => watchPublicMediaAvailability$(
      projection$, () => reconciliation$.asObservable()
    );
    const subscriptionA = observe().subscribe((allowed) => receivedA.push(allowed));
    projection$.next(true);
    subscriptionA.unsubscribe();

    const subscriptionB = observe().subscribe((allowed) => receivedB.push(allowed));
    projection$.next(null);
    expect(receivedA).toEqual([true]);
    expect(receivedB).toEqual([]);
    subscriptionB.unsubscribe();
  });
});

describe('combined public video exposure', () => {
  it('revoga o perfil e todos os visualizadores via projeção bilateral sem alterar o perfil público', () => {
    const publicProfile$ = new Subject<boolean>();
    const pair$ = new Subject<boolean>();
    const seen: boolean[] = [];
    const sub = combinePublicVideoExposure$(publicProfile$, pair$)
      .subscribe((allowed) => seen.push(allowed));

    publicProfile$.next(true);
    pair$.next(true);
    expect(seen).toEqual([true]);

    // Block pode alterar apenas public_media_access. O perfil segue existente.
    pair$.next(false);
    expect(seen).toEqual([true, false]);

    // Nenhum novo snapshot da projeção pública é necessário para revogação.
    pair$.next(true);
    expect(seen).toEqual([true, false, true]);
    sub.unsubscribe();
  });

  it('revoga se o perfil do autor desaparecer com o vídeo e o par ainda permitidos', () => {
    const ownerProfile$ = new Subject<boolean>();
    const emitted: boolean[] = [];
    const subscription = combinePublicVideoExposure$(
      of(true), of(true), ownerProfile$
    ).subscribe((allowed) => emitted.push(allowed));

    expect(emitted).toEqual([]);
    ownerProfile$.next(true);
    ownerProfile$.next(false);
    expect(emitted).toEqual([true, false]);
    subscription.unsubscribe();
  });

  it('revoga por negação pública mesmo com reconciliação bilateral pendente', () => {
    const published$ = new Subject<boolean>();
    const bilateral$ = new Subject<boolean>();
    const emitted: boolean[] = [];
    const subscription = combinePublicVideoExposure$(
      published$, bilateral$
    ).subscribe((allowed) => emitted.push(allowed));

    published$.next(false);
    expect(emitted).toEqual([false]);
    bilateral$.next(true);
    expect(emitted).toEqual([false]);
    published$.next(true);
    expect(emitted).toEqual([false, true]);
    subscription.unsubscribe();
  });

  it('revoga por bloqueio conhecido mesmo com projeção pública ainda pendente', () => {
    const published$ = new Subject<boolean>();
    const bilateral$ = new Subject<boolean>();
    const emitted: boolean[] = [];
    const subscription = combinePublicVideoExposure$(
      published$, bilateral$
    ).subscribe((allowed) => emitted.push(allowed));

    bilateral$.next(false);
    expect(emitted).toEqual([false]);
    published$.next(true);
    expect(emitted).toEqual([false]);
    subscription.unsubscribe();
  });

  it('não interpreta estados iniciais desconhecidos como restrição', () => {
    const published$ = new Subject<boolean>();
    const bilateral$ = new Subject<boolean>();
    const emitted: boolean[] = [];
    const subscription = combinePublicVideoExposure$(
      published$, bilateral$
    ).subscribe((allowed) => emitted.push(allowed));

    expect(emitted).toEqual([]);
    published$.next(true);
    expect(emitted).toEqual([]);
    bilateral$.next(true);
    expect(emitted).toEqual([true]);
    subscription.unsubscribe();
  });
});
