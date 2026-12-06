import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import { validateIdentity, renderIndex, renderAngular, replaceIndexBlock, renderPrivatePush, replacePrivatePushBlock, writeProjectionIfChanged, singleQuotedLiteral } from './build-platform-institutional-identity.mjs';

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

test('unapproved communication cannot expose email addresses or change private push content',()=>{
  assert.equal(identity.communication.status,'UNCONFIGURED');
  assert.ok(Object.values(identity.communication.channels).every(value=>value===null));
  assert.throws(()=>validateIdentity({...identity,communication:{...identity.communication,channels:{...identity.communication.channels,support:'support@example.test'}}}));
  assert.throws(()=>validateIdentity({...identity,communication:{...identity.communication,status:'APPROVED'}}));
  assert.throws(()=>validateIdentity({...identity,communication:{...identity.communication,privatePush:{...identity.communication.privatePush,title:identity.displayName}}}));
  assert.match(renderAngular(identity),/PLATFORM_PUBLIC_CONTACTS: readonly InstitutionalPublicContact\[\] = Object.freeze\(\[\]\)/);
});
test('private push functions and worker projections are synchronized',()=>{
  const fn=readFileSync(new URL('../../functions/src/notifications/platform-private-push-content.generated.ts',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  const worker=readFileSync(new URL('../../src/assets/firebase-messaging-sw.js',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  assert.equal(fn,renderPrivatePush(identity));
  assert.equal(worker,replacePrivatePushBlock(worker,identity));
  assert.throws(()=>replacePrivatePushBlock(worker+'\nconst PRIVATE_PUSH_TITLE = "duplicate";',identity));
});
test('unchanged CRLF projections are not rewritten and changed projections preserve CRLF',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'institution-identity-'));
  try{
    const path=join(dir,'projection.txt');
    const original='first\r\nsecond\r\n';
    await writeFile(path,original,'utf8');
    assert.equal(await writeProjectionIfChanged(path,original,'first\nsecond\n'),false);
    assert.equal(await readFile(path,'utf8'),original);
    assert.equal(await writeProjectionIfChanged(path,original,'first\nchanged\n'),true);
    assert.equal(await readFile(path,'utf8'),'first\r\nchanged\r\n');
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('Functions projection uses single quotes and preserves string semantics',()=>{
  const output=renderPrivatePush(identity);
  assert.ok(output.includes("export const PRIVATE_PUSH_TITLE = 'Entretenimento';"));
  assert.ok(output.includes("export const PRIVATE_PUSH_BODY = 'Você tem uma nova notificação.';"));
  for(const value of ["d'água", 'a"b', 'a\\"b', "a\\'b", 'a\nb', 'a\u2028b', 'a\u2029b']){
    const literal=singleQuotedLiteral(value);
    assert.equal(literal[0],"'");
    assert.equal(literal.at(-1),"'");
    assert.equal(runInNewContext(literal),value);
  }
});
