// Static module dependencies, including type-only references. No application code is executed.
import { posix } from 'node:path';

export function dependencyIndex(files, aliases) {
  const incoming = new Map([...files.keys()].map(path => [path, new Set()]));
  for (const [owner, imports] of files) {
    for (const specifier of imports) {
      const candidates = [];
      if (specifier.startsWith('.')) {
        candidates.push(posix.join(posix.dirname(owner), specifier));
      } else {
        for (const [pattern, destinations] of Object.entries(aliases)) {
          if (!pattern.endsWith('/*') || !specifier.startsWith(pattern.slice(0, -1))) continue;
          const rest = specifier.slice(pattern.length - 1);
          for (const dest of destinations) candidates.push(posix.normalize(dest.replace('*', rest)));
        }
      }
      for (const candidate of candidates) {
        const stem = candidate.replace(/\.js$/, '');
        const target = [candidate, stem + '.ts', stem + '/index.ts', stem + '.js', stem + '/index.js']
          .find(path => incoming.has(path));
        if (!target) continue;
        incoming.get(target).add(owner);
        break;
      }
    }
  }
  return incoming;
}

// Breadth first traversal keeps one shortest witness per importer, even through cycles.
export function consumers(incoming, target) {
  const seen = new Set([target]);
  const queue = [[target]];
  const direct = [];
  const indirect = [];
  for (const chain of queue) {
    for (const owner of incoming.get(chain[0])) {
      if (seen.has(owner)) continue;
      seen.add(owner);
      const next = [owner, ...chain];
      queue.push(next);
      if (chain.length === 1) direct.push(owner);
      else indirect.push(next);
    }
  }
  return { direct, indirect };
}
