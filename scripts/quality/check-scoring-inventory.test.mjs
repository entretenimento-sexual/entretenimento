import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const roots = ['functions/src/scoring/', 'src/app/scoring/'];
const rows = read('functions/src/scoring/AUTHORITIES.md').split(/\r?\n/)
  .filter(line => line.startsWith('| `'))
  .map(line => line.split('|').slice(1, -1).map(value => value.trim().replaceAll('`', '')));

function sources(dir) {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap(entry => {
    const path = dir + entry.name;
    if (entry.isDirectory()) return sources(path + '/');
    return entry.isFile() && path.endsWith('.ts') && !/\.(?:test|spec|d)\.ts$/.test(path) ? [path] : [];
  });
}

function checkInventory(entries, sourcesOnDisk) {
  const seen = new Set();
  for (const row of entries) {
    assert.ok(row.length === 4 && row.every(Boolean), 'Incomplete inventory entry: ' + row);
    const [path] = row;
    assert.ok(!seen.has(path), 'Duplicate module: ' + path);
    seen.add(path);
  }
  const registered = [...seen].filter(path => roots.some(dir => path.startsWith(dir)));
  assert.deepEqual(registered.sort(), [...sourcesOnDisk].sort(), 'Scoring inventory differs from source tree');
}

function checkFacade(path, source) {
  const name = path.split('/').at(-1).slice(0, -3);
  assert.equal(source.trim(), "export * from '../../scoring/media/" + name + "';", path);
  assert.ok(rows.some(([target]) => target === 'functions/src/scoring/media/' + name + '.ts'));
}

test('scoring inventory covers both source trees once', () => {
  checkInventory(rows, roots.flatMap(sources));
  const adapters = sources('functions/src/media/application/').filter(path =>
    rows.some(([entry]) => entry === path.replace('media/application/', 'scoring/media/')));
  assert.deepEqual(rows.filter(row => row[2] === 'Adaptador').map(row => row[0]).sort(), adapters.sort());
});

test('documented entry points exist and compatibility files only re-export', () => {
  for (const [path, symbol, role] of rows) {
    const source = read(path);
    if (role === 'Adaptador') {
      assert.equal(symbol, '*');
      checkFacade(path, source);
    } else {
      assert.match(symbol, /^[a-zA-Z_]\w*$/);
      const declarations = [...source.matchAll(/^export\s+(?:async\s+)?(?:function|class|const)\s+(\w+)/gm)];
      assert.ok(declarations.some(match => match[1] === symbol), path + ' missing ' + symbol);
    }
  }
});

test('rejects omissions, repeated paths and logic in a facade', () => {
  const path = roots[0] + 'example.ts';
  const entry = [path, 'example', 'local', 'fixture'];
  assert.throws(() => checkInventory([], [path]), /differs/);
  assert.throws(() => checkInventory([entry, entry], [path]), /Duplicate/);
  const facade = rows.find(row => row[2] === 'Adaptador');
  if (facade) assert.throws(() => checkFacade(facade[0], read(facade[0]) + '\nexport const extra = 1;'), assert.AssertionError);
});
