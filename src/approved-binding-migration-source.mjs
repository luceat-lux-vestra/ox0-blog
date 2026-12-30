import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseStrictJson } from './strict-json.mjs';
import { validatePublicBindings } from './published-workflow.mjs';
import { prepareArticlePublicationSource } from './article-planning.mjs';
import { projectionIdentityTags } from './projection-identity.mjs';

export const SITE='https://blog.ox0.uk';
export const REPOSITORY='luceat-lux-vestra/ox0-blog';
export const PRIOR='e3932e2b5e3068c772fe80b994117280dc1dcf2a';
const PRIOR_TREE='8665db6ef71afa461112e2527e0807b2b80b7417';
const PRE_NAVIGATION='6bcc751d64431df54a685c5ec7bcd76b07ce23ef';
// Set only after the separately reviewed source-only navigation merge.
const APPROVED_NAVIGATION='17026024888c017f888665c76deccb0fea746ec3';
const NAVIGATION_RAW_DIFF_SHA='070409caac691bdabcfd5b1c38370ffbfb3fcaae1d43d47d5a16c47f6ac65f36';
const PRIOR_EVIDENCE_SHA='ff6510d1a46e7982fedc7bf6d976acc7cd33144f262c19b56b01d7d4301c3c79';
export const REGISTRY_SHA='a226c226277606e03b2548f23dcd3be52fd44eedd1f8fdfa792dddebb732808b';
export const SCOPE_SHA='cb160a15409a52eedd1407c941f67f9cce0b7ff066ca65e08734309a7e9ed572';
export const ARTICLES=Object.freeze(['muse-glimmer-1-5-sol-hard-coding-deathmatch','local-llm-benchmark-bonus-2-rust-batch-design','local-llm-benchmark-bonus-3-java-batch-design','local-llm-benchmark-bonus-4-rust-feedback-context7','local-llm-benchmark-bonus-5-arkst-contract-feedback','local-llm-benchmark-bonus-6-arkst-tool-evidence']);
const STALE_ARTICLES=new Set(ARTICLES.slice(1,3));
export const MIGRATION_PATHS=Object.freeze(['.github/dependency-update-policy.json','.github/repository-policy.json','.github/workflows/article-binding-migration.yml','.github/workflows/page-ghost.yml','docs/approved-binding-migration.md','published-bindings.json','scripts/approved-binding-migration-evidence.json','scripts/check-workflow-security.mjs','scripts/migrate-approved-bindings.mjs','scripts/workflow-security-parser.rb','src/approved-binding-migration-source.mjs','src/approved-binding-migration.mjs','test/approved-binding-migration.test.mjs']);
const SHA=/^[a-f0-9]{40}$/;
const MAX_PRIOR_BYTES=8*1024*1024;
const digest=b=>createHash('sha256').update(b).digest('hex');
const fingerprint=b=>'sha256:'+digest(b);
export const idDigest=id=>digest('ox0-prior-inspection-v1\0'+id);
const fail=()=>{throw Error('MIGRATION_SOURCE_NOT_APPROVED')};
const requireTruth=v=>{if(!v)fail()};
const sameMembers=(actual,expected)=>actual.length===expected.length&&new Set(actual).size===actual.length&&expected.every(value=>actual.includes(value));
const keys=(v,expected)=>v&&typeof v==='object'&&!Array.isArray(v)&&sameMembers(Object.keys(v),expected);
const git=(root,args,encoding)=>execFileSync('/usr/bin/git',['-C',root,...args],{env:{PATH:'/usr/bin:/bin',LC_ALL:'C',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_REPLACE_OBJECTS:'1',GIT_OPTIONAL_LOCKS:'0'},stdio:['ignore','pipe','pipe'],encoding,maxBuffer:MAX_PRIOR_BYTES});
const gitText=(root,args)=>git(root,args,'utf8').trim();
function exactCommit(root,value){requireTruth(typeof value==='string'&&SHA.test(value)&&!/^0+$/.test(value));requireTruth(gitText(root,['rev-parse','--verify','--end-of-options',value+'^{commit}'])===value);return value;}
function ancestor(root,a,b){git(root,['merge-base','--is-ancestor','--end-of-options',exactCommit(root,a),exactCommit(root,b)]);}
function safeRef(ref){return typeof ref==='string'&&ref.startsWith('assets/')&&ref.split('/').every(x=>x&&x!=='.'&&x!=='..'&&!/[\\\x00-\x1f\x7f]/.test(x));}
function exactBlob(root,commit,ref){
 requireTruth(safeRef(ref));exactCommit(root,commit);
 const entry=git(root,['ls-tree','-z',commit,'--',':(literal)'+ref],'utf8');
 const m=/^100644 blob ([a-f0-9]{40})\t/.exec(entry);requireTruth(m&&entry.slice(m[0].length)===ref+'\0');
 return git(root,['cat-file','blob',m[1]]);
}
function parsePin(bytes,sha){requireTruth(digest(bytes)===sha);return parseStrictJson(bytes.toString('utf8'));}
export function requiredConfirmation(sourceSha){return `migrate-known-public-12:${sourceSha}:prior:${PRIOR}:registry:${REGISTRY_SHA}:scope:${SCOPE_SHA}`;}
export function requireMigrationContext(env,event){
 const input=event?.inputs,sourceSha=env.GITHUB_SHA;
 if(env.GITHUB_ACTIONS!=='true'||env.GITHUB_EVENT_NAME!=='workflow_dispatch'||env.GITHUB_REF!=='refs/heads/main'||env.GITHUB_REPOSITORY!==REPOSITORY||env.GITHUB_RUN_ATTEMPT!=='1'||!SHA.test(sourceSha??'')||/^0+$/.test(sourceSha)||env.OX0_MIGRATION_SOURCE_SHA!==sourceSha||!keys(input,['source_sha','confirmation'])||input.source_sha!==sourceSha||input.confirmation!==requiredConfirmation(sourceSha)||env.OX0_MIGRATION_CONFIRMATION!==input.confirmation)throw Error('MIGRATION_CONTEXT_NOT_APPROVED');
 return sourceSha;
}
export async function loadMigrationEvidence(repoRoot){
 const rawRegistry=parsePin(await readFile(path.join(repoRoot,'published-bindings.json')),REGISTRY_SHA);
 const rawScope=parsePin(await readFile(path.join(repoRoot,'scripts/approved-binding-migration-evidence.json')),SCOPE_SHA);
 const prior=parsePin(await readFile(path.join(repoRoot,'scripts/approved-prior-inspection-evidence.json')),PRIOR_EVIDENCE_SHA);
 requireTruth(keys(rawScope,['version','prior','inspectionCommit','inspectionRun','registrySha256','targets'])&&rawScope.version===1&&rawScope.prior===PRIOR&&rawScope.inspectionCommit===PRE_NAVIGATION&&rawScope.inspectionRun===52679492606&&rawScope.registrySha256===REGISTRY_SHA&&Array.isArray(rawScope.targets)&&rawScope.targets.length===12);
 const entries=validatePublicBindings(rawRegistry);requireTruth(entries.size===12&&prior.priorMain===PRIOR&&prior.tree===PRIOR_TREE&&prior.covers.length===12&&prior.bodyAssets.length===15);
 exactCommit(repoRoot,PRIOR);requireTruth(gitText(repoRoot,['rev-parse',PRIOR+'^{tree}'])===PRIOR_TREE);
 const assets=new Map(prior.bodyAssets.map(a=>[a.ref,a]));requireTruth(assets.size===15);
 for(const a of assets.values()){
  requireTruth(a.url==='https://raw.githubusercontent.com/'+REPOSITORY+'/'+a.pin+'/'+a.ref);
  ancestor(repoRoot,a.pin,PRIOR);requireTruth(fingerprint(exactBlob(repoRoot,a.pin,a.ref))===a.sourceDigest&&fingerprint(exactBlob(repoRoot,PRIOR,a.ref))===a.sourceDigest);
 }
 const targets=[];
 for(const articleId of ARTICLES)for(const locale of ['ko-KR','en']){
  const ko=locale==='ko-KR',slug=ko?articleId:articleId+'-en',variantId=articleId+(ko?'-ko':'-en');
  const e=entries.get(variantId),expected=rawScope.targets[targets.length],cover=prior.covers.find(c=>c.slug===slug&&c.locale===locale);
  const classification=STALE_ARTICLES.has(articleId)?'KNOWN_STALE_PAIR':'EXACT_LEGACY';
  requireTruth(e&&cover&&e.articleId===articleId&&e.locale===locale&&e.variantId===variantId&&e.publicUrl===SITE+'/'+slug+'/'&&e.publicUrl===cover.canonical&&Date.parse(e.publishedAt)===Date.parse(cover.publicPublishedAt)&&e.featureImage&&e.featureImage.publicUrl===cover.publicImageUrl&&e.featureImage.sourceFingerprint===cover.sourceDigest);
  requireTruth(keys(expected,['articleId','locale','identityDigest','classification'])&&expected.articleId===articleId&&expected.locale===locale&&expected.identityDigest===idDigest(e.ghostPostId)&&expected.classification===classification);
  requireTruth(fingerprint(exactBlob(repoRoot,PRIOR,e.featureImage.ref))===e.featureImage.sourceFingerprint);
  ancestor(repoRoot,e.priorAssetCarrier,PRIOR);
  targets.push(Object.freeze({ordinal:targets.length+1,articleId,locale,variantId,slug,binding:e,cover,classification,identityDigest:expected.identityDigest}));
 }
 return {targets:Object.freeze(targets),assets};
}
export function assertCleanMigrationCheckout(repoRoot,sourceSha){
 exactCommit(repoRoot,sourceSha);requireTruth(gitText(repoRoot,['rev-parse','HEAD'])===sourceSha);
 exactCommit(repoRoot,PRIOR);requireTruth(gitText(repoRoot,['rev-parse',PRIOR+'^{tree}'])===PRIOR_TREE);
 requireTruth(gitText(repoRoot,['status','--porcelain','--untracked-files=all'])==='');
}
export async function validateMigrationSource({repoRoot,sourceSha}){
 assertCleanMigrationCheckout(repoRoot,sourceSha);
 ancestor(repoRoot,PRE_NAVIGATION,APPROVED_NAVIGATION);ancestor(repoRoot,APPROVED_NAVIGATION,sourceSha);ancestor(repoRoot,PRIOR,sourceSha);
 requireTruth(gitText(repoRoot,['rev-list','--parents','-n','1',APPROVED_NAVIGATION])===APPROVED_NAVIGATION+' '+PRE_NAVIGATION);
 // Only the reviewed integrated migration squash can directly extend the
 // pinned navigation source. A later commit or merge cannot reauthorize it.
 requireTruth(gitText(repoRoot,['rev-list','--parents','-n','1',sourceSha])===sourceSha+' '+APPROVED_NAVIGATION);
 // Raw NUL records bind modes and complete blob IDs independent of textual
 // diff display, algorithm, locale, or patch rendering differences.
 const nav=git(repoRoot,['diff','--raw','--no-abbrev','--no-renames','--no-ext-diff','-z',PRE_NAVIGATION,APPROVED_NAVIGATION]);requireTruth(digest(nav)===NAVIGATION_RAW_DIFF_SHA);
 const names=git(repoRoot,['diff','--name-only','--no-renames','-z',APPROVED_NAVIGATION,sourceSha],'utf8');
 requireTruth(sameMembers(names.split('\0').filter(Boolean),MIGRATION_PATHS));
 return loadMigrationEvidence(repoRoot);
}
async function materializePrior(repoRoot,destination){
 const listing=new TextDecoder('utf-8',{fatal:true}).decode(git(repoRoot,['ls-tree','-r','-l','-z',PRIOR,'--','posts','assets']));
 requireTruth(listing.endsWith('\0'));let total=0;
 for(const record of listing.slice(0,-1).split('\0')){
  const m=/^100644 blob ([a-f0-9]{40}) +(\d+)\t([\s\S]+)$/.exec(record);requireTruth(m);
  const [,blob,sizeText,ref]=m,parts=ref.split('/'),size=Number(sizeText);
  requireTruth(['posts','assets'].includes(parts[0])&&parts.length>=2&&parts.every(x=>x&&x!=='.'&&x!=='..'&&!/[\\\x00-\x1f\x7f]/.test(x))&&Number.isSafeInteger(size)&&size>=0&&size<=MAX_PRIOR_BYTES-total);
  total+=size;const dest=path.resolve(destination,...parts);requireTruth(path.relative(destination,dest)===parts.join(path.sep));
  const bytes=git(repoRoot,['cat-file','blob',blob]);requireTruth(bytes.length===size);await mkdir(path.dirname(dest),{recursive:true});await writeFile(dest,bytes,{flag:'wx'});
 }
}
// Only approved data blobs reconstructed; no historical executable or current
// post content participates in the managed historical projection.
export async function withHistoricalMigrationTargets({repoRoot,evidence,client},operation){
 const priorRoot=await mkdtemp(path.join(tmpdir(),'ox0-approved-binding-data-'));
 try{
  await materializePrior(repoRoot,priorRoot);requireTruth(await client.getPublicationSiteOrigin()===SITE);
  const preparedTargets=[];
  for(const articleId of ARTICLES){
   const article=await prepareArticlePublicationSource({repoRoot:priorRoot,manifestPath:path.join(priorRoot,'posts',articleId,'article.json'),action:'draft',client,
    assetPublisher:{async planAsset(a){const p=evidence.assets.get(a.ref);requireTruth(p&&p.sourceDigest===a.fingerprint);return {action:'reuse',ref:a.ref,fingerprint:a.fingerprint,url:p.url};}}});
   requireTruth(article.context.loaded.bundle.article.articleId===articleId&&article.prepared.length===2);
   for(const p of article.prepared){
    const t=evidence.targets[preparedTargets.length],v=p.variant,d=p.projection;
    requireTruth(t.articleId===articleId&&t.variantId===v.variantId&&t.locale===v.locale&&t.slug===d.slug&&JSON.stringify(d.identityTags)===JSON.stringify(projectionIdentityTags({articleId,variantId:v.variantId,locale:v.locale}))&&d.featureImageFingerprint===t.binding.featureImage.sourceFingerprint);
    requireTruth(path.relative(priorRoot,d.featureImage).split(path.sep).join('/')===t.binding.featureImage.ref);
    for(const a of p.assetPlans){const matching=evidence.assets.get(a.ref);requireTruth(matching&&matching.pin===t.binding.priorAssetCarrier&&matching.url===a.url&&matching.sourceDigest===a.fingerprint);}
    preparedTargets.push(Object.freeze({...t,prepared:p}));
   }
  }
  requireTruth(preparedTargets.length===12);return await operation({priorRoot,targets:Object.freeze(preparedTargets)});
 }finally{await rm(priorRoot,{recursive:true,force:true});}
}
