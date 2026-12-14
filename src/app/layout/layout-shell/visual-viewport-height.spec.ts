import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { observeVisualViewportHeight } from './visual-viewport-height';

function fixture() {
  const viewport = Object.assign(new EventTarget(), { height: 800, scale: 1 });
  const runtime = Object.assign(new EventTarget(), {
    innerHeight: 800,
    visualViewport: viewport,
  });
  return { viewport, runtime, window: runtime as unknown as Window };
}

describe('observeVisualViewportHeight', () => {
  it('mantém CSS como fallback quando VisualViewport está ausente', () => {
    const values: Array<number | null> = [];
    observeVisualViewportHeight({ visualViewport: null } as unknown as Window)
      .subscribe(value => values.push(value));
    expect(values).toEqual([null]);
  });

  it('reage à redução e restauração da área útil sem emissões duplicadas', () => {
    const { viewport, window } = fixture();
    const values: Array<number | null> = [];
    const subscription = observeVisualViewportHeight(window).subscribe(value => values.push(value));
    viewport.height = 450.8;
    viewport.dispatchEvent(new Event('resize'));
    viewport.dispatchEvent(new Event('resize'));
    viewport.height = 800;
    viewport.dispatchEvent(new Event('resize'));
    expect(values).toEqual([null, 450, null]);
    subscription.unsubscribe();
  });

  it('não força altura no zoom, em dimensões inválidas ou quando o layout já encolheu', () => {
    const { viewport, runtime, window } = fixture();
    const values: Array<number | null> = [];
    const subscription = observeVisualViewportHeight(window).subscribe(value => values.push(value));
    viewport.height = 400;
    viewport.scale = 2;
    viewport.dispatchEvent(new Event('resize'));
    viewport.scale = 1;
    viewport.height = Number.NaN;
    viewport.dispatchEvent(new Event('resize'));
    viewport.height = 0;
    viewport.dispatchEvent(new Event('resize'));
    viewport.height = 400;
    runtime.innerHeight = 400;
    runtime.dispatchEvent(new Event('resize'));
    expect(values).toEqual([null]);
    subscription.unsubscribe();
  });

  it('recalcula ao retomar a página e não emite após unsubscribe', () => {
    const { viewport, runtime, window } = fixture();
    const values: Array<number | null> = [];
    const subscription = observeVisualViewportHeight(window).subscribe(value => values.push(value));
    viewport.height = 320;
    runtime.dispatchEvent(new Event('pageshow'));
    expect(values).toEqual([null, 320]);
    subscription.unsubscribe();
    viewport.height = 500;
    viewport.dispatchEvent(new Event('resize'));
    runtime.dispatchEvent(new Event('resize'));
    runtime.dispatchEvent(new Event('pageshow'));
    expect(values).toEqual([null, 320]);
  });
});

describe('Layout shell: área útil do Chat', () => {
  it('restringe o token ao Chat e a aplicação da altura às telas móveis', () => {
    const source = (name: string) => readFileSync(resolve(process.cwd(),
      'src/app/layout/layout-shell', name), 'utf8').replace(/\r\n/g, '\n');
    const html = source('layout-shell.component.html');
    const css = source('layout-shell.component.css');
    expect(html).toContain('[class.auth-shell--visual-viewport]="vm.isChatLayout && visualViewportHeight !== null"');
    expect(html).toContain("[style.--app-visual-viewport-height]=\"vm.isChatLayout && visualViewportHeight !== null ? visualViewportHeight + 'px' : null\"");
    expect(css).toContain("@media (max-width: 767.98px), (any-pointer: coarse) {\n  .auth-shell[data-chat-layout='true'].auth-shell--visual-viewport");
    expect(css).toContain('height: var(--app-visual-viewport-height);\n    min-height: var(--app-visual-viewport-height);');
    const host = css.split(':host {')[1]?.split('}')[0] ?? '';
    expect(host).not.toMatch(/min-height:\s*100(?:d)?vh/);
  });
});
