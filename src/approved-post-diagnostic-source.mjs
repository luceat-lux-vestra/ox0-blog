import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {parseStrictJson} from './strict-json.mjs';
import {prepareArticlePublicationSource} from './article-planning.mjs';
import {createHtmlCardLexical} from './lexical.mjs';
import {projectionLookupTag} from './projection-managed-state.mjs';
import {loadMigrationEvidence} from './approved-binding-migration-source.mjs';

export const SITE='https://blog.ox0.uk',REPOSITORY='luceat-lux-vestra/ox0-blog';
export const BASE='23a109fb347d103e247be95b55b6eb3dfce86491',BASE_TREE='51c1237a38a8a02aafc0e3ff119ce71f3feb21e0';
export const SCOPE_SHA='3f492f8f6aff5ca4ccdb30eaf7af853885f910a4ab6afb09b13377c85b18e17c',INCIDENT_RUN=52711766809;
export const DIAGNOSTIC_PATHS=Object.freeze(['.github/dependency-update-policy.json','.github/workflows/article-projection-diagnostics.yml','docs/approved-post-diagnostics.md','scripts/approved-post-diagnostic-evidence.json','scripts/check-workflow-security.mjs','scripts/inspect-approved-posts.mjs','scripts/workflow-security-parser.rb','src/approved-post-diagnostic-source.mjs','src/approved-post-diagnostic.mjs','test/approved-post-diagnostic.test.mjs']);
const HARD='muse-glimmer-1-5-sol-hard-coding-deathmatch',PILOT='muse-glimmer-1-5-30b-livecodebench-pilot',BOTS='review-bots-adversarial-readers';
const FIXED=[[HARD,'ko-KR','e3932e2b5e3068c772fe80b994117280dc1dcf2a'],[PILOT,'ko-KR','c04183993334883d7174614fba5f0e8983333e72'],[PILOT,'en','c04183993334883d7174614fba5f0e8983333e72'],[BOTS,'ko-KR','2bda641a18f0ae56acb095dfe9996a3cb0c91f3b'],[BOTS,'en','2bda641a18f0ae56acb095dfe9996a3cb0c91f3b']];
const SHA=/^[a-f0-9]{40}$/,HEX64=/^[a-f0-9]{64}$/,MAX=8*1024*1024,digest=b=>createHash('sha256').update(b).digest('hex');
const deny=()=>{throw Error('DIAGNOSTIC_SOURCE_NOT_APPROVED')};const req=v=>{if(!v)deny()};const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export function exactDiagnosticMembers(actual,expected){
 if(!Array.isArray(actual)||!Array.isArray(expected)||actual.length!==expected.length)return false;
 const members=new Set(actual),wanted=new Set(expected);
 return members.size===actual.length&&wanted.size===expected.length&&expected.every(value=>members.has(value));
}
const git=(root,args)=>execFileSync('/usr/bin/git',['-C',root,...args],{env:{PATH:'/usr/bin:/bin',LC_ALL:'C',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_REPLACE_OBJECTS:'1',GIT_OPTIONAL_LOCKS:'0'},stdio:['ignore','pipe','pipe'],maxBuffer:MAX});const gt=(r,a)=>git(r,a).toString('utf8').trim();
const safeRef=ref=>typeof ref==='string'&&['posts','assets'].includes(ref.split('/')[0])&&ref.split('/').length>=2&&ref.split('/').every(x=>x&&x!=='.'&&x!=='..'&&!/[\\\x00-\x1f\x7f]/.test(x));
function commit(root,sha){req(SHA.test(sha??'')&&sha!=='0'.repeat(40)&&gt(root,['rev-parse','--verify',sha+'^{commit}'])===sha);}
function ancestor(root,a,b){commit(root,a);commit(root,b);git(root,['merge-base','--is-ancestor',a,b]);}
function blob(root,pin,ref){req(safeRef(ref));const row=git(root,['ls-tree','-z',pin,'--',':(literal)'+ref]).toString('utf8');const x=/^100644 blob ([a-f0-9]{40})\t/.exec(row);req(x&&row.slice(x[0].length)===ref+'\0');return git(root,['cat-file','blob',x[1]]);}
export function requiredConfirmation(sha,tree){return `inspect-uncertain-first-and-extra4:${sha}:tree:${tree}:incident:${INCIDENT_RUN}:scope:${SCOPE_SHA}`;}
export function requireDiagnosticContext(env,event){const input=event?.inputs,sourceSha=env.GITHUB_SHA,tree=env.OX0_DIAGNOSTIC_TREE;req(env.GITHUB_ACTIONS==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_REPOSITORY===REPOSITORY&&env.GITHUB_RUN_ATTEMPT==='1'&&SHA.test(sourceSha??'')&&sourceSha!=='0'.repeat(40)&&SHA.test(tree??'')&&tree!=='0'.repeat(40)&&env.OX0_DIAGNOSTIC_SOURCE===sourceSha&&input&&exactDiagnosticMembers(Object.keys(input),['confirmation','source_sha','source_tree'])&&input.source_sha===sourceSha&&input.source_tree===tree&&input.confirmation===requiredConfirmation(sourceSha,tree)&&env.OX0_DIAGNOSTIC_CONFIRMATION===input.confirmation);return {sourceSha,tree};}
export function assertDiagnosticCheckout(root,sourceSha,tree){commit(root,BASE);commit(root,sourceSha);req(gt(root,['rev-parse',BASE+'^{tree}'])===BASE_TREE&&gt(root,['rev-parse','HEAD'])===sourceSha&&gt(root,['rev-parse',sourceSha+'^{tree}'])===tree&&gt(root,['rev-list','--parents','-n','1',sourceSha])===sourceSha+' '+BASE&&gt(root,['status','--porcelain','--untracked-files=all'])==='');const names=git(root,['diff','--name-only','--no-renames','-z',BASE,sourceSha]).toString('utf8').split('\0').filter(Boolean);req(exactDiagnosticMembers(names,DIAGNOSTIC_PATHS));}
async function materialize(root,pin,destination){const listing=new TextDecoder('utf8',{fatal:true}).decode(git(root,['ls-tree','-r','-l','-z',pin,'--','posts','assets']));req(listing.endsWith('\0'));let total=0;for(const row of listing.slice(0,-1).split('\0')){const m=/^100644 blob ([a-f0-9]{40}) +(\d+)\t([\s\S]+)$/.exec(row);req(m&&safeRef(m[3]));const [,b,size0,ref]=m,size=Number(size0);req(Number.isSafeInteger(size)&&size>=0&&size<=MAX-total);total+=size;const bytes=git(root,['cat-file','blob',b]),dest=path.resolve(destination,...ref.split('/'));req(bytes.length===size&&path.relative(destination,dest)===ref);await mkdir(path.dirname(dest),{recursive:true});await writeFile(dest,bytes,{flag:'wx'});}}
function verifyScopeAssets(root,scope){
 const assets=new Map(scope.assets.map(a=>[a.ref,a]));req(assets.size===9);
 for(const a of assets.values()){
  req(a.ref.startsWith('assets/')&&a.url==='https://raw.githubusercontent.com/'+REPOSITORY+'/'+a.pin+'/'+a.ref);
  ancestor(root,a.pin,BASE);
  req('sha256:'+digest(blob(root,a.pin,a.ref))===a.fingerprint&&'sha256:'+digest(blob(root,BASE,a.ref))===a.fingerprint);
 }
 return assets;
}
function verifyFixedRow(root,row,index){
 const [article,locale,pin]=FIXED[index],slug=article+(locale==='en'?'-en':'');
 req(row.articleId===article&&row.locale===locale&&row.slug===slug&&row.canonical===SITE+'/'+slug+'/'&&row.priorCarrier===pin&&row.extraBinding===(index>0)&&HEX64.test(row.identityDigest)&&SHA.test(row.priorTree)&&HEX64.test(row.expectedOld.lexicalSha256));
 ancestor(root,pin,BASE);req(gt(root,['rev-parse',pin+'^{tree}'])===row.priorTree);
 if(index>0)git(root,['diff','--quiet',pin,BASE,'--','posts/'+article]);
 return {article,locale,pin,slug};
}
async function historicalRoot(root,pin,roots){
 let historical=roots.get(pin);
 if(!historical){historical=await mkdtemp(path.join(tmpdir(),'ox0-diag-public-data-'));roots.set(pin,historical);await materialize(root,pin,historical);}
 return historical;
}
async function compileHistoricalArticle(historical,article,assets,compiled){
 let source=compiled.get(article);
 if(!source){
  source=await prepareArticlePublicationSource({repoRoot:historical,manifestPath:path.join(historical,'posts',article,'article.json'),action:'draft',client:{getPublicationSiteOrigin:async()=>SITE},
   assetPublisher:{async planAsset(a){const p=assets.get(a.ref);req(p&&p.fingerprint===a.fingerprint);return {action:'reuse',ref:a.ref,fingerprint:a.fingerprint,url:p.url};}}});
  compiled.set(article,source);
 }
 return source;
}
function verifyCompiledRow(root,row,fixed,historical,source){
 const prepared=source.prepared.find(p=>p.variant.locale===fixed.locale),d=prepared?.projection,e=row.expectedOld;
 req(prepared&&d.slug===fixed.slug&&d.title===row.oldTitle&&d.excerpt===row.oldExcerpt&&d.title===e.title&&d.excerpt===e.custom_excerpt&&same(d.identityTags,row.identityTags)&&projectionLookupTag(d.identityTags)===row.sourceTag&&same(d.tags,e.tags)&&d.featureImageFingerprint===e.coverFingerprint&&(d.featureImageAlt??null)===e.feature_image_alt&&d.featured===e.featured&&d.visibility===e.visibility&&(d.canonicalUrl??null)===e.canonical_url&&prepared.sourceFingerprint===e.sourceFingerprint);
 const lexical=createHtmlCardLexical(prepared.compiledDocument.htmlFragment);
 req(digest(lexical)===e.lexicalSha256&&exactDiagnosticMembers([...new Set(prepared.assetPlans.map(x=>x.url))],[...new Set(row.assetUrls)]));
 const ref=path.relative(historical,d.featureImage).split(path.sep).join('/');
 req(ref.startsWith('assets/')&&'sha256:'+digest(blob(root,fixed.pin,ref))===e.coverFingerprint&&'sha256:'+digest(blob(root,BASE,ref))===e.coverFingerprint&&/^sha256:[a-f0-9]{64}$/.test(row.coverDeliveryDigest));
 row.fixtureLexical=lexical;
}
export async function loadDiagnosticEvidence(root){
 const bytes=await readFile(path.join(root,'scripts/approved-post-diagnostic-evidence.json'));req(digest(bytes)===SCOPE_SHA);
 const scope=parseStrictJson(new TextDecoder('utf8',{fatal:true}).decode(bytes));
 req(scope.version===1&&scope.base===BASE&&scope.baseTree===BASE_TREE&&scope.incidentRun===INCIDENT_RUN&&scope.activationAuthorized===false&&scope.rows.length===5&&scope.assets.length===9);
 const prior=await loadMigrationEvidence(root);req(prior.targets[0].slug===HARD&&prior.targets[0].identityDigest===scope.rows[0].identityDigest);
 const assets=verifyScopeAssets(root,scope),roots=new Map(),compiled=new Map();
 try{
  for(const [i,row] of scope.rows.entries()){
   const fixed=verifyFixedRow(root,row,i),historical=await historicalRoot(root,fixed.pin,roots),source=await compileHistoricalArticle(historical,fixed.article,assets,compiled);
   verifyCompiledRow(root,row,fixed,historical,source);
  }
  req(new Set(scope.rows.map(x=>x.identityDigest)).size===5);return scope;
 }finally{for(const p of roots.values())await rm(p,{recursive:true,force:true});}
}
export async function validateDiagnosticSource({repoRoot,sourceSha,tree}){assertDiagnosticCheckout(repoRoot,sourceSha,tree);return loadDiagnosticEvidence(repoRoot);}
export async function verifyDiagnosticPublicAssets(scope,fetchImpl){const pending=new Map([...scope.rows.map(r=>[r.coverUrl,r.coverDeliveryDigest]),...scope.assets.map(a=>[a.url,a.fingerprint])]);req(pending.size===14);for(const [raw,expected] of pending){const u=new URL(raw);req(u.protocol==='https:'&&['blog.ox0.uk','raw.githubusercontent.com'].includes(u.hostname)&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash);const response=await fetchImpl(u.href,{method:'GET',redirect:'error',signal:AbortSignal.timeout(20_000)});req(response.status===200&&!response.redirected&&response.url===u.href&&!response.headers.has('content-range'));const chunks=[];let size=0;for await(const b of response.body){size+=b.byteLength;req(size<=20*1024*1024);chunks.push(Buffer.from(b));}req('sha256:'+digest(Buffer.concat(chunks,size))===expected);}return true;}
