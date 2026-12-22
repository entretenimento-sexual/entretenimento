import { execFileSync } from 'node:child_process';
import { consumers, dependencyIndex } from './scoring-consumers.mjs';
import ts from 'typescript';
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

function checkMediaPaths(paths, entries) {
  const duplicates = paths.filter(path =>
    entries.some(([entry]) => entry === path.replace('media/application/', 'scoring/media/')));
  assert.deepEqual(duplicates, [], 'Unexpected media policy outside the scoring core');
}

test('scoring inventory covers both source trees once without media adapters', () => {
  checkInventory(rows, roots.flatMap(sources));
  checkMediaPaths(sources('functions/src/media/application/'), rows);
});

test('documented entry points exist', () => {
  for (const [path, symbol] of rows) {
    const source = read(path);
    assert.match(symbol, /^[a-zA-Z_]\w*$/);
    const declarations = [...source.matchAll(/^export\s+(?:async\s+)?(?:function|class|const)\s+(\w+)/gm)];
    assert.ok(declarations.some(match => match[1] === symbol), path + ' missing ' + symbol);
  }
});

test('rejects omissions, repeated paths and duplicate media policies', () => {
  const path = roots[0] + 'example.ts';
  const entry = [path, 'example', 'local', 'fixture'];
  assert.throws(() => checkInventory([], [path]), /differs/);
  assert.throws(() => checkInventory([entry, entry], [path]), /Duplicate/);
  assert.throws(() => checkMediaPaths(['functions/src/media/application/example.ts'],
    [['functions/src/scoring/media/example.ts']]), /Unexpected media policy/);
});

test('consumer graph handles aliases, barrels, tests, repeated edges and cycles', () => {
  const graph = dependencyIndex(new Map([
    ['src/app/policy.ts', ['./service']],
    ['src/app/bridge/index.ts', ['../policy.js', '../policy']],
    ['src/app/service.ts', ['@app/bridge']],
    ['src/app/service.spec.ts', ['./service']],
    ['src/app/unrelated.ts', ['external']],
  ]), { '@app/*': ['./src/app/*'] });
  assert.deepEqual(consumers(graph, 'src/app/policy.ts'), {
    direct: ['src/app/bridge/index.ts'],
    indirect: [
      ['src/app/service.ts', 'src/app/bridge/index.ts', 'src/app/policy.ts'],
      ['src/app/service.spec.ts', 'src/app/service.ts', 'src/app/bridge/index.ts', 'src/app/policy.ts'],
    ],
  });
});

const application = 'functions/src/media/application/';
const videoPolicies = ['video-audience-score', 'video-retention-score'];
const retiredModules = ['media-engagement-score', 'media-audience-score', 'media-trend-score-shadow.policy', ...videoPolicies];

function checkedDependencyIndex(imports, aliases) {
  // Keep deleted targets visible to the resolver so dangling imports cannot disappear.
  const candidates = new Map(imports);
  const retired = retiredModules.map(name => application + name + '.ts');
  for (const path of retired) {
    assert.ok(!imports.has(path), 'Retired adapter restored: ' + path);
    candidates.set(path, []);
  }
  const incoming = dependencyIndex(candidates, aliases);
  for (const path of retired) {
    assert.deepEqual([...incoming.get(path)], [], 'Retired adapter import: ' + path);
    incoming.delete(path);
  }
  return incoming;
}

for (const name of retiredModules) {
  test(name + ' rejects restored files and dangling imports', () => {
    const owner = application + 'example.ts';
    const retired = application + name + '.ts';
    assert.throws(() => checkedDependencyIndex(new Map([[retired, []]]), {}), /adapter restored/);
    for (const extension of ['', '.js', '.ts']) {
      const files = new Map([[owner, ['./' + name + extension]]]);
      assert.throws(() => checkedDependencyIndex(files, {}), /Retired adapter import/);
    }
    const policy = 'functions/src/scoring/media/' + name + '.ts';
    const graph = checkedDependencyIndex(new Map([[owner, ['../../scoring/media/' + name]], [policy, []]]), {});
    assert.deepEqual([...graph.get(policy)], [owner]);
    assert.ok(!graph.has(retired));
  });
}

const trendPolicy = 'functions/src/scoring/media/media-trend-score-shadow.policy.ts';
const trendOwners = [
  application + 'media-trend-score-shadow-observation.service.ts',
  application + 'media-trend-score-shadow.policy.test.ts',
];

function checkTrendOwners(incoming) {
  assert.deepEqual(incoming.get(trendPolicy), new Set(trendOwners),
    'OBSERVE_ONLY requires direct imports only from the observation service and policy test');
}

test('trend policy rejects a new runtime consumer or missing direct service import', () => {
  const graph = new Map([[trendPolicy, new Set(trendOwners)]]);
  checkTrendOwners(graph);
  graph.get(trendPolicy).add(application + 'get-public-media-discovery.handler.ts');
  assert.throws(() => checkTrendOwners(graph), /OBSERVE_ONLY/);
  graph.set(trendPolicy, new Set([trendOwners[1]]));
  assert.throws(() => checkTrendOwners(graph), /OBSERVE_ONLY/);
});

