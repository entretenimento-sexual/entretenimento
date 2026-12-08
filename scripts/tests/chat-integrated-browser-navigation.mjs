import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

// CSS pixels, not hardware pixels. Cross boundaries in both directions,
// including a short landscape viewport and the dock's height breakpoint.
const VIEWPORTS = [
  [1440,900], [320,640], [359,640], [360,640], [361,640],
  [390,844], [419,844], [420,844], [421,844], [430,932],
  [640,319], [640,320], [640,321], [640,360],
  [767,1024], [768,1024], [769,1024],
  [991,768], [992,768], [993,768], [1024,768],
  [1599,900], [1600,900], [1601,900], [2560,1440], [3840,2160],
  [1024,768], [768,1024], [767,844], [390,844], [320,640], [1440,900],
];

// Observe layout independently of the overflow assertion. A stable but overflowing
// document must still fail; never wait for scrollWidth to become acceptable.
export function observeNavigationGeometry() {
  const targets = ['.auth-shell', '.auth-shell__body', '.auth-shell__content-area',
    '.auth-shell__content', '#app-sidebar', 'app-navbar', 'app-mobile-bottom-nav'];
  const measure = () => ({
    viewportWidth: document.documentElement.clientWidth,
    documentWidth: document.documentElement.scrollWidth,
    boxes: Object.fromEntries(targets.map(selector => {
      const el = document.querySelector(selector);
      if (!el) return [selector, null];
      const rect = el.getBoundingClientRect(), css = getComputedStyle(el);
      return [selector, { left: rect.left, right: rect.right, top: rect.top,
        bottom: rect.bottom, width: rect.width, height: rect.height,
        marginLeft: css.marginLeft, transform: css.transform,
        transitionProperty: css.transitionProperty, transitionDuration: css.transitionDuration,
        transitionDelay: css.transitionDelay, scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth }];
    })),
  });
  const milliseconds = value => value.trim().endsWith('ms')
    ? parseFloat(value) : parseFloat(value) * 1000;
  const transitionBudget = snapshot => Math.max(0, ...Object.values(snapshot.boxes).filter(Boolean).flatMap(box => {
    if (box.transitionProperty === 'none') return [0];
    const durations = box.transitionDuration.split(',').map(milliseconds);
    const delays = box.transitionDelay.split(',').map(milliseconds);
    return durations.map((duration, index) => Math.max(0, duration + delays[index % delays.length]));
  }).filter(Number.isFinite));
  const started = performance.now();
  const initial = measure();
  const budget = transitionBudget(initial);
  let previous = initial, peak = initial, frames = 0, stableFrames = 0;
  return new Promise((resolve, reject) => {
    let frame;
    const timeout = setTimeout(() => {
      cancelAnimationFrame(frame);
      reject(new Error('Navigation geometry did not stabilize within 3000ms'));
    }, 3000);
    const finish = (callback, value) => {
      clearTimeout(timeout);
      callback(value);
    };
    const tick = () => {
      try {
        const current = measure();
        frames++;
        if (current.documentWidth - current.viewportWidth > peak.documentWidth - peak.viewportWidth) peak = current;
        stableFrames = JSON.stringify(current) === JSON.stringify(previous) ? stableFrames + 1 : 0;
        previous = current;
        const elapsedMs = performance.now() - started;
        if (elapsedMs >= budget && stableFrames >= 3) {
          finish(resolve, { initial, peak, settled: current, frames, elapsedMs, transitionBudgetMs: budget });
          return;
        }
        frame = requestAnimationFrame(tick);
      } catch (error) { finish(reject, error); }
    };
    frame = requestAnimationFrame(tick);
  });
}

