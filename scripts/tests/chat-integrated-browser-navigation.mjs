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

// Use the mounted authenticated document and real DOM. Never change auth,
// routes, browser capabilities, emulator data or application state directly.
export async function certifyGlobalNavigation(page, artifactDirectory) {
  const originalViewport = page.viewportSize();
  const originalUrl = page.url();
  const samples = [];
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
        await toggle.click();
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
      assert.ok(sample.documentWidth <= sample.viewportWidth + 1, `Document overflow: ${point}`);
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
      }
    }
    status = 'PASS';
  } catch (error) {
    failure = error instanceof Error ? error.message : 'Navigation certification failed';
    await page.screenshot({ path: resolve(artifactDirectory, 'global-navigation-failure.png'), timeout: 5000 }).catch(() => {});
    throw error;
  } finally {
    writeFileSync(resolve(artifactDirectory, 'global-navigation-viewport-evidence.json'), JSON.stringify({ status, failure, samples }, null, 2));
    if (originalViewport) await page.setViewportSize(originalViewport);
  }
}