function checkVideoOwners(incoming) {
  for (const name of videoPolicies) {
    const owners = incoming.get('functions/src/scoring/media/' + name + '.ts');
    for (const consumer of ['record-video-view.handler.ts', 'record-video-retention.handler.ts', name + '.test.ts']) {
      assert.ok(owners?.has(application + consumer), consumer + ' must import the canonical ' + name);
    }
  }
}

test('video handlers and tests must retain their direct policy imports', () => {
  const graph = new Map(videoPolicies.map(name => ['functions/src/scoring/media/' + name + '.ts', new Set([
    application + 'record-video-view.handler.ts',
    application + 'record-video-retention.handler.ts',
    application + name + '.test.ts',
  ])]));
  checkVideoOwners(graph);
  for (const owners of graph.values()) {
    for (const owner of [...owners]) {
      owners.delete(owner);
      assert.throws(() => checkVideoOwners(graph), /must import the canonical/);
      owners.add(owner);
    }
  }
});

const engagementPolicy = 'functions/src/scoring/media/media-engagement-score.ts';
const engagementConsumers = [
  'functions/src/account_lifecycle/account-shared-publication-anonymization.firestore.ts',
  'functions/src/media/application/manage-photo-comment.handler.ts',
  'functions/src/media/application/manage-video-comment.handler.ts',
  'functions/src/media/application/rate-photo.handler.ts',
  'functions/src/media/application/rate-video.handler.ts',
  'functions/src/media/application/record-video-retention.handler.ts',
  'functions/src/media/application/record-video-view.handler.ts',
  'functions/src/media/application/report-video-content.handler.ts',
  'functions/src/media/application/review-video-content-report.handler.ts',
  'functions/src/media/application/toggle-photo-reaction.handler.ts',
  'functions/src/media/application/toggle-video-reaction.handler.ts',
  'functions/src/media/application/media-engagement-score.test.ts',
  'functions/src/scoring/media/media-engagement-score.test.ts',
];

function checkEngagementOwners(incoming) {
  const owners = incoming.get(engagementPolicy);
  for (const owner of engagementConsumers) {
    assert.ok(owners?.has(owner), 'Missing direct engagement import: ' + owner);
  }
}

test('requires direct engagement imports including account anonymization and both tests', () => {
  const owners = new Set(engagementConsumers);
  const graph = new Map([[engagementPolicy, owners]]);
  checkEngagementOwners(graph);
  for (const path of engagementConsumers) {
    owners.delete(path);
    assert.throws(() => checkEngagementOwners(graph), /Missing direct engagement import/);
    owners.add(path);
  }
});

// R1.7.8: approval to rank a profile is separate from local presentation.
// Keep this list independent of the generated consumer report.
const profileBoundaries = new Map([
  ['functions/src/scoring/profile/profile-compatibility.server.ts', [
    'functions/src/discovery/get-public-profiles-page.handler.ts',
  ]],
  ['functions/src/scoring/profile/profile-engagement-score.ts', [
    'functions/src/media/application/public-profile-media-metrics.ts',
    'functions/src/media/application/record-photo-view.handler.ts',
    'functions/src/media/application/record-video-view.handler.ts',
  ]],
  ['src/app/scoring/profile/discovery-profile-score.utils.ts', [
    'src/app/dashboard/discovery/application/discovery-card-enrichment.service.ts',
  ]],
  ['src/app/scoring/profile/profile-compatibility-preview-score.ts', [
    'src/app/preferences/services/compatibility-preview.service.ts',
  ]],
  ['src/app/scoring/profile/profile-compatibility.util.ts', [
    'src/app/core/utils/discovery/profile-type-preference-filter.util.ts',
    'src/app/dashboard/discovery/application/discovery-card-enrichment.service.ts',
  ]],
  ['src/app/scoring/profile/profile-contextual-compatibility-score.ts', [
    'src/app/dashboard/discovery/application/discovery-card-enrichment.service.ts',
  ]],
  ['src/app/scoring/profile/profile-preference-affinity-score.ts', [
    'src/app/core/utils/discovery/profile-type-preference-filter.util.ts',
  ]],
]);

function checkProfileBoundaries(incoming) {
  for (const [policy, owners] of profileBoundaries) {
    const actual = [...(incoming.get(policy) ?? [])].filter(path => !/\.(?:spec|test)\.[cm]?[jt]s$/.test(path)
      && !path.startsWith('scripts/tests/'));
    assert.deepEqual(new Set(actual), new Set(owners), 'Unexpected profile consumers: ' + policy);
  }
}

test('profile scoring rejects a second ranking path or a missing compatibility decision', () => {
  const graph = new Map([...profileBoundaries].map(([policy, owners]) => [policy, new Set(owners)]));
  checkProfileBoundaries(graph);
  for (const [policy, owners] of graph) {
    const sample = [...owners][0];
    owners.delete(sample);
    assert.throws(() => checkProfileBoundaries(graph), /Unexpected profile consumers/);
    owners.add(sample);
    const extra = 'functions/src/promotion-boost/fixture.ts';
    owners.add(extra);
    assert.throws(() => checkProfileBoundaries(graph), /Unexpected profile consumers/);
    owners.delete(extra);
    owners.add(policy.replace(/\.ts$/, '.spec.ts'));
  }
  checkProfileBoundaries(graph);
});

