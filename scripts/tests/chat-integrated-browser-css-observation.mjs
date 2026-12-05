// Browser-side init script: observe exact vendor class names only. No
// account data, element text, URLs or arbitrary classes are transmitted.
export function observeVendorGlyphs(names) {
  if (window.top !== window) return;
  const catalog = new Set(names), seen = new Set();
  const observe = value => {
    for (const token of (value ?? '').split(/\s+/)) {
      if (!catalog.has(token) || seen.has(token)) continue;
      seen.add(token);
      console.debug('[CSS candidate glyph] ' + token);
    }
  };
  const scan = node => {
    if (node.nodeType !== 1) return;
    observe(node.getAttribute('class'));
    for (const child of node.querySelectorAll('[class]')) observe(child.getAttribute('class'));
  };
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes') {
        observe(record.oldValue);
        observe(record.target.getAttribute('class'));
      } else {
        for (const node of record.addedNodes) scan(node);
      }
    }
  });
  observer.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true });
  if (document.documentElement) scan(document.documentElement);
  console.debug('[CSS candidate observer] ready');
}

export function classifyGlyphEvidence(manifest, observed) {
  const retained = new Set(manifest.retained), removed = new Set(manifest.removed);
  return {
    retainedObserved: [...observed].filter(name => retained.has(name)).sort(),
    removedObserved: [...observed].filter(name => removed.has(name)).sort(),
  };
}

// A separate page exercises the exact same mutation observer against the
// stylesheet actually served by the Angular candidate. Its controlled nodes
// must never enter the natural application observations.
export async function verifyBootstrapObserverControl(browser, base, manifest) {
  const retained = 'd-flex', removed = 'd-md-none';
  if (!manifest.retained.includes(retained) || !manifest.removed.includes(removed)) {
    throw new Error('Expected Bootstrap control classes are absent from the certified manifest');
  }
  const page = await browser.newPage({ viewport: { width: 992, height: 800 } });
  const observed = new Set();
  let ready = false;
  try {
    page.on('console', message => {
      const text = message.text();
      if (text === '[CSS candidate observer] ready') ready = true;
      const match = /^\[CSS candidate glyph\] ([a-z][a-z0-9-]*)$/.exec(text);
      if (match && [retained, removed].includes(match[1])) observed.add(match[1]);
    });
    await page.addInitScript(observeVendorGlyphs, [retained, removed]);
    await page.goto(base + '/login');
    await page.locator('#email').waitFor({ state: 'visible' });
    const display = await page.evaluate(({ retained, removed }) => {
      const fixture = document.createElement('div');
      fixture.setAttribute('aria-hidden', 'true');
      fixture.style.cssText = 'position:absolute;left:-10000px;top:0;pointer-events:none';
      const a = document.createElement('div'), b = document.createElement('div');
      a.className = retained;
      fixture.append(a, b);
      document.body.append(fixture);
      // Exercise both the child-list and attribute-mutation paths.
      b.classList.add(removed);
      return { retained: getComputedStyle(a).display, removed: getComputedStyle(b).display };
    }, { retained, removed });
    // Flush mutation microtasks and forwarded console messages.
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const evidence = classifyGlyphEvidence(manifest, observed);
    const passed = ready && display.retained === 'flex' && display.removed === 'block'
      && evidence.retainedObserved.includes(retained) && evidence.removedObserved.includes(removed);
    return { status: passed ? 'BOOTSTRAP_OBSERVER_CONTROL_PASSED' : 'BOOTSTRAP_OBSERVER_CONTROL_REJECTED', ready, display, ...evidence, synthetic: true };
  } finally { await page.context().close(); }
}

export function summarizeBootstrapRuntime(manifest, observed, observerDocuments, control) {
  const evidence = classifyGlyphEvidence(manifest, observed);
  const controlPassed = control?.status === 'BOOTSTRAP_OBSERVER_CONTROL_PASSED';
  let status = 'NATURAL_BOOTSTRAP_UTILITIES_OBSERVED';
  if (!controlPassed || !Number.isSafeInteger(observerDocuments) || observerDocuments < 1 || evidence.removedObserved.length) status = 'BOOTSTRAP_RUNTIME_REJECTED';
  else if (!evidence.retainedObserved.length) status = 'NO_NATURAL_BOOTSTRAP_UTILITY_MATCHES';
  return { status, observerDocuments, controlPassed, ...evidence, note: 'Controlled probe is independent of natural application coverage; zero natural matches is not full route certification.' };
}
