import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { generateVendorCss } from '../quality/generate-vendor-css.mjs';

assert.equal(process.env.CI, 'true');
assert.equal(process.env.GITHUB_ACTIONS, 'true');
assert.equal(process.env.CHAT_BROWSER_CSS_CANDIDATE, 'true');
const out = process.env.CHAT_BROWSER_ARTIFACTS;
assert.ok(out, 'Browser artifact directory required');
const manifest = generateVendorCss();
assert.equal(manifest.status, 'REDUCED_CATALOG');
mkdirSync(out, { recursive: true });
writeFileSync(path.join(out, 'css-candidate-manifest.json'), JSON.stringify({ ...manifest, status: 'CANDIDATE_ONLY' }, null, 2) + '\n');
