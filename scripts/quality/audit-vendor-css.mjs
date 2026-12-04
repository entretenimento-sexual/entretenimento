import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

// PostCSS is already installed by the locked Vite dependency.
const { parse } = createRequire(import.meta.url)('postcss');
const vendors = [
  'node_modules/bootstrap/dist/css/bootstrap.min.css',
  'node_modules/@fortawesome/fontawesome-free/css/fontawesome.css',
  'node_modules/@fortawesome/fontawesome-free/css/solid.css',
  'node_modules/@fortawesome/fontawesome-free/css/brands.css',
];

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(file) : entry.isFile() && /\.(?:html|[cm]?[jt]sx?|css|scss|sass|json|svg)$/i.test(file) ? [file] : [];
  });
}

export function collectUsage(files) {
  const tokens = new Set();
  const dynamicFiles = [];
  for (const { name, source } of files) {
    for (const match of source.matchAll(/[\w-]+/g)) tokens.add(match[0]);
    if (/\bngClass\b|\[class(?:\.|\])|\bclassList\b|\b(?:addClass|removeClass|setAttribute)\s*\(|class\s*=\s*["'][^"']*\{\{|\bclassName\b/.test(source)) dynamicFiles.push(name);
  }
  return { tokens, dynamicFiles: dynamicFiles.sort() };
}

export function inventoryVendor(css, tokens) {
  const classes = new Set();
  const candidates = [];
  let uncertainRules = 0;
  parse(css).walkRules(rule => {
    // Escapes, attributes and functional pseudo-classes need semantic review.
    const branches = rule.selectors.map(selector => ({
      selector,
      classes: [...selector.matchAll(/\.([_a-zA-Z][_a-zA-Z0-9-]*)/g)].map(m => m[1]),
    }));
    for (const branch of branches) for (const name of branch.classes) classes.add(name);
    if (/[\\[\(]/.test(rule.selector)) { uncertainRules++; return; }
    // Every alternative must contain an unreferenced class. A shared rule with
    // even one referenced or classless alternative is not a candidate.
    if (branches.length && branches.every(branch => branch.classes.some(name => !tokens.has(name)))) {
      candidates.push({ selector: rule.selector, line: rule.source.start.line, sourceBytes: Buffer.byteLength(rule.toString()) });
    }
  });
  const unreferencedClasses = [...classes].filter(name => !tokens.has(name)).sort();
  return {
    declaredClasses: classes.size,
    referencedClasses: classes.size - unreferencedClasses.length,
    unreferencedClasses,
    uncertainRules,
    candidateSourceBytes: candidates.reduce((sum, item) => sum + item.sourceBytes, 0),
    candidates,
  };
}

export function initialCssContributions(stats) {
  const matches = Object.entries(stats.outputs ?? {}).filter(([name]) => /(?:^|[/\\])styles(?:-[\w]+)?\.css$/.test(name));
  if (matches.length !== 1) throw new Error('Expected exactly one global styles output');
  const [, output] = matches[0];
  if (!Number.isSafeInteger(output.bytes) || output.bytes < 0 || !output.inputs) throw new Error('Invalid global CSS stats');
  const contributions = new Map();
  for (const [name, input] of Object.entries(output.inputs)) {
    if (!Number.isSafeInteger(input.bytesInOutput) || input.bytesInOutput < 0) throw new Error('Invalid CSS contribution: ' + name);
    contributions.set(name.replaceAll('\\', '/'), input.bytesInOutput);
  }
  return { bytes: output.bytes, contributions };
}

function run(statsPath, reportPath) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const files = ['src', 'node_modules/@ng-bootstrap/ng-bootstrap/fesm2022'].flatMap(dir => walk(path.join(root, dir)));
  const { tokens, dynamicFiles } = collectUsage(files.map(file => ({ name: path.relative(root, file).replaceAll('\\', '/'), source: readFileSync(file, 'utf8') })));
  const { bytes, contributions } = initialCssContributions(JSON.parse(readFileSync(statsPath, 'utf8')));
  const report = { status: 'REVIEW_REQUIRED', sourceFiles: files.length, dynamicFiles, initialCssBytes: bytes,
    note: 'Textual candidates only; dynamic/external consumers may be missed. Source bytes are not bundle savings. No CSS is removed.',
    vendors: vendors.map(file => {
      if (!contributions.has(file)) throw new Error('Missing expected vendor contribution: ' + file);
      return { file, bytesInOutput: contributions.get(file), ...inventoryVendor(readFileSync(path.join(root, file), 'utf8'), tokens) };
    }),
  };
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, sourceFiles: report.sourceFiles, dynamicFiles: dynamicFiles.length, initialCssBytes: bytes, vendors: report.vendors.map(({ file, bytesInOutput, declaredClasses, referencedClasses, candidateSourceBytes, candidates }) => ({ file, bytesInOutput, declaredClasses, referencedClasses, candidateSourceBytes, candidateRules: candidates.length })) }, null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [statsPath, reportPath] = process.argv.slice(2);
  if (!statsPath || !reportPath) throw new Error('Usage: node audit-vendor-css.mjs <stats.json> <report.json>');
  run(statsPath, reportPath);
}
