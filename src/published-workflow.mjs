import {execFileSync} from 'node:child_process';
import {mkdtemp, lstat, readFile, rm, mkdir, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {prepareArticlePublicationSource} from './article-planning.mjs';
import {loadArticleManifest} from './article-manifest.mjs';
import {normalizeManifestRef} from './workflow-dispatch-control.mjs';
import {desiredPublishedPayload,publishPreparedLocales,validPublishedIdentity} from './published-lifecycle.mjs';
import {qualifyEditorialLocaleSet,verifyEditorialKicker} from './editorial-kicker.mjs';
import {prepareEditorialSeoGuard,editorialSeoEvidence} from './editorial-seo-guard.mjs';
import {prepareReviewedFirstPngCover,uploadReviewedFirstPngCover,verifyFirstPngCoverReceipt} from './published-first-cover.mjs';
import {publishPlannedMaterialAssets} from './material-resource-delivery.mjs';
import {planAssetDelivery} from './asset-publisher.mjs';
import {parseStrictJson} from './strict-json.mjs';
import {normalizeKnownCoverBinding,verifyUnchangedKnownCover} from './published-cover-provenance.mjs';

const SHA=/^[a-f0-9]{40}$/;
const ID=/^[a-f0-9]{24}$/;
const SAFE_REPO=/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
const REGISTRY='published-bindings.json';
const GIT_MAX_BUFFER=64*1024*1024;
const RAW_IMAGE_TYPES=new Map([
 ['.webp','image/webp'],['.jpg','image/jpeg'],['.jpeg','image/jpeg'],
 ['.gif','image/gif'],['.png','image/png'],['.svg','image/svg+xml']
]);
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const encRef=r=>r.split('/').map(encodeURIComponent).join('/');
function git(repoRoot,args, encoding) {
 // Only local, read-only Git object operations are used here. The
 // supported Ubuntu/macOS system executable and fixed child environment
 // avoid PATH shadowing, external Git config/loader variables and accidental
 // inheritance of the Ghost/GitHub publication credentials. The checkout's
 // local config is retained; no network operation or write needs a user
 // global config or credential helper.
 return execFileSync('/usr/bin/git',args,{
  cwd:repoRoot,encoding,maxBuffer:GIT_MAX_BUFFER,stdio:['ignore','pipe','pipe'],
  env:{PATH:'/usr/bin:/bin',LC_ALL:'C',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_OPTIONAL_LOCKS:'0'}
 });
}
function requireSha(v,n){if(!SHA.test(v??'')||/^0+$/.test(v))throw Error(n+' must be a full nonzero Git SHA');return v}
function requireDirectCommit(repoRoot,value,name){
 const sha=requireSha(value,name);
 let commit;
 try{commit=git(repoRoot,['rev-parse','--verify','--end-of-options',sha+'^{commit}'],'utf8').trim();}
 catch{throw Error(name+' must identify a direct Git commit');}
 // Git can peel a distinct annotated-tag object to the same commit. A
 // reviewed source or historical carrier must name that commit itself.
 if(commit!==sha)throw Error(name+' must identify a direct Git commit');
 return sha;
}
function assertAncestor(repoRoot,older,newer,olderName='asset carrier',newerName='approved source'){
 const a=requireDirectCommit(repoRoot,older,olderName),b=requireDirectCommit(repoRoot,newer,newerName);
 git(repoRoot,['merge-base','--is-ancestor','--end-of-options',a,b]);
}
function contentDigest(b){return 'sha256:'+createHash('sha256').update(b).digest('hex')}
function requireSafeRef(ref){
 // Use the same normalized, traversal-free path contract as the dispatch
 // surface. Preserve Unicode, spaces and repository grouping directories;
 // reject control characters that cannot safely enter line-based inventory.
 try{
  if(typeof ref!=='string'||ref==='posts/article.json'||/[\x00-\x1f\x7f]/.test(ref)||normalizeManifestRef(ref)!==ref)throw Error('invalid ref');
 }catch{throw Error('invalid Article manifest ref');}
}

export function validatePublicBindings(data){
 if(!data||data.version!==1||!Array.isArray(data.entries)||Object.keys(data).some(k=>!['version','entries'].includes(k)))throw Error('invalid published bindings registry');
 const byVariant=new Map(), ids=new Set();
 for(const e of data.entries) {
  if(!e||Object.keys(e).some(k=>!['articleId','variantId','locale','ghostPostId','publicUrl','publishedAt','priorAssetCarrier','featureImage'].includes(k)) ||
   ['articleId','variantId','locale'].some(k=>typeof e[k]!=='string'||!e[k].trim()||e[k].trim()!==e[k])||
   !['ko-KR','en'].includes(e.locale)||!ID.test(e.ghostPostId??'')||!validPublishedIdentity(e)||
   (own(e,'priorAssetCarrier')&&!SHA.test(e.priorAssetCarrier??'')))throw Error('invalid public binding entry');
  if(byVariant.has(e.variantId)||ids.has(e.ghostPostId))throw Error('duplicate public binding ownership');
  const cover=own(e,'featureImage')?normalizeKnownCoverBinding(e.featureImage,e.publicUrl):null;
  byVariant.set(e.variantId,Object.freeze({...e,...(cover?{featureImage:cover}:{})}));ids.add(e.ghostPostId);
 }
 return byVariant;
}
function readBindings(root, sourceSha) {
 const record=git(root,['ls-tree',sourceSha,'--',REGISTRY],'utf8').trim();
 if(!record)return new Map();
 if(!/^100644 blob [a-f0-9]{40}\tpublished-bindings[.]json$/.test(record))throw Error('invalid published bindings file mode');
 return validatePublicBindings(parseStrictJson(git(root,['show',sourceSha+':'+REGISTRY],'utf8')));
}
function assertExactInputs(repoRoot,sourceSha){
 git(repoRoot,['diff','--quiet',sourceSha,'--','posts','assets','host',REGISTRY]);
 if(git(repoRoot,['ls-files','--others','--','posts','assets','host',REGISTRY],'utf8').trim())throw Error('untracked publication input');
}
async function priorManifestByIdentity(root, articleId, manifestRefs){
 const refs=[];
 // The immutable prior tree already supplied exact regular article.json
 // paths. Inspect their identity claims, not unrelated historical directory
 // layout or wrong-case manifest-like files. A malformed actual manifest
 // still fails closed, since its identity cannot be proven unrelated.
 for(const ref of manifestRefs){
  const candidate=path.join(root,ref);
  const stat=await lstat(candidate);
  if(!stat.isFile()||stat.isSymbolicLink())throw Error('prior manifest is not a regular source file');
  const parsed=parseStrictJson(await readFile(candidate,'utf8'));
  if(parsed?.articleId===articleId){requireSafeRef(ref);refs.push(ref);}
 }
 if(refs.length>1)throw Error('prior article identity is ambiguous');
 return refs[0]??null;
}
function verifiedAssetBlob(repoRoot, carrier, asset) {
 const entry=git(repoRoot,['ls-tree','-z',carrier,'--',':(literal)'+asset.ref],'utf8');
 const match=/^100644 blob ([a-f0-9]{40})\t/.exec(entry);
 if(!match||entry.slice(match[0].length)!==asset.ref+'\0')return null;
 const bytes=git(repoRoot,['cat-file','blob',match[1]]);
 return bytes.length===asset.size&&contentDigest(bytes)===asset.fingerprint ? match[1] : null;
}
function assetCarrier({repoRoot,repository,sourceSha,legacyCarrier=null},asset){
 // Preserve already-published historical URLs when their exact bytes still
 // match. Otherwise use the deterministic first-parent content carrier.
 if(legacyCarrier)assertAncestor(repoRoot,legacyCarrier,sourceSha,'prior asset carrier');
 else requireDirectCommit(repoRoot,sourceSha,'approved source');
 const legacyBlob=legacyCarrier ? verifiedAssetBlob(repoRoot,legacyCarrier,asset) : null;
 const sha=legacyBlob ? legacyCarrier : requireSha(git(repoRoot,[
  'log','--first-parent','-1','--format=%H',sourceSha,'--',':(literal)'+asset.ref
 ],'utf8').trim(),'article asset carrier');
 if(!legacyBlob)assertAncestor(repoRoot,sha,sourceSha);
 const blob=legacyBlob??verifiedAssetBlob(repoRoot,sha,asset);
 if(!blob)throw Error('asset carrier does not contain the exact compiled asset bytes');
 return {sha,blob,url:'https://raw.githubusercontent.com/'+repository+'/'+sha+'/'+encRef(asset.ref)};
}
function usesGenericPriorProvider(context,hostPublisher){
 return Boolean(hostPublisher&&typeof hostPublisher.planAssetAtSource!=='function'&&!context?.legacyCarrier);
}
function readOnlyPriorAssets(context, hostPublisher) {
 // An explicit historical Raw carrier takes precedence. A source-aware
 // Raw host follows the existing exact Git carrier path. For a generic
 // host without a carrier, ask only its read-only planner whether the
 // archived asset identity already has a stable public delivery URL.
 const generic=usesGenericPriorProvider(context,hostPublisher);
 return {async planAsset(asset){
  if(generic){
   const {plan}=await planAssetDelivery(hostPublisher,asset);
   if(plan.action!=='reuse')throw Error('prior body asset is not proven reusable; reconciliation required');
   return plan;
  }
  return {action:'reuse',url:assetCarrier(context,asset).url,ref:asset.ref,fingerprint:asset.fingerprint};
 }};
}
async function materializePriorSource(repoRoot, priorSha, destination) {
 // Read only reviewed regular blobs, never export-filtered files or executable
 // code. Keep the total content within the existing Git buffer bound.
 const tree=new TextDecoder('utf-8',{fatal:true}).decode(
  git(repoRoot,['ls-tree','-r','-l','-z',priorSha,'--','posts','assets'])
 );
 if(tree && !tree.endsWith('\0'))throw Error('invalid prior source tree listing');
 const entries=[],manifestRefs=[];
 let total=0;
 for(const line of tree ? tree.slice(0,-1).split('\0') : []){
  const match=/^100644 blob ([a-f0-9]{40}) +(\d+)\t([\s\S]+)$/.exec(line);
  if(!match)throw Error('prior source contains an unsupported file mode or tree entry');
  const [,blob,sizeText,ref]=match;
  const parts=ref.split('/');
  if(!['posts','assets'].includes(parts[0])||parts.length<2||
     parts.some(part=>!part||part==='.'||part==='..'||part.includes('\\'))) {
   throw Error('prior source contains an invalid file path');
  }
  const target=path.resolve(destination,...parts);
  if(path.relative(destination,target)!==parts.join(path.sep))throw Error('prior source path escaped reconstruction root');
  const size=Number(sizeText);
  if(!Number.isSafeInteger(size)||size>GIT_MAX_BUFFER-total)throw Error('prior source exceeds the size bound');
  total+=size;
  entries.push({blob,size,target});
  // Include root-positioned historical claims too: a selected invalid root
  // manifest must be denied, never silently mistaken for an absent Article.
  if(parts[0]==='posts'&&parts.at(-1)==='article.json')manifestRefs.push(ref);
 }
 for(const {blob,size,target} of entries){
  const bytes=git(repoRoot,['cat-file','blob',blob]);
  if(bytes.length!==size)throw Error('prior source blob size mismatch');
  await mkdir(path.dirname(target),{recursive:true});
  await writeFile(target,bytes,{flag:'wx'});
 }
 return manifestRefs;
}
async function preparePrior({repoRoot,priorSha,repository,articleId,variants,bindings,hostRuntime,client}) {
 const r=await mkdtemp(path.join(tmpdir(),'ox0-pub-base-'));
 try {
  const manifestRefs=await materializePriorSource(repoRoot,priorSha,r);
  const ref=await priorManifestByIdentity(r,articleId,manifestRefs);
  if(!ref)return {exists:false,byVariant:new Map()};
  const carriers=new Set(variants.map(v=>bindings.get(v.variantId)?.priorAssetCarrier).filter(Boolean));
  if(carriers.size>1)throw Error('prior article has conflicting asset carriers');
  const carrier=[...carriers][0]??null;
  if(carrier)assertAncestor(repoRoot,carrier,priorSha,'prior asset carrier','previous source');
  const previous=await prepareArticlePublicationSource({
   manifestPath:path.join(r,ref),repoRoot:r,action:'draft',client,
   // Recompile as historical data with the trusted renderer and project
   // context; the production remote policy is applied to the desired output.
   compiler:hostRuntime.compiler,projectContext:hostRuntime.projectContext,
   assetPublisher:readOnlyPriorAssets({repoRoot,repository,sourceSha:priorSha,legacyCarrier:carrier},hostRuntime.assetPublisher)
  });
  return {exists:true,legacyCarrier:carrier,priorRoot:r,byVariant:new Map(previous.prepared.map(v=>[v.variant.variantId,v]))};
 }finally{await rm(r,{recursive:true,force:true});}
}
function desiredAssets(prepared){
 const assets=new Map();
 for(const v of prepared)for(const a of v.assetPlans??[]){
  if(assets.has(a.ref)&&JSON.stringify(assets.get(a.ref))!==JSON.stringify(a))throw Error('conflicting article asset plan');
  assets.set(a.ref,a);
 }
 return [...assets.values()];
}

// Confirmed results are source-bound receipts, not provider diagnostics or
// a claim about the current delivery state. Retain only the sanitized fields
// already validated by publishPlannedMaterialAssets.
function completedAssetReceipt({ref,fingerprint,action}){
 return {ref,fingerprint,action};
}
export class AssetPreparationFailure extends Error {
 constructor(reason,completedAssets,cause){
  super(reason,{cause});
  this.name='AssetPreparationFailure';
  this.reason=reason;
  this.completedAssets=completedAssets.map(completedAssetReceipt);
 }
}

function requireCanonicalRawUrl(url){
 const target=new URL(url);
 if(target.href!==url||target.protocol!=='https:'||target.hostname!=='raw.githubusercontent.com'||
    target.port||target.username||target.password||target.search||target.hash){
  throw Error('known prior Raw body asset carrier URL is not canonical');
 }
 return target;
}
function acceptedGenericRawCarrier({repoRoot,repository,sourceSha},asset,url){
 // A generic adapter may have retained a Raw URL without an explicit
 // legacy carrier binding. Its accepted delivery can name an earlier
 // ancestor (including a merged side-branch commit), not necessarily the
 // deterministic first-parent carrier. Prove that exact URL and Git object
 // against the approved prior source, rather than rewriting the URL.
 const target=requireCanonicalRawUrl(url);
 const prefix='/'+repository+'/',suffix='/'+encRef(asset.ref);
 if(!target.pathname.startsWith(prefix)||!target.pathname.endsWith(suffix)){
  throw Error('known prior Raw body asset URL does not cover the trusted repository and asset ref');
 }
 const sha=requireSha(target.pathname.slice(prefix.length,-suffix.length),'historical Raw asset carrier');
 if(url!=='https://raw.githubusercontent.com'+prefix+sha+suffix)throw Error('known prior Raw body asset carrier URL is not canonical');
 assertAncestor(repoRoot,sha,sourceSha,'historical Raw asset carrier','previous source');
 const blob=verifiedAssetBlob(repoRoot,sha,asset);
 if(!blob)throw Error('known prior Raw body asset carrier does not contain the exact compiled asset bytes');
 return {sha,blob,url};
}
async function verifyHistoricalRawDelivery({prior,asset,hostPublisher,priorCarrierContext,fetchImpl,genericRaw=false}){
 if(!priorCarrierContext)throw Error('known prior body asset carrier evidence is missing');
 // The historical source selected the accepted URL; deriving from current
 // HEAD can silently rewrite it even when the current bytes match again.
 const carrier=genericRaw?acceptedGenericRawCarrier(priorCarrierContext,asset,prior.url):assetCarrier(priorCarrierContext,asset);
 requireCanonicalRawUrl(carrier.url);
 if(prior.url!==carrier.url)throw Error('known prior body asset URL differs from its exact historical carrier');
 if(typeof hostPublisher?.planAssetAtSource==='function'){
  const {plan}=await planAssetDelivery({planAsset:a=>hostPublisher.planAssetAtSource(a,carrier.sha,carrier.blob)},asset);
  if(plan.action!=='reuse'||plan.url!==prior.url)throw Error('known prior Raw body asset delivery evidence changed');
  return;
 }
 // Legacy explicit Raw bindings can lack a source-aware host. The exact
 // immutable URL was constructed from a reviewed Git blob, not live input.
 // Prove public delivery of those bytes directly, with no credentials,
 // redirects, upload, URL substitution or unbounded response.
 const type=RAW_IMAGE_TYPES.get(path.posix.extname(asset.filename).toLowerCase());
 if(!type||!Number.isSafeInteger(asset.size)||asset.size<=0||asset.size>GIT_MAX_BUFFER)throw Error('known prior Raw body asset delivery size/type is invalid');
 const response=await fetchImpl(carrier.url,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 const declared=response.headers.get('content-length');
 if(response.status!==200||response.redirected||response.url!==carrier.url||response.headers.has('content-range')||
    response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()!==type||!response.body||
    (declared!=null&&(!/^\d+$/.test(declared)||Number(declared)>GIT_MAX_BUFFER))){
  try{await response.body?.cancel();}catch{/* invalid remains invalid */}
  throw Error('known prior Raw body asset delivery unavailable or unsafe');
 }
 let bytes=0;
 const hash=createHash('sha256');
 for await(const chunk of response.body){
  bytes+=chunk.byteLength;
  if(bytes>asset.size)throw Error('known prior Raw body asset delivery exceeds exact size');
  hash.update(chunk);
 }
 if(bytes!==asset.size||'sha256:'+hash.digest('hex')!==asset.fingerprint)throw Error('known prior Raw body asset delivery fingerprint mismatch');
}

export function verifiedAssetDelivery({priorPlans,hostPublisher,known,carrierContext,priorCarrierContext,fetchImpl=globalThis.fetch}) {
 const existing=new Map(priorPlans.map(p=>[p.ref,p]));
 // Only the generic first-publication route may use the host's upload operation.
 const publishFirstAsset=!known&&typeof hostPublisher?.planAssetAtSource!=='function'
  &&typeof hostPublisher?.publishAsset==='function' ? hostPublisher.publishAsset.bind(hostPublisher) : null;
 return {...(publishFirstAsset ? {publishAsset:publishFirstAsset} : {}),async planAsset(asset){
  const prior=existing.get(asset.ref);
  if(prior?.action==='reuse'&&prior.fingerprint===asset.fingerprint&&prior.size===asset.size){
   // A generic provider's old reuse plan is evidence, not an immutable Git
   // carrier. Recheck it on both current preparations without changing the
   // accepted delivery URL or granting known-post publication authority.
   if(known){
    if(usesGenericPriorProvider(priorCarrierContext??carrierContext,hostPublisher)){
     const {plan}=await planAssetDelivery(hostPublisher,asset);
     if(plan.action!=='reuse'||plan.url!==prior.url)throw Error('known prior body asset reuse evidence changed; reconciliation required');
     // A Raw delivery does not become a generic provider's opaque storage
     // identity just because that adapter lacks the source-aware method.
     // Keep its same normalized reuse proof and independently verify the
     // public bytes at the exact approved historical URL.
     // A DNS root-dot alias is still Raw-like, never an escape to
     // opaque generic storage. Canonical validation below rejects it.
     if(new URL(prior.url).hostname.replace(/\.$/,'')==='raw.githubusercontent.com'){
      await verifyHistoricalRawDelivery({prior,asset,hostPublisher,priorCarrierContext,fetchImpl,genericRaw:true});
     }
    }else{
     await verifyHistoricalRawDelivery({prior,asset,hostPublisher,priorCarrierContext,fetchImpl});
    }
   }
   return prior;
  }
  if(typeof hostPublisher?.planAssetAtSource!=='function'){
   if(!known&&hostPublisher)return hostPublisher.planAsset(asset);
   const e=Error('local body asset requires the trusted exact-source GitHub Raw publisher');
   e.reason='LOCAL_BODY_ASSET_CHANGE_REQUIRES_PROVENANCE';
   throw e;
  }
  const carrier=assetCarrier(carrierContext,asset);
  const plan=await hostPublisher.planAssetAtSource(asset,carrier.sha,carrier.blob);
  if(plan?.action!=='reuse'||plan.url!==carrier.url)throw Error('body asset delivery does not match the exact trusted carrier');
  return plan;
 }};
}

export async function runPublishedWorkflow({
 context,repoRoot,priorSha,repository,client,hostRuntime,planningOnly,authorizedFirst,assertFreshAuthority,fetchImpl=globalThis.fetch,editorialSeoAuthority=null,editorialRelease=null
}){
 requireSafeRef(context.manifestRef);
 requireSha(context.sourceSha,'source');requireSha(priorSha,'previous source');
 if(!SAFE_REPO.test(repository??''))throw Error('GitHub repository identity is missing');
 // Establish direct commit identity before checking distinctness or
 // reconstructing a historical tree; a tag alias is not a prior commit.
 assertAncestor(repoRoot,priorSha,context.sourceSha,'previous source','source');
 if(priorSha===context.sourceSha)throw Error('previous source must precede approved source');
 if(git(repoRoot,['rev-parse','HEAD'],'utf8').trim()!==context.sourceSha)throw Error('publication source is not checked out');
 assertExactInputs(repoRoot,context.sourceSha);
 await assertFreshAuthority();
 const manifestPath=path.join(repoRoot,context.manifestRef);
 const {bundle:{article}}=await loadArticleManifest({manifestPath,repoRoot});
 const {articleId,variants}=article;
 const bindings=readBindings(repoRoot,context.sourceSha);
 const prior=await preparePrior({repoRoot,priorSha,repository,articleId,variants,bindings,hostRuntime,client});
 // The old public URL is part of the managed projection, not a version token
 // to regenerate for unrelated source changes. Keep exact accepted bytes.
 const assetPublisher=verifiedAssetDelivery({priorPlans:desiredAssets([...prior.byVariant.values()]),
  hostPublisher:hostRuntime.assetPublisher,known:prior.exists,
  carrierContext:{repoRoot,repository,sourceSha:context.sourceSha,legacyCarrier:prior.legacyCarrier},
  priorCarrierContext:{repoRoot,repository,sourceSha:priorSha,legacyCarrier:prior.legacyCarrier},fetchImpl
 });
 const renderer={...hostRuntime,assetPublisher};
 const fresh=await prepareArticlePublicationSource({repoRoot,manifestPath,action:'publish',...renderer,client});
 const approvedKickers=new Map();
 async function prepareLocales(prepared) {
  const kickerProofs=editorialRelease?.preflightOnly
   ?await editorialRelease.preflightKickers(prepared,prior.byVariant)
   :await qualifyEditorialLocaleSet(prepared,prior.byVariant,client,approvedKickers);
  const locales=[];
  for(const v of prepared){
   const {variantId,locale}=v.variant;
   const bound=bindings.get(variantId)??null;
   if(bound&&(bound.articleId!==articleId||bound.locale!==locale))throw Error('source identity differs from approved public binding');
   const old=prior.byVariant.get(variantId)??null;
   if(old&&old.variant.locale!==locale)throw Error('previous locale ownership differs');
   const {kicker,priorKicker}=kickerProofs.get(variantId);
   const first=authorizedFirst&&!prior.exists&&!bound;
   const localFeature=v.projection.featureImage&&!/^https:\/\//.test(v.projection.featureImage);
   const firstCover=first&&localFeature?await prepareReviewedFirstPngCover(v,repoRoot):null;
   const coverProof=firstCover?null:await verifyUnchangedKnownCover({prior:old,priorRoot:prior.priorRoot,desired:v,repoRoot,binding:bound,client,fetchImpl});
   let priorPayload=old?desiredPublishedPayload(old,{coverProof,kicker:priorKicker}):null;
   const desired=desiredPublishedPayload(v,{coverProof,firstCover,kicker});
   if(editorialRelease&&old)priorPayload=await editorialRelease.priorPayload({articleId,variantId,locale,binding:bound,old,prior:priorPayload,desired});
   const target={articleId,variantId,locale,binding:bound,priorSourceSha:priorSha,candidateSourceSha:context.sourceSha,prior:priorPayload,desired,kicker,priorKicker,authorizedFirst:first,firstCover};
   const authority=editorialRelease?await editorialRelease.qualifyLocale(target):editorialSeoAuthority;
   const seoGuard=editorialRelease?.preflightOnly?null:prepareEditorialSeoGuard({...target,authority});
   locales.push({locale,binding:bound,prior:priorPayload,desired,kicker,priorKicker,seoGuard,authorizedFirst:first,firstCover});
  }
  return locales;
 }
 const locales=await prepareLocales(fresh.prepared);
 // The fixed-batch adapter uses the same source, asset and cover preparation
 // for its global read-only proof. It cannot enter the mutation operation
 // with virtual preflight kicker identities.
 if(editorialRelease?.preflightOnly){
  if(!planningOnly)throw Error('EDITORIAL_BATCH_PREFLIGHT_READ_ONLY');
  return {status:'PLANNED',variants:locales.map(v=>({locale:v.locale,operation:v.authorizedFirst?'first':'revision'})),completedAssets:[]};
 }
 const latestBodyPlans=new Map();
 async function verifyLocaleAssets(index){
  const v=fresh.prepared[index],bound=bindings.get(v.variant.variantId)??null;
  for(const asset of v.assetPlans??[]){
   const expected=latestBodyPlans.get(asset.ref);
   if(!expected)throw Error('missing preflight body asset evidence');
   // Read-only exact replanning: no upload here, no projection rewrite.
   // Once independently observed reusable, an asset may not regress.
   const {plan}=await planAssetDelivery(assetPublisher,asset);
   if(plan.url!==expected.url||(expected.action==='reuse'&&plan.action!=='reuse')){
    throw Error('body asset delivery evidence changed during locale verification');
   }
   latestBodyPlans.set(asset.ref,plan);
  }
  if(bound?.featureImage){
   await verifyUnchangedKnownCover({prior:prior.byVariant.get(v.variant.variantId),priorRoot:prior.priorRoot,
    desired:v,repoRoot,binding:bound,client,fetchImpl});
  }
 }
 const completedAssets=[];
 const result=await publishPreparedLocales({client,locales,planningOnly,assertFreshAuthority,
  verifyEditorialReleaseLocale:editorialRelease?event=>editorialRelease.verifyLocale({...event,variantId:fresh.prepared[event.index].variant.variantId,
   verifyFinalAssetDelivery:async()=>{
    await verifyLocaleAssets(event.index);
    if(event.firstCoverReceipt)await verifyFirstPngCoverReceipt(event.firstCoverReceipt,client,fetchImpl);
   }}):null,
  verifyBeforeLocaleAssets:verifyLocaleAssets,verifyFinalAssets:verifyLocaleAssets,
  coverOperations:{upload:(plan,markWriteAttempted,kicker)=>editorialRelease?.reuseFirstCover
   ?editorialRelease.reuseFirstCover(plan,async()=>{await verifyEditorialKicker(client,kicker);await assertFreshAuthority();})
   :uploadReviewedFirstPngCover({plan,client,assertFreshAuthority:async()=>{await verifyEditorialKicker(client,kicker);await assertFreshAuthority();},markWriteAttempted,fetchImpl}),
   verify:receipt=>verifyFirstPngCoverReceipt(receipt,client,fetchImpl)},
  async prepareAssets(){
   const initialAssets=desiredAssets(fresh.prepared);
   try {
    // Keep each confirmed result as it completes. If a later provider call
    // fails or loses its acknowledgement, its storage outcome is unknown;
    // earlier confirmed results must still be available, with no retry.
    for(const asset of initialAssets){
     const [completed]=await publishPlannedMaterialAssets({plans:[asset],repoRoot,assetPublisher});
     completedAssets.push(completedAssetReceipt(completed));
    }
   }catch(cause){
    throw new AssetPreparationFailure('ASSET_PUBLICATION_FAILED',completedAssets,cause);
   }
   try {
    await assertFreshAuthority();
    assertExactInputs(repoRoot,context.sourceSha);
    const again=await prepareArticlePublicationSource({repoRoot,manifestPath,action:'publish',...renderer,client});
    const againLocales=await prepareLocales(again.prepared);
    const snapshot=(prepared,targets)=>JSON.stringify(prepared.map((x,i)=>({source:x.sourceFingerprint,payload:targets[i].desired,firstCover:targets[i].firstCover,kicker:targets[i].kicker,seo:editorialSeoEvidence(targets[i].seoGuard),remote:x.remoteResourceApprovals,
     assets:(x.assetPlans??[]).map(({action,...asset})=>asset)})));
    if(snapshot(again.prepared,againLocales)!==snapshot(fresh.prepared,locales))throw Error('authorized source/output or asset target changed after preflight');
    // A completed publish may become reusable. An initially reused asset had
    // no upload, however: needing publication now must stop before Ghost.
    // Recheck the deduplicated plans too, rejecting conflicting locale actions.
    const initialActions=new Map(initialAssets.map(asset=>[asset.ref,asset.action]));
    const revalidatedAssets=desiredAssets(again.prepared);
    if(revalidatedAssets.some(asset=>initialActions.get(asset.ref)==='reuse'&&asset.action==='publish')){
     throw Error('asset action changed after preflight');
    }
    for(const asset of revalidatedAssets)latestBodyPlans.set(asset.ref,asset);
   }catch(cause){
    throw new AssetPreparationFailure('ASSET_SOURCE_REVALIDATION_FAILED',completedAssets,cause);
   }
  }
 });
 // Later locale failures do not undo storage preparation. Report the same
 // sanitized confirmed results alongside every publication outcome; a
 // planning-only result has an empty list and performs no asset operation.
 return {...result,completedAssets};
}
export function freshMainAuthority({repository,sourceSha,token,fetchImpl=globalThis.fetch}){
 if(!SAFE_REPO.test(repository??'')||!token)throw Error('trusted GitHub main read is unavailable');
 requireSha(sourceSha,'source');
 return async ()=>{
   const response=await fetchImpl('https://api.github.com/repos/'+repository+'/git/ref/heads/main',{
    headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'},
    redirect:'error',signal:AbortSignal.timeout(15000)
   });
   if(response.status!==200)throw Error('protected main advanced or could not be verified');
   const ref=await response.json();
   if(ref?.ref!=='refs/heads/main'||ref.object?.type!=='commit'||ref.object?.sha!==sourceSha){
    throw Error('protected main advanced or could not be verified');
   }
 };
}
