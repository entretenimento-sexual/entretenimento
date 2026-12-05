import { readFile, readdir } from 'node:fs/promises';
import { resolve, relative, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PROJECTED = new Set(['src/index.html', 'src/app/core/domain/platform-identity/platform-institutional-identity.generated.ts']);
const VERSIONED_LEGAL = new Set([
  'src/app/footer/legal-footer/termos-e-condicoes/termos-e-condicoes.component.html',
  'src/app/footer/legal-footer/politica-de-privacidade/politica-de-privacidade.component.html',
  'src/app/footer/legal-footer/politica-de-cookies/politica-de-cookies.component.html',
]);
const TEXT_EXTENSIONS = new Set(['.html','.ts','.js','.mjs','.json','.css','.scss','.txt','.webmanifest']);
const fold = value => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function classifyPath(path) {
  if (PROJECTED.has(path)) return 'GENERATED';
  if (VERSIONED_LEGAL.has(path)) return 'VERSIONED_LEGAL_REVIEW';
  if (/(?:\.spec|\.test)\.[^/]+$/.test(path) || /(?:^|\/)(?:visual-validation|test|tests)\//.test(path)) return 'TEST_FIXTURE';
  if (path.startsWith('src/environments/')) return 'ENVIRONMENT_REVIEW';
  return 'REVIEW';
}
export function findReferences(content, identity) {
  const tokens = [
    ['LEGACY_NAME','Entretenimento Sexual'],
    ['LEGAL_LEGACY_NAME','Sexo é o Limite'],
    ['CURRENT_NAME',identity.displayName],
    ['CANONICAL_URL',identity.canonicalUrl.replace(/\/$/,'')],
    ['LOGO_ASSET',identity.logoPath.split('/').at(-1)],
  ];
  const unique = new Map(tokens.map(([kind,token])=>[fold(token),kind]));
  const rows=[];
  for (const [i,line] of content.split(/\r?\n/).entries()) {
    const value=fold(line);
    const kinds=[...unique].filter(([token])=>token&&value.includes(token)).map(([,kind])=>kind);
    if(kinds.length) rows.push({line:i+1,kinds});
  }
  return rows;
}
async function* walk(path) {
  for (const entry of await readdir(path,{withFileTypes:true})) {
    if (entry.isSymbolicLink()) continue;
    const full=resolve(path,entry.name);
    if(entry.isDirectory()) yield* walk(full);
    else if(entry.isFile()&&TEXT_EXTENSIONS.has(extname(entry.name))) yield full;
  }
}
async function main() {
  const identity=JSON.parse(await readFile(resolve(ROOT,'config/platform-institutional-identity.json'),'utf8'));
  const results=[];
  let filesScanned=0;
  for(const directory of ['src','functions/src']) {
    for await (const full of walk(resolve(ROOT,directory))) {
      filesScanned++;
      const path=relative(ROOT,full).replaceAll('\\','/');
      const matches=findReferences(await readFile(full,'utf8'),identity);
      if(matches.length) results.push({path,category:classifyPath(path),matches});
    }
  }
  results.sort((a,b)=>a.path.localeCompare(b.path,'en'));
  const counts={};
  for(const row of results) counts[row.category]=(counts[row.category]??0)+1;
  // Inventory only, no rewriting or raw source contents.
  console.log(JSON.stringify({status:'INVENTORY_ONLY',filesScanned,counts,results},null,2));
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch(error=>{console.error(error.message);process.exitCode=1;});
}
