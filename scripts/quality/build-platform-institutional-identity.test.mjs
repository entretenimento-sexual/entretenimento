import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateIdentity, renderIndex, renderAngular, replaceIndexBlock } from './build-platform-institutional-identity.mjs';

const identity = JSON.parse(readFileSync(new URL('../../config/platform-institutional-identity.json', import.meta.url), 'utf8'));
test('canonical provisional identity keeps the 18+ classification', () => {
  assert.equal(validateIdentity(identity), identity);
  assert.throws(() => validateIdentity({...identity, minimumAge: 16}));
  assert.throws(() => validateIdentity({...identity, brandStatus: 'APPROVED'}));
  assert.throws(() => validateIdentity({...identity, canonicalUrlStatus: 'VERIFIED'}));
});
test('canonical URL and logo reject unsafe paths', () => {
  for (const canonicalUrl of ['http://example.test/', 'https://user:secret@example.test/', 'https://example.test/a', 'https://example.test/?x=1']) {
    assert.throws(() => validateIdentity({...identity, canonicalUrl}));
  }
  for (const logoPath of ['https://example.test/logo.png', 'assets/../secret.png', '/assets/logo.png']) {
    assert.throws(() => validateIdentity({...identity, logoPath}));
  }
});
test('one name generates all display names and escapes HTML metadata', () => {
  const candidate = {...identity, displayName: 'Marca & <Teste> "1"'};
  const html = renderIndex(candidate);
  const angular = renderAngular(candidate);
  assert.ok(html.includes('Marca &amp; &lt;Teste&gt; &quot;1&quot;'));
  assert.ok(html.includes('name="restricted-to" content="18"'));
  assert.ok(angular.includes(JSON.stringify(candidate.displayName)));
  assert.ok(angular.includes(JSON.stringify('Logotipo de '+candidate.displayName)));
});
test('regeneration is idempotent and preserves unrelated content', () => {
  const start = '<head>\n  <meta charset="utf-8" />\n';
  const end = '\n  <script>/* unrelated */</script>\n</head>';
  const initial = start+renderIndex(identity)+end;
  const next = replaceIndexBlock(initial, {...identity, displayName: 'Marca de teste'});
  assert.ok(next.startsWith(start));
  assert.ok(next.endsWith(end));
  assert.equal(replaceIndexBlock(next, {...identity, displayName: 'Marca de teste'}), next);
  assert.notEqual(next, initial);
  assert.throws(() => replaceIndexBlock(start+end, identity));
  assert.throws(() => replaceIndexBlock(initial+'\n'+renderIndex(identity), identity));
  assert.throws(() => replaceIndexBlock(initial+'\n<title>Independente</title>', identity));
});
test('committed projections match the canonical source', () => {
  const index = readFileSync(new URL('../../src/index.html', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const angular = readFileSync(new URL('../../src/app/core/domain/platform-identity/platform-institutional-identity.generated.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.equal(index, replaceIndexBlock(index, identity));
  assert.equal(angular, renderAngular(identity));
});

test('changing only the display name also changes the SEO description', () => {
  const candidate = {...identity, displayName: 'Marca de teste'};
  const html = renderIndex(candidate);
  assert.ok(html.includes('name="description" content="Marca de teste '+identity.descriptionSuffix+'"'));
  assert.ok(!html.includes('Entretenimento Sexual é a plataforma'));
  assert.throws(() => validateIdentity({...identity, socialDescription: 'Conheça Sexo é o Limite'}));
  assert.throws(() => validateIdentity({...candidate, descriptionSuffix: 'Entretenimento Sexual é uma marca'}));
});
