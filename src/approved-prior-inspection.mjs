import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {prepareArticlePublicationSource} from './article-planning.mjs';
import {createHtmlCardLexical} from './lexical.mjs';
import {projectionIdentityTags} from './projection-identity.mjs';
import {projectionLookupTag,projectionManagedSnapshot,projectionSnapshotHash,getProjectionSyncHash,getProjectionSourceFingerprint,assertProjectionManagedAndUnchanged,replaceProjectionPublisherTags,normalizeProjectionIdentityTags,SYNC_TAG_PREFIX,REVISION_TAG_PREFIX} from './projection-managed-state.mjs';

export const PRIOR='e3932e2b5e3068c772fe80b994117280dc1dcf2a';
const TREE='8665db6ef71afa461112e2527e0807b2b80b7417';
const EVIDENCE_SHA='ff6510d1a46e7982fedc7bf6d976acc7cd33144f262c19b56b01d7d4301c3c79';
export const SITE='https://blog.ox0.uk';
const TAG_FIELDS='name,slug';
const IDENTITY_FIELDS='id,slug,status,visibility,url,published_at,updated_at';
const CONTENT_FIELDS=IDENTITY_FIELDS+',title,lexical,custom_excerpt,feature_image,feature_image_alt,featured,canonical_url';
const SOURCE_TAG_SLUG=/^hash-ox0-source-[a-z0-9-]+$/;
const POST_ID=/^[a-f0-9]{24}$/;
const BODY_FIELDS=['lexical','html','mobiledoc','plaintext'];
const ARTICLES=['muse-glimmer-1-5-sol-hard-coding-deathmatch','local-llm-benchmark-bonus-2-rust-batch-design','local-llm-benchmark-bonus-3-java-batch-design','local-llm-benchmark-bonus-4-rust-feedback-context7','local-llm-benchmark-bonus-5-arkst-contract-feedback','local-llm-benchmark-bonus-6-arkst-tool-evidence'];
const SHA=/^[a-f0-9]{40}$/;
const digest=b=>createHash('sha256').update(b).digest('hex');
const sortOrdinalStrings=values=>[...values].sort((left,right)=>left<right?-1:left>right?1:0);
const sameStrings=(left,right)=>JSON.stringify(sortOrdinalStrings(left))===JSON.stringify(sortOrdinalStrings(right));
const git=(root,args)=>execFileSync('/usr/bin/git',['-C',root,...args],{env:{PATH:'/usr/bin:/bin',LANG:'C',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null'},stdio:['ignore','pipe','pipe']});
const gitText=(root,args)=>git(root,args).toString('utf8').trim();

export function requireInspectionContext(env,event){
 const input=event?.inputs;
 if(env.GITHUB_ACTIONS!=='true'||env.GITHUB_EVENT_NAME!=='workflow_dispatch'||env.GITHUB_REF!=='refs/heads/main'
   ||env.GITHUB_REPOSITORY!=='luceat-lux-vestra/ox0-blog'||!SHA.test(env.GITHUB_SHA??'')
   ||env.OX0_ARTICLE_SOURCE_SHA!==env.GITHUB_SHA||input?.source_sha!==env.GITHUB_SHA
   ||input.operation!=='inspect-prior'||input.manifest_path!=='approved-prior-inventory'||(input.publish_confirmation??'')!==''||(input.previous_source_sha??'')!==''){
  throw Error('INSPECTION_CONTEXT_NOT_APPROVED');
 }
 return env.GITHUB_SHA;
}

// Exactly six source Article identities, both locales. Their source variants
// are rechecked against the immutable prior Git tree before any inventory read.
// Only the four legacy B2/B3 locale variants identified by the actual
// protected read-only inspection are candidates for a metadata-only plan.
// No write entrypoint is provided; the previous observation is not authority.
const METADATA_REPAIR_ARTICLES=new Set(['local-llm-benchmark-bonus-2-rust-batch-design','local-llm-benchmark-bonus-3-java-batch-design']);
const TARGETS=ARTICLES.flatMap(articleId=>['ko-KR','en'].map(locale=>{
 const ko=locale==='ko-KR',slug=ko?articleId:articleId+'-en';
 const identityTags=projectionIdentityTags({articleId,variantId:articleId+(ko?'-ko':'-en'),locale});
 return {articleId,locale,slug,identityTags,source:projectionLookupTag(identityTags)};
}));
const targetBySource=new Map(TARGETS.map(t=>[t.source,t]));
const targetBySlug=new Map(TARGETS.map(t=>[t.slug,t]));

function exactQuery(query,keys){return sameStrings(query.keys(),keys)}
function isAllowedRead(url,options){
 return url.origin===SITE&&!url.username&&!url.password&&!url.hash
  &&url.pathname.startsWith('/ghost/api/admin/')&&options?.method==='GET'&&options.body==null;
}
function isMetadataQuery(query,keys){
 return exactQuery(query,[...keys,'fields','include'])&&query.get('fields')===IDENTITY_FIELDS&&query.get('include')==='tags';
}
function isTagQuery(resource,query){
 return resource==='tags/'&&exactQuery(query,['filter','limit','fields'])&&query.get('limit')==='2'&&query.get('fields')===TAG_FIELDS;
}
function isTagListQuery(resource,query){
 return resource==='posts/'&&isMetadataQuery(query,['filter','limit'])&&query.get('limit')==='2';
}
function isContentQuery(resource,query){
 return resource==='posts/'&&exactQuery(query,['filter','limit','fields','formats','include'])&&query.get('limit')==='2'
  &&query.get('fields')===CONTENT_FIELDS&&query.get('formats')==='lexical'&&query.get('include')==='tags';
}
function contentFilter(id,tagSlug){return "id:'"+id+"'+status:published+visibility:public+tag:"+tagSlug}
function denyRead(){throw Error('INSPECTION_READ_ONLY_TRANSPORT')}

function createInspectionReadScope(){
 const sourceSlugs=new Map(),candidates=new Map(),authorizedIds=new Map();
 function clearTarget(target){
  for(const [tagSlug,t] of sourceSlugs)if(t===target)sourceSlugs.delete(tagSlug);
  candidates.delete(target.slug);
  for(const [id,t] of authorizedIds)if(t.target===target)authorizedIds.delete(id);
 }
 async function tagLookup(query,get){
  const tag=/^name:'(#ox0-source-[a-f0-9]{64})'$/.exec(query.get('filter')??'')?.[1],target=targetBySource.get(tag);
  if(!target)denyRead();
  clearTarget(target);
  const response=await get();
  if(!response.ok)return response;
  const tags=(await response.clone().json()).tags;
  if(Array.isArray(tags)&&tags.length===1&&tags[0]?.name===target.source
   &&SOURCE_TAG_SLUG.test(tags[0]?.slug??'')){
   if(sourceSlugs.has(tags[0].slug))denyRead(); // Never authorize a collided tag slug.
   sourceSlugs.set(tags[0].slug,target);
  }
  return response;
 }
 async function listByTag(query,get){
  const tagSlug=/^tag:(hash-ox0-source-[a-z0-9-]+)$/.exec(query.get('filter')??'')?.[1],target=sourceSlugs.get(tagSlug);
  if(!target)denyRead();
  sourceSlugs.delete(tagSlug); // One exact tag→list transition.
  const response=await get();
  if(!response.ok)return response;
  const posts=(await response.clone().json()).posts;
  if(Array.isArray(posts)&&posts.length===1&&eligibleMetadata(posts[0],target)){
   candidates.set(target.slug,{id:posts[0].id,tagSlug,hash:identityDigest(posts[0])});
  }
  return response;
 }
 async function readStableSlug(slug,get){
  const target=targetBySlug.get(slug),candidate=candidates.get(slug);
  if(!target||!candidate)denyRead();
  candidates.delete(slug);
  const response=await get();
  if(!response.ok)return response;
  const posts=(await response.clone().json()).posts;
  if(Array.isArray(posts)&&posts.length===1&&eligibleMetadata(posts[0],target)&&candidate.hash===identityDigest(posts[0])){
   if(authorizedIds.has(candidate.id))denyRead();
   authorizedIds.set(candidate.id,{target,tagSlug:candidate.tagSlug,hash:candidate.hash});
  }
  return response;
 }
 // Content is not fetched by an unconstrained by-ID endpoint. The server
 // must still find this exact ID with a public/published status and source tag.
 async function readVerifiedContent(query,get){
  const filter=query.get('filter')??'';
  const id=/^id:'([a-f0-9]{24})'\+/.exec(filter)?.[1],approved=authorizedIds.get(id);
  if(!approved||filter!==contentFilter(id,approved.tagSlug))denyRead();
  authorizedIds.delete(id);
  const response=await get();
  if(!response.ok)return response;
  const posts=(await response.clone().json()).posts;
  if(!Array.isArray(posts)||posts.length>1)denyRead();
  if(posts.length===1&&(!eligibleContent(posts[0],approved.target)||identityDigest(posts[0])!==approved.hash))denyRead();
  return response;
 }
 return {tagLookup,listByTag,readStableSlug,readVerifiedContent};
}

export function ghostGetOnly(fetchImpl=globalThis.fetch){
 const scope=createInspectionReadScope();
 return async(raw,options)=>{
  const url=new URL(raw),resource=url.pathname.replace(/^\/ghost\/api\/admin\//,'');
  if(!isAllowedRead(url,options))denyRead();
  const query=url.searchParams,get=()=>fetchImpl(raw,{...options,redirect:'error'});
  if(resource==='site/'&&exactQuery(query,[]))return get();
  if(isTagQuery(resource,query))return scope.tagLookup(query,get);
  if(isTagListQuery(resource,query))return scope.listByTag(query,get);
  if(isMetadataQuery(query,[])&&resource.startsWith('posts/slug/')&&resource.endsWith('/')){
   return scope.readStableSlug(resource.slice('posts/slug/'.length,-1),get);
  }
  if(isContentQuery(resource,query))return scope.readVerifiedContent(query,get);
  denyRead();
 };
}
// The general publisher client stays unchanged. This facade requests only
// identity fields until the transport has independently established the exact
// published subject. No body format is requested on either metadata lookup.
export function createApprovedInspectionReader(client){
 const tagsForId=new Map();
 return Object.freeze({
  getPublicationSiteOrigin:client.getPublicationSiteOrigin.bind(client),
  async getPostsBySourceTag(source){
   const target=targetBySource.get(source);if(!target)denyRead();
   for(const [id,entry] of tagsForId)if(entry.source===source)tagsForId.delete(id);
   const result=await client.request('tags/',{query:{filter:"name:'"+source+"'",limit:2,fields:TAG_FIELDS}});
   const tags=result?.tags;
   if(!Array.isArray(tags))denyRead();
   if(tags.length===0)return [];
   if(tags.length!==1||tags[0]?.name!==source||!SOURCE_TAG_SLUG.test(tags[0]?.slug??''))denyRead();
   const tagSlug=tags[0].slug;
   const list=await client.request('posts/',{query:{filter:'tag:'+tagSlug,limit:2,fields:IDENTITY_FIELDS,include:'tags'}});
   const posts=list?.posts;if(!Array.isArray(posts))denyRead();
   if(posts.length===1&&eligibleMetadata(posts[0],target))tagsForId.set(posts[0].id,{source,tagSlug});
   return posts;
  },
  async getPostBySlug(slug){
   if(!targetBySlug.has(slug))denyRead();
   const result=await client.request('posts/slug/'+encodeURIComponent(slug)+'/',{query:{fields:IDENTITY_FIELDS,include:'tags'}});
   return Array.isArray(result?.posts)&&result.posts.length===1?result.posts[0]:null;
  },
  async getPostById(id){
   const entry=tagsForId.get(id);if(!entry||!POST_ID.test(id))denyRead();
   tagsForId.delete(id);
   const result=await client.request('posts/',{query:{filter:contentFilter(id,entry.tagSlug),limit:2,fields:CONTENT_FIELDS,formats:'lexical',include:'tags'}});
   return Array.isArray(result?.posts)&&result.posts.length===1?result.posts[0]:null;
  }
 });
}
function reader(client){return Object.freeze(Object.fromEntries(['getPublicationSiteOrigin','getPostsBySourceTag','getPostBySlug','getPostById'].map(k=>[k,client[k].bind(client)])))}
function validDate(value){
 const m=typeof value==='string'?/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?(?:Z|[+-]\d{2}:\d{2})$/.exec(value):null;
 if(!m)return false;const wall=m[1]+'.'+(m[2]??'').padEnd(3,'0')+'Z';const parsed=new Date(wall);
 return Number.isFinite(parsed.getTime())&&parsed.toISOString()===wall&&Number.isFinite(Date.parse(value));
}
function tagNames(p){return p.tags.map(t=>typeof t==='string'?t:t?.name)}
function eligibleIdentity(p,d){
 if(!p||p.status!=='published'||p.visibility!=='public'||typeof p.id!=='string'||!POST_ID.test(p.id)
  ||p.slug!==d.slug||p.url!==SITE+'/'+d.slug+'/'||!validDate(p.published_at)||!validDate(p.updated_at)
  ||!Array.isArray(p.tags))return false;
 const tags=tagNames(p);if(!tags.every(t=>typeof t==='string'))return false;
 const identity=tags.filter(t=>/^#ox0-(article|page|locale|source)-/i.test(t));
 return sameStrings(identity,d.identityTags);
}
function eligibleMetadata(p,d){return eligibleIdentity(p,d)&&!BODY_FIELDS.some(k=>Object.hasOwn(p,k))}
function eligibleContent(p,d){return eligibleIdentity(p,d)&&typeof p.lexical==='string'}
function identityDigest(p){return digest(JSON.stringify({id:p.id,url:p.url,publishedAt:p.published_at,version:p.updated_at,tags:tagNames(p)}))}
function state(p){return {id:p.id,url:p.url,publishedAt:p.published_at,version:p.updated_at,tags:tagNames(p),managed:projectionManagedSnapshot(p)}}

// Plan only against a freshly inspected exact public projection. Require both
// stale but well-formed internal values and the original canonical tag order;
// damaged, missing, duplicate, or reordered tags require separate evidence.
// Never serialize values, Ghost IDs, or an executable update payload.
function planMetadataReconciliation({prepared,post,fieldEquality,publicationInstantMatches,storedSyncHashMatches,sourceRevisionMatches,exact}){
 const d=prepared.projection,target=targetBySlug.get(d.slug);
 if(!target||!METADATA_REPAIR_ARTICLES.has(target.articleId))return null;
 const state=status=>({status,activationAuthorized:false});
 if(target.locale!==prepared.variant.locale||!sameStrings(target.identityTags,d.identityTags)||
     !eligibleContent(post,target))return state('BLOCKED_IDENTITY');
 if(!publicationInstantMatches||!Object.values(fieldEquality).every(Boolean))return state('BLOCKED_PUBLIC_DRIFT');
 if(exact)return state('ALREADY_MATCHING');
 if(storedSyncHashMatches||sourceRevisionMatches)return state('BLOCKED_UNAPPROVED_EVIDENCE_PATTERN');
 try{
  const revision=getProjectionSourceFingerprint(post),sync=getProjectionSyncHash(post);
  if(!revision||!sync)return state('BLOCKED_INTERNAL_TAG_SHAPE');
  const identity=normalizeProjectionIdentityTags(d.identityTags);
  const names=tagNames(post),oldTail=[...identity,REVISION_TAG_PREFIX+revision.slice('sha256:'.length),SYNC_TAG_PREFIX+sync];
  if(JSON.stringify(names)!==JSON.stringify([...d.tags,...oldTail]))return state('BLOCKED_INTERNAL_TAG_SHAPE');
  const replacement=replaceProjectionPublisherTags(post.tags,identity,projectionSnapshotHash(post),{sourceFingerprint:prepared.sourceFingerprint});
  // Verify the plan changes exactly the two internal evidence tag values.
  // Public tags, source identity, content and publication data remain exact.
  if(names.length!==replacement.length||names.slice(0,-2).some((name,i)=>name!==replacement[i])||
      names.at(-2)===replacement.at(-2)||names.at(-1)===replacement.at(-1))return state('BLOCKED_INTERNAL_TAG_SHAPE');
  const candidate={...post,tags:replacement};
  if(JSON.stringify(projectionManagedSnapshot(candidate))!==JSON.stringify(projectionManagedSnapshot(post)))return state('BLOCKED_PUBLIC_DRIFT');
  assertProjectionManagedAndUnchanged(candidate,identity,{requireSourceFingerprint:true});
  if(getProjectionSourceFingerprint(candidate)!==prepared.sourceFingerprint)return state('BLOCKED_INTERNAL_TAG_SHAPE');
  return {...state('METADATA_ONLY_PLAN_VERIFIED'),changedInternalEvidence:['sourceRevision','syncHash']};
 }catch{return state('BLOCKED_INTERNAL_TAG_SHAPE')}
}

export async function inspectPreparedPrior({prepared,cover,client:raw}){
 const client=reader(raw),locale=prepared.variant.locale,d=prepared.projection;
 let matches,p,bySlug,byId,actual;
 try{
  matches=await client.getPostsBySourceTag(projectionLookupTag(d.identityTags));
  if(matches.length!==1)return {locale,status:'IDENTITY_NOT_UNIQUE'};
  p=matches[0];if(!eligibleMetadata(p,d))return {locale,status:'PUBLIC_IDENTITY_NOT_VERIFIED'};
  bySlug=await client.getPostBySlug(d.slug);
  if(!eligibleMetadata(bySlug,d)||identityDigest(bySlug)!==identityDigest(p))return {locale,status:'PUBLIC_IDENTITY_NOT_STABLE'};
  byId=await client.getPostById(p.id);
  if(!eligibleContent(byId,d)||identityDigest(byId)!==identityDigest(p))return {locale,status:'PUBLIC_PROJECTION_CHANGED_DURING_READ'};
  p=byId;actual=state(p);
 }catch{return {locale,status:'READ_OR_MANAGED_TAG_VALIDATION_STOPPED'};}
 const expected={title:d.title,slug:d.slug,lexical:createHtmlCardLexical(prepared.compiledDocument.htmlFragment),custom_excerpt:d.excerpt??null,
  feature_image:cover.publicImageUrl,feature_image_alt:d.featureImageAlt??null,featured:d.featured,visibility:d.visibility,status:'published',canonical_url:d.canonicalUrl??null,tags:d.tags};
 const fieldEquality=Object.fromEntries(Object.keys(expected).map(k=>[k,JSON.stringify(expected[k])===JSON.stringify(actual.managed[k])]));
 let managedState='LEGACY_MANAGED_MISMATCH',storedSyncHashMatches=false,sourceRevisionMatches=false;
 // Independent diagnostics: one invalid publisher tag must not erase valid
 // evidence from the other. Neither result independently authorizes MATCH.
 try{storedSyncHashMatches=getProjectionSyncHash(p)===projectionSnapshotHash(p)}
 catch{/* Invalid or missing sync evidence stays false. */}
 try{sourceRevisionMatches=getProjectionSourceFingerprint(p)===prepared.sourceFingerprint}
 catch{/* Invalid or missing revision evidence stays false. */}
 try{
  assertProjectionManagedAndUnchanged(p,d.identityTags,{requireSourceFingerprint:true});
  managedState=sourceRevisionMatches?'MANAGED_EXACT':'LEGACY_MANAGED_STALE_SOURCE';
 }catch{/* Keep mismatch classification, never output raw error or metadata. */}
 const publicationInstantMatches=validDate(cover.publicPublishedAt)&&Date.parse(cover.publicPublishedAt)===Date.parse(actual.publishedAt);
 const exact=Object.values(fieldEquality).every(Boolean)&&storedSyncHashMatches&&sourceRevisionMatches&&publicationInstantMatches&&managedState==='MANAGED_EXACT';
 // Do not retain/serialize actual public post IDs, raw Lexical, private tags,
 // metadata values or API errors. Only equality and domain-scoped ID digest
 // are returned for reconciliation correlation.
 const metadataReconciliation=planMetadataReconciliation({prepared,post:p,fieldEquality,publicationInstantMatches,storedSyncHashMatches,sourceRevisionMatches,exact});
 return {locale,status:exact?'MATCH':'DRIFT_DETECTED',identityDigest:digest('ox0-prior-inspection-v1\0'+actual.id),
  publicationInstantMatches,fieldEquality,managedState,storedSyncHashMatches,sourceRevisionMatches,activationAuthorized:false,...(metadataReconciliation?{metadataReconciliation}:{})};
}

const MAX_PRIOR_BYTES=8*1024*1024;
function safeSourcePath(ref){
 const parts=ref.split('/');
 return ['posts','assets'].includes(parts[0])&&parts.length>=2
  &&parts.every(part=>part&&part!=='.'&&part!=='..'&&!part.includes('\\'));
}
function priorAssetDigest(root,ref){
 assert(ref.startsWith('assets/')&&safeSourcePath(ref));
 return 'sha256:'+digest(git(root,['show',PRIOR+':'+ref]));
}
function approvedSourcePaths(root,evidence){
 const refs=new Set(ARTICLES.map(a=>'posts/'+a));
 for(const articleId of ARTICLES){
  const manifest=JSON.parse(git(root,['show',PRIOR+':posts/'+articleId+'/article.json']).toString('utf8'));
  assert.equal(manifest.articleId,articleId);assert.equal(manifest.variants.length,2);
  for(const variant of manifest.variants){
   const target=targetBySlug.get(variant.slug);
   assert(target&&projectionLookupTag(projectionIdentityTags({articleId,variantId:variant.variantId,locale:variant.locale}))===target.source);
   const cover=evidence.covers.find(c=>c.slug===variant.slug&&c.locale===variant.locale);
   const ref=variant.publication?.featureImage;
   assert(cover&&typeof ref==='string'&&priorAssetDigest(root,ref)===cover.sourceDigest);
   refs.add(ref);
  }
 }
 for(const asset of evidence.bodyAssets)refs.add(asset.ref);
 return [...refs].map(ref=>':(literal)'+ref);
}

// Recreate only immutable, regular content blobs as data. Compilation never
// loads historical executable code and is independent of unrelated current
// source changes, including the metadata of managed-link targets.
async function materializePriorSource(root,destination){
 const listing=new TextDecoder('utf-8',{fatal:true}).decode(git(root,['ls-tree','-r','-l','-z',PRIOR,'--','posts','assets']));
 assert(listing.endsWith('\0'));
 let total=0;
 for(const line of listing.slice(0,-1).split('\0')){
  const match=/^100644 blob ([a-f0-9]{40}) +(\d+)\t([\s\S]+)$/.exec(line);
  assert(match&&safeSourcePath(match[3]));
  const [,blob,sizeText,ref]=match,size=Number(sizeText);
  assert(Number.isSafeInteger(size)&&size>=0&&size<=MAX_PRIOR_BYTES-total);
  total+=size;
  const target=path.resolve(destination,...ref.split('/'));
  assert.equal(path.relative(destination,target),ref.split('/').join(path.sep));
  const bytes=git(root,['cat-file','blob',blob]);assert.equal(bytes.length,size);
  await mkdir(path.dirname(target),{recursive:true});
  await writeFile(target,bytes,{flag:'wx'});
 }
}

export async function validateApprovedPriorSource({repoRoot,sourceSha}){
 assert(SHA.test(sourceSha));assert.equal(gitText(repoRoot,['rev-parse','HEAD']),sourceSha);
 assert.equal(gitText(repoRoot,['rev-parse',PRIOR+'^{tree}']),TREE);
 git(repoRoot,['merge-base','--is-ancestor',PRIOR,sourceSha]);
 const bytes=await readFile(path.join(repoRoot,'scripts/approved-prior-inspection-evidence.json'));
 assert.equal(digest(bytes),EVIDENCE_SHA);const evidence=JSON.parse(bytes);
 assert.equal(evidence.priorMain,PRIOR);assert.equal(evidence.tree,TREE);assert.equal(evidence.covers.length,12);assert.equal(evidence.bodyAssets.length,15);
 const assets=new Map(evidence.bodyAssets.map(a=>[a.ref,a]));assert.equal(assets.size,15);
 for(const a of assets.values()){
  assert(SHA.test(a.pin)&&a.ref.startsWith('assets/')&&safeSourcePath(a.ref));
  assert.equal(a.url,'https://raw.githubusercontent.com/luceat-lux-vestra/ox0-blog/'+a.pin+'/'+a.ref);
  git(repoRoot,['merge-base','--is-ancestor',a.pin,PRIOR]);
  assert.equal('sha256:'+digest(git(repoRoot,['show',a.pin+':'+a.ref])),a.sourceDigest);
  assert.equal(priorAssetDigest(repoRoot,a.ref),a.sourceDigest);
 }
 const refs=approvedSourcePaths(repoRoot,evidence);
 // Current selected Article inputs must still equal prior; unrelated paths
 // cannot change the historical compilation because it uses reconstructed blobs.
 git(repoRoot,['diff','--quiet',PRIOR,'--',...refs]);
 assert.equal(gitText(repoRoot,['status','--porcelain','--untracked-files=all','--',...refs]),'');
 return evidence;
}

export async function inspectApprovedPrior({repoRoot,sourceSha,client:raw}){
 const evidence=await validateApprovedPriorSource({repoRoot,sourceSha});
 const priorRoot=await mkdtemp(path.join(tmpdir(),'ox0-prior-data-'));
 try{
  await materializePriorSource(repoRoot,priorRoot);
  return await inspectPriorProjections({repoRoot:priorRoot,sourceSha,client:raw,evidence});
 }finally{await rm(priorRoot,{recursive:true,force:true})}
}

// The real entrypoint always verifies immutable source first.
async function inspectPriorProjections({repoRoot,sourceSha,client:raw,evidence}){
 const assets=new Map(evidence.bodyAssets.map(a=>[a.ref,a]));
 const client=reader(raw);assert.equal(new URL(await client.getPublicationSiteOrigin()).origin,SITE);
 const inventory=[];
 for(const articleId of ARTICLES){
  const source=await prepareArticlePublicationSource({repoRoot,manifestPath:path.join(repoRoot,'posts',articleId,'article.json'),action:'draft',client,
   assetPublisher:{async planAsset(a){const p=assets.get(a.ref);assert(p&&p.sourceDigest===a.fingerprint);return {action:'reuse',ref:a.ref,fingerprint:a.fingerprint,url:p.url}}}});
  assert.equal(source.context.loaded.bundle.article.articleId,articleId);assert.equal(source.prepared.length,2);
  const variants=[];
  for(const p of source.prepared){
   const target=targetBySlug.get(p.projection.slug);
   assert(target&&projectionLookupTag(p.projection.identityTags)===target.source
    &&JSON.stringify(p.projection.identityTags)===JSON.stringify(target.identityTags));
   const cover=evidence.covers.find(c=>c.slug===p.projection.slug&&c.locale===p.variant.locale);
   assert(cover&&cover.sourceDigest===p.projection.featureImageFingerprint&&cover.canonical===SITE+'/'+p.projection.slug+'/');
   variants.push(await inspectPreparedPrior({prepared:p,cover,client}));
  }
  inventory.push({articleId,variants});
 }
 const all=inventory.flatMap(x=>x.variants);assert.equal(all.length,12);
 return {prior:PRIOR,source:sourceSha,counts:{articles:6,variants:12,match:all.filter(x=>x.status==='MATCH').length,drift:all.filter(x=>x.status==='DRIFT_DETECTED').length,blocked:all.filter(x=>!['MATCH','DRIFT_DETECTED'].includes(x.status)).length},inventory,activationAuthorized:false};
}
