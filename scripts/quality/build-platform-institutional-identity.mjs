import { readFile, writeFile, access } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const START = "  <!-- BEGIN GENERATED PLATFORM INSTITUTIONAL IDENTITY -->";
const END = "  <!-- END GENERATED PLATFORM INSTITUTIONAL IDENTITY -->";

export function validateIdentity(identity){
  const required=["schemaVersion","brandStatus","displayName","titleSuffix","descriptionSuffix","keywords","socialDescription","twitterDescription","canonicalUrl","canonicalUrlStatus","locale","minimumAge","logoPath","communication","visual"];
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
  validateCommunication(identity.communication);
  validateVisual(identity.visual);
  return identity;
}

export function validateCommunication(value) {
  const exact = (v,keys) => v && typeof v==="object" && !Array.isArray(v) && Object.keys(v).sort().join("|")===keys.slice().sort().join("|");
  if (!exact(value,["status","channels","privatePush"])) throw new Error("Invalid communication schema");
  if (value.status!=="UNCONFIGURED" || !exact(value.channels,["support","privacy","reports","security","operations","transactionalSender","transactionalReplyTo"]) || Object.values(value.channels).some(v=>v!==null)) {
    throw new Error("Institutional contacts require explicit approval and a verified public domain before activation");
  }
  if (!exact(value.privatePush,["title","body"]) || value.privatePush.title!=="Entretenimento" || value.privatePush.body!=="Você tem uma nova notificação.") {
    throw new Error("Private Web Push content requires separate privacy review");
  }
  return value;
}
function rgbLuminance(hex){const channels=hex.slice(1).match(/.{2}/g).map(c=>parseInt(c,16)/255).map(c=>c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);return channels[0]*0.2126+channels[1]*0.7152+channels[2]*0.0722;}
function contrastRatio(a,b){const x=rgbLuminance(a),y=rgbLuminance(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);}
export function validateVisual(value){
  const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).sort().join("|")===keys.slice().sort().join("|");
  const color=v=>typeof v==="string"&&/^#[0-9a-f]{6}$/.test(v);
  if(!exact(value,["faviconPath","browserTheme","actionPalette","logoLightFilter"]))throw new Error("Invalid institutional visual schema");
  // The existing Angular asset contract publishes this file at the root.
  if(value.faviconPath!=="favicon.ico")throw new Error("Favicon must use the existing published root asset");
  if(!exact(value.browserTheme,["light","dark"])||!Object.values(value.browserTheme).every(color))throw new Error("Invalid browser theme colors");
  if(!exact(value.actionPalette,["light","dark"]))throw new Error("Invalid action palette");
  for(const mode of ["light","dark"]){
    const palette=value.actionPalette[mode];
    if(!exact(palette,["primary","hover","onPrimary"])||!Object.values(palette).every(color))throw new Error("Invalid action colors for "+mode);
    for(const key of ["primary","hover"]){
      if(contrastRatio(palette[key],palette.onPrimary)<4.5)throw new Error("Insufficient action text contrast for "+mode+"/"+key);
    }
  }
  if(!["invert(1)","none"].includes(value.logoLightFilter))throw new Error("Invalid light-theme logo filter");
  return value;
}
function paletteBlock(mode,palette){
  return ["  /* BEGIN GENERATED INSTITUTIONAL ACTION PALETTE: "+mode+" */","  --primary-color: "+palette.primary+";","  --primary-hover: "+palette.hover+";","  --on-primary-color: "+palette.onPrimary+";","  /* END GENERATED INSTITUTIONAL ACTION PALETTE: "+mode+" */"].join("\n");
}
function replaceVisualBlock(source,start,end,expected){
  const value=source.replace(/\r\n/g,"\n");
  if(value.split(start).length!==2||value.split(end).length!==2||value.indexOf(start)>=value.indexOf(end))throw new Error("Visual identity block missing or duplicated: "+start);
  return value.slice(0,value.indexOf(start))+expected+value.slice(value.indexOf(end)+end.length);
}
export function replaceActionPalette(source,identity){
  validateVisual(identity.visual);
  let value=source;
  for(const mode of ["light","dark"]){
    const start="  /* BEGIN GENERATED INSTITUTIONAL ACTION PALETTE: "+mode+" */";
    const end="  /* END GENERATED INSTITUTIONAL ACTION PALETTE: "+mode+" */";
    value=replaceVisualBlock(value,start,end,paletteBlock(mode,identity.visual.actionPalette[mode]));
  }
  return value;
}
export function replaceLogoFilter(source,identity){
  validateVisual(identity.visual);
  const start="  /* BEGIN GENERATED INSTITUTIONAL LOGO FILTER */",end="  /* END GENERATED INSTITUTIONAL LOGO FILTER */";
  return replaceVisualBlock(source,start,end,[start,"  filter: "+identity.visual.logoLightFilter+";",end].join("\n"));
}
function htmlEscape(s){return String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");}
export function renderIndex(identity){
  validateIdentity(identity);
  const title=htmlEscape(identity.displayName+" — "+identity.titleSuffix);
  const attr=(name,value,property="name")=>'  <meta '+property+'="'+name+'" content="'+htmlEscape(value)+'" />';
  return [START,"  <title>"+title+"</title>",'  <link rel="canonical" href="'+htmlEscape(identity.canonicalUrl)+'" />',attr("description",identity.displayName+" "+identity.descriptionSuffix),attr("keywords",identity.keywords),attr("robots","index,follow"),attr("rating","adult"),attr("restricted-to",identity.minimumAge),attr("og:locale",identity.locale,"property"),attr("og:site_name",identity.displayName,"property"),attr("og:title",identity.displayName+" — "+identity.titleSuffix,"property"),attr("og:description",identity.socialDescription,"property"),attr("og:type","website","property"),attr("og:url",identity.canonicalUrl,"property"),attr("twitter:card","summary_large_image"),attr("twitter:title",identity.displayName+" — "+identity.titleSuffix),attr("twitter:description",identity.twitterDescription),'  <link rel="icon" href="'+htmlEscape(identity.visual.faviconPath)+'" />','  <meta name="theme-color" content="'+identity.visual.browserTheme.light+'" media="(prefers-color-scheme: light)" />','  <meta name="theme-color" content="'+identity.visual.browserTheme.dark+'" media="(prefers-color-scheme: dark)" />',END].join("\n");
}
export function renderAngular(identity){
  validateIdentity(identity);
  const projection = {displayName:identity.displayName,logoPath:identity.logoPath,logoAlt:"Logotipo de "+identity.displayName};
  const labels = {"support":"Atendimento e suporte","privacy":"Privacidade e proteção de dados","reports":"Denúncias","security":"Segurança","operations":"Comunicação operacional"};
  const publicContacts = Object.entries(labels).flatMap(([role,label]) => {
    const email=identity.communication.channels[role];
    return email===null ? [] : [{role,label,href:"mailto:"+email}];
  });
  return "// GENERATED from config/platform-institutional-identity.json. Do not edit.\n// Run npm run institution:identity:build.\n\n"+"export const PLATFORM_INSTITUTIONAL_IDENTITY = Object.freeze("+JSON.stringify(projection,null,2)+" as const);\n\n"+
    "export interface InstitutionalPublicContact { readonly role: string; readonly label: string; readonly href: string; }\n"+
    "export const PLATFORM_PUBLIC_CONTACTS: readonly InstitutionalPublicContact[] = Object.freeze("+JSON.stringify(publicContacts,null,2)+");\n"+
    "export const PLATFORM_COMMUNICATION_STATUS = "+JSON.stringify(identity.communication.status)+";\n";
}
export function replaceIndexBlock(index,identity){
  const value=index.replace(/\r\n/g,"\n");
  if(value.split(START).length!==2||value.split(END).length!==2||value.indexOf(START)>=value.indexOf(END))throw new Error("Institutional identity block missing or duplicated");
  const start=value.indexOf(START),end=value.indexOf(END)+END.length;
  const outside=value.slice(0,start)+value.slice(end);
  if(/<title\b|<link\b[^>]*\brel=["'](?:canonical|icon)["']|<meta\b[^>]*\b(?:name|property)=["'](?:description|keywords|robots|rating|restricted-to|theme-color|og:[^"']+|twitter:[^"']+)["']/i.test(outside))throw new Error("Duplicate institutional metadata outside the generated block");
  return value.slice(0,start)+renderIndex(identity)+value.slice(end);
}

// TypeScript projections must satisfy the Functions singlequote rule.
// JSON escaping handles controls and backslashes; also escape apostrophes
// for the single-quoted JS literal while keeping double quotes harmless.
export function singleQuotedLiteral(value) {
  return "'" + JSON.stringify(value).slice(1,-1).replace(/\\"/g,'"').replace(/'/g,"\\'").replace(/\u2028/g,"\\u2028").replace(/\u2029/g,"\\u2029") + "'";
}
export function renderPrivatePush(identity) {
  validateIdentity(identity);
  const {title,body}=identity.communication.privatePush;
  return "// GENERATED from config/platform-institutional-identity.json. Do not edit.\n// Run npm run institution:identity:build.\n\n"+"export const PRIVATE_PUSH_TITLE = "+singleQuotedLiteral(title)+";\n"+
    "export const PRIVATE_PUSH_BODY = "+singleQuotedLiteral(body)+";\n";
}
export function replacePrivatePushBlock(worker,identity) {
  validateIdentity(identity);
  const value=worker.replace(/\r\n/g,"\n");
  const start="// BEGIN GENERATED PLATFORM PRIVATE PUSH CONTENT",end="// END GENERATED PLATFORM PRIVATE PUSH CONTENT";
  if (value.split(start).length!==2 || value.split(end).length!==2 || value.indexOf(start)>=value.indexOf(end)) throw new Error("Private push block missing or duplicated");
  const {title,body}=identity.communication.privatePush;
  const before=value.slice(0,value.indexOf(start)),after=value.slice(value.indexOf(end)+end.length);
  if (/\b(?:const|let|var)\s+PRIVATE_PUSH_(?:TITLE|BODY)\b/.test(before+after)) throw new Error("Independent private push content");
  return before+start+"\nconst PRIVATE_PUSH_TITLE = "+JSON.stringify(title)+";\nconst PRIVATE_PUSH_BODY = "+JSON.stringify(body)+";\n"+end+after;
}
// Compare normalized contents before writing. Preserve the checkout line endings
// and do not touch unchanged files, including CRLF working copies on Windows.
export async function writeProjectionIfChanged(path,current,next) {
  if (current.replace(/\r\n/g,"\n")===next) return false;
  const crlf=current.includes("\r\n")&&!current.replace(/\r\n/g,"").includes("\n");
  await writeFile(path,crlf?next.replace(/\n/g,"\r\n"):next,"utf8");
  return true;
}
async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length === 1 && args[0] !== '--check')) throw new Error('Use --check or no argument');
  const check = args[0] === '--check';
  const identity = validateIdentity(JSON.parse(await readFile(resolve(ROOT, 'config/platform-institutional-identity.json'), 'utf8')));
  await access(resolve(ROOT, 'src', identity.logoPath));
  await access(resolve(ROOT, 'src', identity.visual.faviconPath));
  const indexPath = resolve(ROOT, 'src/index.html');
  const angularPath = resolve(ROOT, 'src/app/core/domain/platform-identity/platform-institutional-identity.generated.ts');
  const functionsPath=resolve(ROOT,'functions/src/notifications/platform-private-push-content.generated.ts');
  const workerPath=resolve(ROOT,'src/assets/firebase-messaging-sw.js');
  const index=await readFile(indexPath,'utf8');
  const angular=await readFile(angularPath,'utf8').catch(error=>{if(error.code==='ENOENT')return '';throw error;});
  const functions=await readFile(functionsPath,'utf8').catch(error=>{if(error.code==='ENOENT')return '';throw error;});
  const worker=await readFile(workerPath,'utf8');
  const palettePath=resolve(ROOT,'src/styles/variables.css');
  const logoStylePath=resolve(ROOT,'src/app/header/logo/logo.component.css');
  const palette=await readFile(palettePath,'utf8');
  const logoStyle=await readFile(logoStylePath,'utf8');
  const projections=[
    [indexPath,index,replaceIndexBlock(index,identity)],
    [angularPath,angular,renderAngular(identity)],
    [functionsPath,functions,renderPrivatePush(identity)],
    [workerPath,worker,replacePrivatePushBlock(worker,identity)],
    [palettePath,palette,replaceActionPalette(palette,identity)],
    [logoStylePath,logoStyle,replaceLogoFilter(logoStyle,identity)]
  ];
  if(check){
    if(projections.some(([,current,next])=>current.replace(/\r\n/g,"\n")!==next)){
      throw new Error('Institutional identity projections out of sync. Run npm run institution:identity:build');
    }
    console.log('PLATFORM_INSTITUTIONAL_IDENTITY_VERIFIED');
  }else{
    let changed=0;
    for(const [path,current,next] of projections) if(await writeProjectionIfChanged(path,current,next))changed++;
    console.log('Institutional identity projections generated; changed='+changed);
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