function moduleReferences(source) {
  return ts.preProcessFile(source, true, true).importedFiles.map(item => item.fileName);
}

test('module scanning separates import syntax from comments', () => {
  assert.deepEqual(moduleReferences([
    "// import './ignored';",
    "import type { A } from './types';",
    "export * from './policy';",
    "import './service';",
  ].join('\n')), ['./types', './policy', './service']);
});

test('trace scoring consumers and literal regional collection references', () => {
  const config = ts.parseConfigFileTextToJson('tsconfig.json', read('tsconfig.json'));
  assert.equal(config.error, undefined);
  const paths = execFileSync('git', ['ls-files', '-z', '--', 'src', 'functions/src', 'scripts'],
    { cwd: root, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 })
    .split('\0').filter(path => /\.(?:ts|js|cjs|mjs)$/.test(path) && !path.endsWith('.d.ts'));
  const imports = new Map();
  const regional = [];
  // Reuse the tracked source pass. A reference is evidence for review, not
  // proof of a read, a relationship or permission to expose a profile.
  const uidReferences = new Map();
  const uidPatterns = {
    callable: /['"`]getPublicProfilesPage['"`]/,
    projection: /['"`]\/?public_profiles(?:\/|['"`])/,
    lookup: /\.getPublicProfileByUid\$\s*\(/,
    context: /\.readContextual(?:Profiles|Friends)\$\s*\(/,
    batch: /\.readByUids\$\s*\(/,
  };
  for (const path of paths) {
    const source = read(path);
    imports.set(path, moduleReferences(source));
    if (path.startsWith('src/') && !/\.(?:test|spec)\.[cm]?[jt]s$/.test(path)) {
      const hits = Object.keys(uidPatterns).filter(key => uidPatterns[key].test(source));
      if (hits.length) uidReferences.set(path, hits);
    }
    if (path !== 'scripts/quality/check-scoring-inventory.test.mjs' && source.includes('regional_hot_places')) {
      regional.push(path);
    }
  }
  const incoming = checkedDependencyIndex(imports, config.config.compilerOptions.paths);
  const boundary = 'src/app/core/services/discovery/public-profile-read-boundary.service.ts';
  const repository = 'src/app/dashboard/discovery/data-access/discovery-public-profiles.repository.ts';
  const facade = 'src/app/dashboard/discovery/application/discovery-public-profiles.facade.ts';
  const discovery = 'src/app/core/services/discovery/public-profile-discovery.service.ts';
  for (const [path, hits] of uidReferences) {
    console.log('[SCORING-R1.7.11] reference', path, hits.join(','));
  }
  for (const path of [boundary, discovery, repository]) {
    const owners = consumers(incoming, path).direct.filter(p => p.startsWith('src/') && !/\.(?:spec|test)\.ts$/.test(p));
    console.log('[SCORING-R1.7.11] imports', path, JSON.stringify(owners));
  }
  assert.ok(uidReferences.get(boundary)?.includes('callable'), 'Missing profile callable boundary');
  assert.ok(uidReferences.get(facade)?.includes('context'), 'Review contextual hydration inventory');
  assert.ok(incoming.get(boundary)?.has(repository), 'Contextual repository must use the shared boundary');
  checkTrendOwners(incoming);
  checkVideoOwners(incoming);
  checkEngagementOwners(incoming);
  checkProfileBoundaries(incoming);
  const photoPolicy = 'functions/src/scoring/media/media-audience-score.ts';
  for (const owner of ['record-photo-view.handler.ts', 'media-engagement-score.test.ts']) {
    assert.ok(incoming.get(photoPolicy)?.has('functions/src/media/application/' + owner),
      'Expected direct import of the canonical audience policy in ' + owner);
  }
  const isTest = path => /\.(?:test|spec)\.[cm]?[jt]s$/.test(path) || path.startsWith('scripts/tests/');
  for (const [path, , role] of rows) {
    assert.ok(incoming.has(path), 'Untracked scoring entry: ' + path);
    const { direct, indirect } = consumers(incoming, path);
    const testCount = indirect.filter(chain => isTest(chain[0])).length;
    console.log('[SCORING-R1.7.2] imports', JSON.stringify({
      path, role, direct: direct.filter(owner => !isTest(owner)), tests: direct.filter(isTest),
      indirect: indirect.length - testCount, indirectTests: testCount,
      example: indirect.find(chain => !isTest(chain[0])),
    }));
  }
  assert.ok(regional.includes('src/app/core/services/places/hot-places.service.ts'));
  assert.ok(regional.includes('scripts/dev/seed-regional-hot-places.mjs'));
  console.log('[SCORING-R1.7.2] regional references', JSON.stringify(regional));
});
