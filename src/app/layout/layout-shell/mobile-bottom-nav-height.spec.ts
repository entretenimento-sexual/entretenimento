import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

  it('preserva o fluxo e conclui sem erro quando o construtor não é utilizável', () => {
    vi.stubGlobal('ResizeObserver', class {
      constructor() { throw new TypeError('ResizeObserver unavailable'); }
    });
    const values: Array<number | null> = [];
    const error = vi.fn();
    const complete = vi.fn();
    observeMobileBottomNavHeight(document.createElement('div'))
      .subscribe({ next: (value) => values.push(value), error, complete });

    expect(values.every((value) => value === null)).toBe(true);
    expect(values.length).toBeGreaterThan(0);
    expect(error).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('desconecta o observer parcial quando border-box é rejeitado', () => {
    const element = document.createElement('div');
    let notify!: ResizeObserverCallback;
    const disconnect = vi.fn();
    const observe = vi.fn(() => { throw new TypeError('Unsupported box option'); });
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: ResizeObserverCallback) { notify = callback; }
      observe = observe;
      disconnect = disconnect;
    });
    const values: Array<number | null> = [];
    const error = vi.fn();
    const complete = vi.fn();
    const subscription = observeMobileBottomNavHeight(element)
      .subscribe({ next: (value) => values.push(value), error, complete });

    expect(observe).toHaveBeenCalledWith(element, { box: 'border-box' });
    expect(disconnect).toHaveBeenCalledTimes(1);
    expect(values).toEqual([null, null]);
    expect(error).not.toHaveBeenCalled();
    expect(complete).toHaveBeenCalledTimes(1);
    expect(subscription.closed).toBe(true);
    vi.spyOn(element, 'getBoundingClientRect').mockReturnValue({ height: 90 } as DOMRect);
    notify([], {} as ResizeObserver);
    expect(values).toEqual([null, null]);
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

describe('Layout shell: compatibilidade de altura da viewport', () => {
  it('mantém a altura clássica como fallback antes da unidade dinâmica', () => {
    const css = readFileSync(resolve(process.cwd(),
      'src/app/layout/layout-shell/layout-shell.component.css'), 'utf8').replace(/\r\n/g, '\n');
    for (const selector of ['.auth-shell', ".auth-shell[data-chat-layout='true']"]) {
      const rule = css.split(selector + ' {')[1]?.split('}')[0] ?? '';
      expect(rule).toContain('min-height: 100vh;\n  min-height: 100dvh;');
      if (selector.includes('data-chat-layout')) {
        expect(rule).toContain('height: 100vh;\n  height: 100dvh;');
      }
    }
  });
});
