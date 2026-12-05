import { readFile, writeFile, access } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const START = "  <!-- BEGIN GENERATED PLATFORM INSTITUTIONAL IDENTITY -->";
const END = "  <!-- END GENERATED PLATFORM INSTITUTIONAL IDENTITY -->";

export function validateIdentity(identity){
  const required=["schemaVersion","brandStatus","displayName","titleSuffix","descriptionSuffix","keywords","socialDescription","twitterDescription","canonicalUrl","canonicalUrlStatus","locale","minimumAge","logoPath"];
  if(!identity||typeof identity!=="object"||Array.isArray(identity)||Object.keys(identity).sort().join("|")!==required.sort().join("|"))throw new Error("Invalid institutional identity schema");
  if(identity.schemaVersion!==1||identity.brandStatus!=="PROVISIONAL"||identity.canonicalUrlStatus!=="UNVERIFIED_LEGACY")throw new Error("Only the provisional development contract is authorized");
  for(const key of ["displayName","titleSuffix","descriptionSuffix","keywords","socialDescription","twitterDescription"]){
    const value=identity[key];
    if(typeof value!=="string"||!value.trim()||value!==value.trim()||value.length>500||/[\u0000-\u001f\u007f]/.test(value))throw new Error("Invalid institutional text: "+key);
  }
  // Descriptive fragments cannot embed an independent display name.
  const fold = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const names = [identity.displayName, "Entretenimento Sexual", "Sexo é o Limite"].map(fold);
  for (const key of ["titleSuffix", "descriptionSuffix", "socialDescription", "twitterDescription"]) {
    if (names.some(name => fold(identity[key]).includes(name))) throw new Error("Independent institutional name in " + key);
  }
  if(identity.locale!=="pt_BR"||identity.minimumAge!==18)throw new Error("Institutional identity cannot change the adult classification or locale");
  if(typeof identity.canonicalUrl!=="string"||!/^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}\/$/.test(identity.canonicalUrl))throw new Error("Canonical URL must be an HTTPS DNS origin with trailing slash");
  if(typeof identity.logoPath!=="string"||!/^assets\/[a-zA-Z0-9][a-zA-Z0-9._/-]*\.(png|svg|webp|jpg|jpeg)$/.test(identity.logoPath)||identity.logoPath.split("/").some(p=>p===".."||p==="."||!p))throw new Error("Invalid local logo path");
  return identity;
}
function htmlEscape(s){return String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");}
export function renderIndex(identity){
  validateIdentity(identity);
  const title=htmlEscape(identity.displayName+" — "+identity.titleSuffix);
  const attr=(name,value,property="name")=>'  <meta '+property+'="'+name+'" content="'+htmlEscape(value)+'" />';
  return [START,"  <title>"+title+"</title>",'  <link rel="canonical" href="'+htmlEscape(identity.canonicalUrl)+'" />',attr("description",identity.displayName+" "+identity.descriptionSuffix),attr("keywords",identity.keywords),attr("robots","index,follow"),attr("rating","adult"),attr("restricted-to",identity.minimumAge),attr("og:locale",identity.locale,"property"),attr("og:site_name",identity.displayName,"property"),attr("og:title",identity.displayName+" — "+identity.titleSuffix,"property"),attr("og:description",identity.socialDescription,"property"),attr("og:type","website","property"),attr("og:url",identity.canonicalUrl,"property"),attr("twitter:card","summary_large_image"),attr("twitter:title",identity.displayName+" — "+identity.titleSuffix),attr("twitter:description",identity.twitterDescription),END].join("\n");
}
export function renderAngular(identity){
  validateIdentity(identity);
  return "// GENERATED from config/platform-institutional-identity.json. Do not edit.\n// Run npm run institution:identity:build.\n\nexport const PLATFORM_INSTITUTIONAL_IDENTITY = Object.freeze("+JSON.stringify({displayName:identity.displayName,logoPath:identity.logoPath,logoAlt:"Logotipo de "+identity.displayName},null,2)+" as const);\n";
}
export function replaceIndexBlock(index,identity){
  const value=index.replace(/\r\n/g,"\n");
  if(value.split(START).length!==2||value.split(END).length!==2||value.indexOf(START)>=value.indexOf(END))throw new Error("Institutional identity block missing or duplicated");
  const start=value.indexOf(START),end=value.indexOf(END)+END.length;
  const outside=value.slice(0,start)+value.slice(end);
  if(/<title\b|<link\b[^>]*\brel=["']canonical["']|<meta\b[^>]*\b(?:name|property)=["'](?:description|keywords|robots|rating|restricted-to|og:[^"']+|twitter:[^"']+)["']/i.test(outside))throw new Error("Duplicate institutional metadata outside the generated block");
  return value.slice(0,start)+renderIndex(identity)+value.slice(end);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--check')) throw new Error('Use --check or no argument');
  const check = args[0] === '--check';
  const identity = validateIdentity(JSON.parse(await readFile(resolve(ROOT, 'config/platform-institutional-identity.json'), 'utf8')));
  await access(resolve(ROOT, 'src', identity.logoPath));
  const indexPath = resolve(ROOT, 'src/index.html');
  const angularPath = resolve(ROOT, 'src/app/core/domain/platform-identity/platform-institutional-identity.generated.ts');
  const index = (await readFile(indexPath, 'utf8')).replace(/\r\n/g, '\n');
  const angular = await readFile(angularPath, 'utf8').catch(() => '');
  const nextIndex = replaceIndexBlock(index, identity);
  const nextAngular = renderAngular(identity);
  if (check) {
    if (index !== nextIndex || angular.replace(/\r\n/g, '\n') !== nextAngular) {
      throw new Error('Institutional identity projections out of sync. Run npm run institution:identity:build');
    }
    console.log('PLATFORM_INSTITUTIONAL_IDENTITY_VERIFIED');
  } else {
    await writeFile(indexPath, nextIndex, 'utf8');
    await writeFile(angularPath, nextAngular, 'utf8');
    console.log('Institutional identity projections generated');
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