// Use the mounted authenticated document and real DOM. Never change auth,
// routes, browser capabilities, emulator data or application state directly.
export async function certifyGlobalNavigation(page, artifactDirectory) {
  const originalViewport = page.viewportSize();
  const originalUrl = page.url();
  const samples = [];
  const geometry = [];
  const sidebar = page.locator('#app-sidebar');
  const toggle = page.locator('.sidebar-nav-toggle');
  const dock = page.locator('app-mobile-bottom-nav');
  let status = 'FAIL';
  let failure = null;
  try {
    await sidebar.waitFor({ state: 'visible' });
    for (const [width, height] of VIEWPORTS) {
      await page.setViewportSize({ width, height });
      const mobile = width < 768;
      await page.waitForFunction((expectedMobile) => {
        const root = document.querySelector('#app-sidebar');
        const nav = document.querySelector('app-mobile-bottom-nav');
        return !!root && root.classList.contains('universal-sidebar--mobile') === expectedMobile &&
          !!nav === expectedMobile;
      }, mobile, { timeout: 10_000 });
      if (mobile && await sidebar.getAttribute('aria-hidden') !== 'true') {
        await sidebar.getByRole('button', { name: 'Fechar menu lateral' }).click();
      }
      await page.waitForFunction(({ mobile, height }) => {
        const root = document.querySelector('#app-sidebar');
        if (!root) return false;
        if (!mobile) return !root.hasAttribute('inert');
        const nav = document.querySelector('app-mobile-bottom-nav');
        const area = document.querySelector('.auth-shell__content-area');
        const shell = document.querySelector('.auth-shell');
        if (!root.hasAttribute('inert') || root.getAttribute('aria-hidden') !== 'true' || !nav || !area || !shell) return false;
        const box = nav.getBoundingClientRect();
        const fixed = getComputedStyle(nav).position === 'fixed';
        const expectedFixed = height > 320 && typeof ResizeObserver !== 'undefined';
        const measured = parseFloat(shell.style.getPropertyValue('--app-mobile-bottom-nav-rendered-height'));
        return box.height > 0 && fixed === expectedFixed && (!expectedFixed ||
          (Math.abs(measured - Math.ceil(box.height)) <= 1 &&
           parseFloat(getComputedStyle(area).paddingBottom) >= box.height));
      }, { mobile, height }, { timeout: 10_000 });
      const observation = await page.evaluate(observeNavigationGeometry);
      geometry.push({ width, height, ...observation });
      const sample = await page.evaluate(({ width, height, mobile }) => {
        const root = document.querySelector('#app-sidebar');
        const nav = document.querySelector('app-mobile-bottom-nav');
        const area = document.querySelector('.auth-shell__content-area');
        const box = nav?.getBoundingClientRect();
        const fixed = !!nav && getComputedStyle(nav).position === 'fixed';
        return {
          width, height, mobile,
          viewportWidth: document.documentElement.clientWidth,
          documentWidth: document.documentElement.scrollWidth,
          sidebarInert: root.hasAttribute('inert'),
          nav: box ? { left: box.left, right: box.right, top: box.top, bottom: box.bottom,
            height: box.height, fixed, reserved: parseFloat(getComputedStyle(area).paddingBottom),
            areaBottom: area.getBoundingClientRect().bottom } : null,
          items: nav ? [...nav.querySelectorAll('.mobile-bottom-nav__item')].map(item => {
            const rect = item.getBoundingClientRect();
            const label = item.querySelector('.mobile-bottom-nav__label');
            const range = document.createRange();
            range.selectNodeContents(label);
            const text = range.getBoundingClientRect();
            return { label: label.textContent.trim(), named: !!item.getAttribute('aria-label'),
              active: item.getAttribute('aria-current') === 'page', width: rect.width, height: rect.height,
              textFits: text.left >= rect.left - 1 && text.right <= rect.right + 1 &&
                text.top >= rect.top - 1 && text.bottom <= rect.bottom + 1 };
          }) : [],
        };
      }, { width, height, mobile });
      samples.push(sample);
      const point = `${width}x${height}`;
      assert.equal(page.url(), originalUrl, `Resize changed URL: ${point}`);
      assert.ok(sample.documentWidth <= sample.viewportWidth + 1, `Document overflow after stabilization: ${point}`);
      assert.ok(observation.settled.documentWidth <= observation.settled.viewportWidth + 1,
        `Settled document overflow: ${point}`);
      assert.ok(observation.peak.documentWidth <= observation.peak.viewportWidth + 1,
        `Transient document overflow: ${point}`);
      assert.equal(sample.sidebarInert, mobile, `Sidebar keyboard isolation: ${point}`);
      if (!mobile) {
        assert.equal(sample.nav, null, `Unexpected desktop dock: ${point}`);
        continue;
      }
      assert.deepEqual(sample.items.map(item => item.label), ['Hoje','Feed','Conexões','Chat','Perfil'], `Destinations: ${point}`);
      assert.equal(sample.items.filter(item => item.active).length, 1, `Current destination: ${point}`);
      assert.ok(sample.items.every(item => item.named && item.textFits && item.width >= 44 && item.height >= 44), `Dock labels or touch targets: ${point}`);
      assert.ok(sample.nav.left >= -1 && sample.nav.right <= sample.viewportWidth + 1, `Dock horizontal bounds: ${point}`);
      if (sample.nav.fixed) {
        assert.ok(sample.nav.top >= -1 && Math.abs(sample.nav.bottom - height) <= 2, `Dock viewport bounds: ${point}`);
        assert.ok(sample.nav.reserved >= sample.nav.height, `Insufficient dock clearance: ${point}`);
      } else {
        assert.ok(sample.nav.top >= sample.nav.areaBottom - 1, `Dock overlaps flow: ${point}`);
      }
      if (width === 320 && height === 640 && samples.length === 2) {
        // A native focus attempt must not enter the closed, inert sidebar.
        const blocked = await sidebar.evaluate(root => {
          const target = root.querySelector('button, a[href]');
          if (!target) return false;
          target.focus();
          return !root.contains(document.activeElement);
        });
        assert.equal(blocked, true, 'Closed sidebar accepted focus');
        await dock.locator('a').first().focus();
        assert.equal(await dock.locator('a').first().evaluate(el => el === document.activeElement), true);
        await page.keyboard.press('Tab');
        assert.equal(await sidebar.evaluate(root => root.contains(document.activeElement)), false, 'Tab entered closed sidebar');

        // Exercise the actual opener, native focus traversal and explicit close.
        await toggle.click();
        const close = sidebar.getByRole('button', { name: 'Fechar menu lateral' });
        await page.waitForFunction(() => {
          const root = document.querySelector('#app-sidebar');
          return root?.getAttribute('aria-modal') === 'true' &&
            root.querySelector('button[aria-label="Fechar menu lateral"]') === document.activeElement;
        }, undefined, { timeout: 10_000 });
        for (const selector of ['app-navbar', '.auth-shell__content-area', 'app-mobile-bottom-nav']) {
          assert.equal(await page.locator(selector).evaluate(el => el.hasAttribute('inert')), true, `Background not inert: ${selector}`);
        }
        await page.keyboard.press('Shift+Tab');
        assert.equal(await sidebar.evaluate(root => root.contains(document.activeElement)), true, 'Reverse Tab escaped sidebar');
        assert.equal(await close.evaluate(el => el === document.activeElement), false, 'Reverse Tab did not wrap');
        await page.keyboard.press('Tab');
        assert.equal(await close.evaluate(el => el === document.activeElement), true, 'Forward Tab did not wrap');
        await close.click();
        await page.waitForFunction(() => {
          const root = document.querySelector('#app-sidebar');
          const opener = document.querySelector('.sidebar-nav-toggle');
          return root?.hasAttribute('inert') && !opener?.closest('[inert]') && opener === document.activeElement;
        }, undefined, { timeout: 10_000 });
        for (const selector of ['app-navbar', '.auth-shell__content-area', 'app-mobile-bottom-nav']) {
          assert.equal(await page.locator(selector).evaluate(el => el.hasAttribute('inert')), false, `Background remained inert: ${selector}`);
        }
      }
    }
    status = 'PASS';
  } catch (error) {
    failure = error instanceof Error ? error.message : 'Navigation certification failed';
    await page.screenshot({ path: resolve(artifactDirectory, 'global-navigation-failure.png'), timeout: 5000 }).catch(() => {});
    throw error;
  } finally {
    writeFileSync(resolve(artifactDirectory, 'global-navigation-viewport-evidence.json'), JSON.stringify({ status, failure, samples, geometry }, null, 2));
    if (originalViewport) await page.setViewportSize(originalViewport);
  }
}
