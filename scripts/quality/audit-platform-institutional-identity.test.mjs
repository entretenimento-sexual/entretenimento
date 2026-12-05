import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyPath, findReferences } from './audit-platform-institutional-identity.mjs';
const identity={displayName:'Marca Teste',canonicalUrl:'https://example.test/',logoPath:'assets/logo.png'};
test('inventory distinguishes generated, versioned legal, test and environment files',()=>{
  assert.equal(classifyPath('src/index.html'),'GENERATED');
  assert.equal(classifyPath('src/app/footer/legal-footer/termos-e-condicoes/termos-e-condicoes.component.html'),'VERSIONED_LEGAL_REVIEW');
  assert.equal(classifyPath('src/app/test.spec.ts'),'TEST_FIXTURE');
  assert.equal(classifyPath('src/environments/environment.prod.ts'),'ENVIRONMENT_REVIEW');
  assert.equal(classifyPath('src/app/other.component.html'),'REVIEW');
});
test('inventory identifies aliases without reporting source snippets or generic technical names',()=>{
  const rows=findReferences('projectId: entretenimento-sexual\nSEXO É O LIMITE\nMarca Teste\nhttps://example.test/a\nassets/logo.png',identity);
  assert.deepEqual(rows,[{line:2,kinds:['LEGAL_LEGACY_NAME']},{line:3,kinds:['CURRENT_NAME']},{line:4,kinds:['CANONICAL_URL']},{line:5,kinds:['LOGO_ASSET']}]);
  assert.ok(findReferences('Entretenimento Sexual',identity).length===1);
});
