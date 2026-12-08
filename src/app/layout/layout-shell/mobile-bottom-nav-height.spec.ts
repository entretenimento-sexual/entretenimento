import { afterEach, describe, expect, it, vi } from 'vitest';
import { observeMobileBottomNavHeight } from './mobile-bottom-nav-height';

describe('observeMobileBottomNavHeight', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('mantém o menu no fluxo quando não há elemento ou ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    for (const element of [null, document.createElement('div')]) {
      const values: Array<number | null> = [];
      observeMobileBottomNavHeight(element).subscribe((value) => values.push(value));
      expect(values).toEqual([null]);
    }
  });

  it('acompanha a altura renderizada e desconecta ao cancelar a assinatura', () => {
    const element = document.createElement('div');
    let height = 76.4;
    vi.spyOn(element, 'getBoundingClientRect').mockImplementation(
      () => ({ height }) as DOMRect
    );
    let notify!: ResizeObserverCallback;
    const observe = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = observe;
      disconnect = disconnect;
    });
    const values: Array<number | null> = [];
    const subscription = observeMobileBottomNavHeight(element)
      .subscribe((value) => values.push(value));

    expect(observe).toHaveBeenCalledWith(element, { box: 'border-box' });
    notify([], {} as ResizeObserver);
    height = 124;
    notify([], {} as ResizeObserver);
    height = 0;
    notify([], {} as ResizeObserver);
    expect(values).toEqual([null, 77, 124, null]);

    subscription.unsubscribe();
    expect(disconnect).toHaveBeenCalledTimes(1);
    height = 90;
    notify([], {} as ResizeObserver);
    expect(values).toEqual([null, 77, 124, null]);
  });
});
