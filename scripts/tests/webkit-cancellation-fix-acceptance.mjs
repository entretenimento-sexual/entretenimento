// Acceptance of an explicitly supplied, locally built WebKit candidate.
// No route interception, console filters, application state or Firebase.
// The official runner and its strict gates are not replaced by this test.
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRequire } from 'node:module';
import { statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const executablePath = process.env.WEBKIT_P3_EXECUTABLE;
assert.ok(executablePath && isAbsolute(executablePath) && statSync(executablePath).isFile(),
  'An explicit custom WebKit executable/launcher is required');
const runner = resolve(process.env.CHAT_BROWSER_PLAYWRIGHT);
assert.equal(createRequire(runner)('./package.json').version, '1.56.1');
const { webkit } = await import(pathToFileURL(runner).href);
const out = resolve('artifacts/webkit-cancellation-fix-acceptance');
await mkdir(out, { recursive: true });
const result = { valid: false, playwright: '1.56.1', browser: null, cells: [] };
const ledger = [];
let origin, crossOrigin, held;
const serve = (req, res) => {
  const path = new URL(req.url, 'http://fixture.invalid').pathname;
  if (['/allowed', '/denied', '/replacement'].includes(path)) ledger.push(path);
  req.resume();
  res.setHeader('Cache-Control', 'no-store');
  if (path === '/allowed') {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Content-Type', 'application/json');
    res.end('{}');
  } else if (path === '/denied') {
    // Real CORS refusal: HTTP response deliberately has no ACAO header.
    res.setHeader('Content-Type', 'application/json');
    res.end('{}');
  } else if (path === '/initial') {
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><title>initial</title>');
  } else if (path === '/replacement' && held) {
    const respond = () => {
      if (res.writableEnded || res.destroyed) return;
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><title>replacement</title>');
    };
    held.release = respond;
    held.ingress();
  } else {
    res.statusCode = 404;
    res.end();
  }
};
const a = http.createServer(serve), b = http.createServer(serve);
const listen = server => new Promise((ok, fail) => {
  server.once('error', fail);
  server.listen(0, '127.0.0.1', ok);
});
const close = server => new Promise(ok => { server.closeAllConnections(); server.close(ok); });
async function bounded(promise, name, timeout = 15000) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(name + ' timeout')), timeout);
    })]);
  } finally { clearTimeout(timer); }
}
async function observe(browser, cell, work) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const page = await context.newPage();
  cell.errors = [];
  cell.native = [];
  cell.foreign = 0;
  result.cells.push(cell);
  page.on('pageerror', error => cell.errors.push({ name: error.name, message: error.message }));
  page.on('request', request => {
    if (![origin, crossOrigin].includes(new URL(request.url()).origin)) cell.foreign++;
  });
  await page.exposeBinding('reportNative', (source, kind) => {
    if (source.frame === page.mainFrame()) cell.native.push(kind);
  });
  await page.addInitScript(() => {
    addEventListener('error', event => {
      if (event instanceof ErrorEvent) void globalThis.reportNative('error').catch(() => {});
    }, true);
    addEventListener('unhandledrejection', () => {
      void globalThis.reportNative('unhandledrejection').catch(() => {});
    });
  });
  try {
    await page.goto(origin + '/initial');
    await work(page);
    await page.waitForTimeout(600); // bounded observation only; never admits traffic
    assert.equal(cell.foreign, 0);
  } finally { await context.close(); }
}
const createProbe = (page, endpoint, transport) => page.evaluateHandle(({ endpoint, transport }) => ({
  identity: crypto.randomUUID(),
  async request() {
    if (transport === 'fetch') {
      try {
        const response = await fetch(endpoint);
        await response.text();
        return { terminal: 'fulfilled', status: response.status };
      } catch { return { terminal: 'rejected', status: null }; }
    }
    return new Promise(resolve => {
      const xhr = new XMLHttpRequest();
      xhr.open('GET', endpoint);
      let terminal;
      xhr.addEventListener('load', () => { terminal = 'fulfilled'; });
      xhr.addEventListener('error', () => { terminal = 'rejected'; });
      xhr.addEventListener('abort', () => { terminal = 'rejected'; });
      xhr.addEventListener('loadend', () => resolve({ terminal, status: xhr.status || null }), { once: true });
      xhr.send();
    });
  },
}), { endpoint, transport });

