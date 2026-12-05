import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

export const responsiveWidths = [360, 575, 576, 767, 768, 991, 992, 1199, 1200, 1399, 1400];
export function compareResponsiveSamples(baseline, candidate) {
  assert.equal(baseline.length, candidate.length);
  const mismatches = [];
  for (let i = 0; i < baseline.length; i++) {
    assert.equal(baseline[i].key, candidate[i].key);
    if (JSON.stringify(baseline[i].values) !== JSON.stringify(candidate[i].values)) mismatches.push({ key: baseline[i].key, baseline: baseline[i].values, candidate: candidate[i].values });
  }
  return mismatches;
}
export async function verifyBootstrapParity({ original, candidate, retained, playwrightPath }) {
  assert.ok(playwrightPath && retained.length, 'Playwright and retained utility catalog required');
  const { chromium } = await import(pathToFileURL(playwrightPath).href);
  const browser = await chromium.launch({ headless: true });
  const properties = ['display','width','height','marginTop','marginRight','marginBottom','marginLeft','paddingTop','paddingRight','paddingBottom','paddingLeft','rowGap','columnGap','flexDirection','flexWrap','flexGrow','flexShrink','flexBasis','justifyContent','alignItems','alignContent','alignSelf','order','float','--bs-gutter-x','--bs-gutter-y'];
  async function sample(css) {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    try {
      await page.route('**/*', route => route.abort());
      await page.setContent('<!doctype html><html><body><main id="fixture"></main></body></html>');
      await page.addStyleTag({ content: css });
      await page.evaluate(names => {
        const fixture = document.querySelector('#fixture');
        for (const name of names) {
          const wrapper = document.createElement('div');
          wrapper.className = 'row';
          wrapper.style.width = '300px';
          const item = document.createElement('div');
          item.dataset.utility = name;
          item.className = name;
          for (let i = 0; i < 2; i++) {
            const child = document.createElement('div');
            child.textContent = 'fixture';
            item.append(child);
          }
          wrapper.append(item);
          fixture.append(wrapper);
        }
      }, retained);
      const rows = [];
      for (const width of responsiveWidths) {
        await page.setViewportSize({ width, height: 800 });
        for (const direction of ['ltr', 'rtl']) {
          const values = await page.evaluate(({ props, direction }) => {
            document.documentElement.dir = direction;
            return [...document.querySelectorAll('[data-utility]')].map(item => {
              const read = element => {
                const style = getComputedStyle(element);
                return props.map(prop => prop.startsWith('--') ? style.getPropertyValue(prop) : style[prop]);
              };
              return { name: item.dataset.utility, values: [read(item), ...[...item.children].map(read)] };
            });
          }, { props: properties, direction });
          for (const row of values) rows.push({ key: width + ':' + direction + ':' + row.name, values: row.values });
        }
      }
      return rows;
    } finally { await page.close(); }
  }
  try {
    const baseline = await sample(original);
    const reduced = await sample(candidate);
    assert.equal(baseline.length, retained.length * responsiveWidths.length * 2);
    const mismatches = compareResponsiveSamples(baseline, reduced);
    return { status: mismatches.length ? 'RESPONSIVE_FIXTURE_REJECTED' : 'RESPONSIVE_FIXTURE_PARITY_PASSED', cases: baseline.length, retainedClasses: retained.length, widths: responsiveWidths, directions: ['ltr','rtl'], mismatches, note: 'Synthetic Bootstrap utility computed styles; not full visual route parity.' };
  } finally { await browser.close(); }
}
