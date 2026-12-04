// Browser-side init script: observe exact vendor glyph names only. No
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
}

export function classifyGlyphEvidence(manifest, observed) {
  const retained = new Set(manifest.retained), removed = new Set(manifest.removed);
  return {
    retainedObserved: [...observed].filter(name => retained.has(name)).sort(),
    removedObserved: [...observed].filter(name => removed.has(name)).sort(),
  };
}
