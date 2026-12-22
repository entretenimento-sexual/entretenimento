import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// A headed browser on an isolated display gives us actual tab visibility.
// Never override document.hidden or dispatch synthetic visibility events.
export async function certifyDiscoveryForeground({
  browserType, openPage, login, block, targetUid, controlUid, card, firstPage, until, drain, record,
}) {
  const display = spawn('Xvfb', ['-displayfd', '1', '-screen', '0', '1600x1100x24', '-nolisten', 'tcp'],
    { stdio: ['ignore', 'pipe', 'inherit'] });
  let browser, chrome, directory;
  const evidence = { phase: 'display', reads: [], transitions: [], reappearances: null };
  try {
    const [number] = await Promise.race([
      once(display.stdout, 'data', { signal: AbortSignal.timeout(10000) }),
      once(display, 'exit').then(() => { throw Error('Xvfb exited before browser startup'); }),
    ]);
    const screen = String(number).trim();
    assert.match(screen, /^\d+$/);
    // The normal Playwright runner forces focus on every page. Attach
    // without overrides to a fresh default context on the same Chromium build.
    const { chromium } = await import(pathToFileURL(process.env.DISCOVERY_DRIVER).href);
    directory = await mkdtemp(join(tmpdir(), 'discovery-visibility-'));
    chrome = spawn(browserType.executablePath(), [
      '--user-data-dir=' + directory, '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
      '--no-first-run', '--no-default-browser-check', '--disable-background-networking',
      '--disable-component-update', '--disable-sync', '--no-sandbox', '--window-size=1440,1000',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1', 'about:blank',
    ], { env: { ...process.env, DISPLAY: ':' + screen }, stdio: 'ignore' });
    const port = await until('local Chromium endpoint', async () => {
      if (chrome.exitCode !== null) throw Error('Chromium exited before connection');
      const info = await readFile(join(directory, 'DevToolsActivePort'), 'utf8').catch(() => '');
      return Number(info.split('\\n')[0]);
    }, value => value > 0 && value <= 65535, 15000);
    browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, { noDefaults: true });
    const [context] = browser.contexts();
    const page = await openPage(context);
    const session = await context.newCDPSession(page);
    const reads = new Map();
    page.on('request', request => {
      if (!firstPage(request)) return;
      const entry = { phase: evidence.phase, status: null };
      reads.set(request, entry);
      evidence.reads.push(entry);
    });
    page.on('response', response => {
      const entry = reads.get(response.request());
      if (entry) entry.status = response.status();
    });
    page.on('requestfailed', request => {
      const entry = reads.get(request);
      if (entry) entry.status = 'failed';
    });
    const target = card(page, 'target');
    const control = card(page, 'control');
    const list = page.locator('app-public-profiles-list');
    const visible = locator => locator.waitFor({ state: 'visible', timeout: 30000 });
    const visibility = async expected => {
      await until('Discovery tab ' + expected, () => page.evaluate(() => document.visibilityState),
        state => state === expected, 10000);
      evidence.transitions.push(expected);
    };
    const response = () => page.waitForResponse(r => firstPage(r.request()) && r.status() === 200,
      { timeout: 30000 });
    evidence.phase = 'baseline';
    await Promise.all([response(), login(page)]);
    await visibility('visible');
    await Promise.all([visible(target), visible(control)]);
    const mounted = await list.elementHandle();
    const titleId = 'uc-title-' + targetUid;
    assert.equal(await list.locator('#' + titleId).count(), 1);
    await page.evaluate(id => {
      const trace = { removed: false, reappearances: 0 };
      window.__foregroundTrace = trace;
      const selector = '#' + CSS.escape(id);
      new MutationObserver(records => {
        for (const record of records) {
          for (const node of record.removedNodes) {
            if (node.id === id || node.querySelector?.(selector)) trace.removed = true;
          }
          for (const node of record.addedNodes) {
            if (trace.removed && (node.id === id || node.querySelector?.(selector))) trace.reappearances++;
          }
        }
      }).observe(document.body, { childList: true, subtree: true });
    }, titleId);
    const hide = async other => {
      await other.bringToFront();
      await visibility('hidden');
      await until('hidden Discovery clears both cards', async () => await target.count() + await control.count(),
        count => count === 0, 10000);
    };
    const restore = async action => {
      const [result] = await Promise.all([response(), action()]);
      const items = (await result.json()).result.items;
      assert.equal(items.some(item => item.uid === targetUid), false, 'Blocked user in response');
      assert.ok(items.some(item => item.uid === controlUid), 'Control missing from response');
      if (evidence.phase === 'return') await visibility('visible');
      await visible(control);
      assert.equal(await target.count(), 0);
      assert.ok(await mounted.evaluate(node => node.isConnected && node === document.querySelector('app-public-profiles-list')));
    };
    evidence.phase = 'hidden';
    const other = await page.context().newPage();
    const sibling = await other.context().newCDPSession(other);
    const windowOf = async client => (await client.send('Browser.getWindowForTarget')).windowId;
    assert.equal(await windowOf(session), await windowOf(sibling), 'Expected two tabs in one window');
    await hide(other);
    await block();
    assert.equal(await page.evaluate(() => document.visibilityState), 'hidden');
    evidence.phase = 'return';
    await restore(() => page.bringToFront());
    evidence.phase = 'hidden-again';
    await hide(other);
    evidence.phase = 'interrupted';
    const route = '**/getPublicProfilesPage';
    const interrupt = handler => firstPage(handler.request()) ? handler.abort('connectionreset') : handler.fallback();
    await page.route(route, interrupt);
    await page.bringToFront();
    await visibility('visible');
    const retry = list.getByRole('button', { name: 'Tentar novamente', exact: true });
    await visible(retry);
    assert.equal(await target.count() + await control.count(), 0);
    await page.unroute(route, interrupt);
    evidence.phase = 'retry';
    await restore(() => retry.click());
    await drain();
    const trace = await page.evaluate(() => window.__foregroundTrace);
    evidence.reappearances = trace.reappearances;
    assert.equal(trace.removed, true);
    assert.equal(trace.reappearances, 0);
    assert.deepEqual(evidence.reads, [
      { phase: 'baseline', status: 200 }, { phase: 'return', status: 200 },
      { phase: 'interrupted', status: 'failed' }, { phase: 'retry', status: 200 },
    ]);
    evidence.phase = 'passed';
  } finally {
    record(evidence);
    try {
      await browser?.close();
    } finally {
      if (chrome && chrome.exitCode === null && chrome.signalCode === null) {
        const stopped = once(chrome, 'exit');
        chrome.kill();
        await stopped;
      }
      display.kill();
      if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 3 });
    }
  }
}