let browser;
try {
  await listen(a); origin = 'http://127.0.0.1:' + a.address().port;
  await listen(b); crossOrigin = 'http://127.0.0.1:' + b.address().port;
  browser = await webkit.launch({ executablePath, headless: true });
  result.browser = browser.version();
  for (const transport of ['fetch', 'xhr']) {
    for (const target of [origin, crossOrigin]) {
      for (let repetition = 1; repetition <= 3; repetition++) {
        const cell = { kind: 'replacement', transport, topology: target === origin ? 'same' : 'cross', repetition };
        await observe(browser, cell, async page => {
          const probe = await createProbe(page, target + '/allowed', transport);
          const first = ledger.length;
          assert.deepEqual(await bounded(probe.evaluate(value => value.request()), 'live control'),
            { terminal: 'fulfilled', status: 200 });
          assert.deepEqual(ledger.slice(first), ['/allowed']);
          const oldIdentity = await probe.evaluate(value => value.identity);
          const offset = ledger.length;
          let ingress;
          const started = new Promise(ok => { ingress = ok; });
          held = { ingress, release: undefined };
          const navigation = page.goto(origin + '/replacement').then(
            response => ({ status: response?.status() }), error => ({ error: String(error) }));
          try {
            await bounded(started, 'held replacement ingress');
            assert.deepEqual(ledger.slice(offset), ['/replacement']);
            const outcome = await bounded(probe.evaluate(async value => ({
              identity: value.identity, request: await value.request(),
            })), 'outgoing request');
            assert.equal(outcome.identity, oldIdentity);
            assert.deepEqual(outcome.request, { terminal: 'rejected', status: null });
            assert.deepEqual(ledger.slice(offset), ['/replacement']);
            cell.noIngress = true;
          } finally {
            held.release?.();
            try { assert.deepEqual(await bounded(navigation, 'replacement completion'), { status: 200 }); }
            finally { held = undefined; }
          }
          assert.equal(await page.title(), 'replacement');
          const fresh = await createProbe(page, target + '/allowed', transport);
          assert.notEqual(await fresh.evaluate(value => value.identity), oldIdentity);
          assert.deepEqual(await bounded(fresh.evaluate(value => value.request()), 'new document control'),
            { terminal: 'fulfilled', status: 200 });
          assert.deepEqual(ledger.slice(offset), ['/replacement', '/allowed']);
          cell.completed = true;
        });
        assert.deepEqual(cell.native, []);
        assert.deepEqual(cell.errors, [], 'No pageerror may be exempted in replacement cell');
      }
    }
    const cors = { kind: 'real-cors-denial', transport };
    await observe(browser, cors, async page => {
      const start = ledger.length;
      const probe = await createProbe(page, crossOrigin + '/denied', transport);
      assert.deepEqual(await bounded(probe.evaluate(value => value.request()), 'real CORS denial'),
        { terminal: 'rejected', status: null });
      assert.deepEqual(ledger.slice(start), ['/denied']);
    });
    assert.deepEqual(cors.native, []);
    assert.ok(cors.errors.some(error => (error.name + ' ' + error.message).includes('/denied') &&
      /access control/i.test(error.name + ' ' + error.message)), 'Real access-control diagnostic must survive');
  }
  const calibration = { kind: 'genuine-runtime-errors' };
  await observe(browser, calibration, async page => {
    await page.evaluate(() => {
      setTimeout(() => { throw new Error('p3-deliberate-throw'); }, 0);
      Promise.reject(new Error('p3-deliberate-rejection'));
    });
  });
  for (const kind of ['error', 'unhandledrejection']) assert.ok(calibration.native.includes(kind));
  for (const marker of ['p3-deliberate-throw', 'p3-deliberate-rejection']) {
    assert.ok(calibration.errors.some(error => error.message.includes(marker)));
  }
  assert.equal(result.cells.length, 15);
  result.valid = true;
  console.log('WebKit cancellation fix acceptance: 12 replacement cells, 2 real CORS controls, runtime calibration passed');
} finally {
  held?.release?.();
  await browser?.close();
  await Promise.all([close(a), close(b)]);
  await writeFile(resolve(out, 'acceptance.json'), JSON.stringify(result, null, 2));
}
