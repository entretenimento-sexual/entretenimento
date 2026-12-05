import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { reduceBootstrapUtilities } from './experiment-bootstrap-utilities.mjs';

export function bootstrapRemovedDigest(names) {
  return createHash('sha256').update([...names].sort().join('\n')).digest('hex');
}

// The certified removal set is fixed for the locked vendor version.
// New textual consumers can only shrink that set; they cannot expand it.
export function generateBootstrapCatalog(css, tokens, policy, version, full = false) {
  if (full) return { css, status: 'FULL_BOOTSTRAP_FALLBACK', retained: [...policy.retained].sort(), removed: [], removedRules: 0 };
  assert.equal(version, policy.version, 'Bootstrap version changed: review certified utilities or enable explicit full fallback');
  assert.equal(policy.retained.length, new Set(policy.retained).size, 'Duplicate certified utility');
  const certified = reduceBootstrapUtilities(css, new Set(policy.retained));
  assert.deepEqual(certified.partiallyRemoved, [], 'Partial removal in certified Bootstrap catalog');
  assert.equal(certified.removed.length, policy.removedCount, 'Certified Bootstrap removal count changed');
  assert.equal(bootstrapRemovedDigest(certified.removed), policy.removedSha256, 'Certified Bootstrap removal set changed');
  const allowed = new Set(certified.removed);
  const result = reduceBootstrapUtilities(css, new Set([...tokens, ...policy.retained]));
  assert.deepEqual(result.partiallyRemoved, [], 'Partial Bootstrap utility removal requires review');
  for (const name of result.removed) assert.ok(allowed.has(name), 'Uncertified Bootstrap removal: ' + name);
  const removed = new Set(result.removed);
  const retained = [...new Set([...policy.retained, ...certified.removed.filter(name => !removed.has(name))])].sort();
  return { css: result.css, status: 'REDUCED_BOOTSTRAP_CATALOG', retained, removed: result.removed, removedRules: result.removedRules };
}
