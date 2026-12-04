import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const cli = fileURLToPath(new URL('../../node_modules/@angular/cli/package.json', import.meta.url));
if (existsSync(cli)) {
  const { generateVendorCss } = await import('./generate-vendor-css.mjs');
  generateVendorCss();
} else {
  console.log('[vendor-css] Angular CLI absent; frontend catalog not generated.');
}
