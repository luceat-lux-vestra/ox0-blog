import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {GhostAdminClient} from './ghost-client.mjs';
import {parseStrictJson} from './strict-json.mjs';
import {runPublishedWorkflow,validatePublicBindings} from './published-workflow.mjs';
import {editorialKickerContract,qualifyEditorialKicker,sameKicker,assertAttachedEditorialKicker} from './editorial-kicker.mjs';
import {assertMutationApplied} from './publish-guards.mjs';
import {assertProjectionManagedAndUnchanged,getProjectionSourceFingerprint,getProjectionSyncHash,projectionSnapshotHash,replaceProjectionPublisherTags} from './projection-managed-state.mjs';
import {planSeoPreservation,verifyAdminSeoSnapshot,deriveEffectiveSeo} from './editorial-seo-plan.mjs';
import {editorialSeoScope,editorialSeoManagedTargetsDigest,editorialSeoApprovalDigest,editorialAdminReceiptDigest,editorialTagRelations} from './editorial-seo-guard.mjs';
import {readEditorialPublic,editorialPublicProjectionHash} from './editorial-public-reader.mjs';
import {requireEditorialReleaseSource} from './editorial-release-scope.mjs';

const SITE='https://blog.ox0.uk',REPO='luceat-lux-vestra/ox0-blog',PRIOR='e3932e2b5e3068c772fe80b994117280dc1dcf2a';
const GUIDE='local-llm-coding-agent-basic-operation';
const SEO=['meta_title','meta_description','og_title','og_description','og_image','twitter_title','twitter_description','twitter_image','canonical_url'];
const ID=/^[a-f0-9]{24}$/,SHA=/^[a-f0-9]{40}$/;
const KNOWN_CONTENT_FIELDS=['id','slug','url','status','visibility','published_at','updated_at','title','lexical','custom_excerpt','feature_image','feature_image_alt','featured',...SEO].join(',');
const fail=()=>{throw Error('EDITORIAL_RELEASE_NOT_VERIFIED');},need=v=>{if(!v)fail();};
const hash=v=>createHash('sha256').update(v).digest('hex');
const idDigest=id=>hash('ox0-prior-inspection-v1\0'+id);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function sameKeySet(a,b){return a.length===b.length&&new Set(a).size===a.length&&new Set(b).size===b.length&&a.every(k=>b.includes(k));}
function sameFields(a,b){return a&&b&&sameKeySet(Object.keys(a),Object.keys(b))&&Object.keys(a).every(k=>a[k]===b[k]);}
const exactTime=(a,b)=>typeof a==='string'&&typeof b==='string'&&Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(b);
const tagNames=p=>editorialTagRelations(p.tags).map(t=>t.name);
const specOf=k=>({name:k.name,slug:k.slug,description:k.description,visibility:k.visibility});
function exactKeys(o,keys){need(o&&typeof o==='object'&&!Array.isArray(o)&&sameKeySet(Object.keys(o),keys));}
function one(payload,key){need(Array.isArray(payload?.[key])&&payload[key].length===1);return payload[key][0];}
function typed404(data){exactKeys(data,['errors']);const error=one(data,'errors');need(typeof error?.message==='string'&&error.message.trim());const fields=['type','errorType'].filter(k=>Object.hasOwn(error,k));need(fields.length>0&&fields.every(k=>error[k]==='NotFoundError'));}
function validateAdminEnvelope(data,resource,method,url){
 if(resource==='site/'){exactKeys(data,['site']);need(data.site&&typeof data.site==='object');return;}
 const collection=resource.split('/')[0],browse=method==='GET'&&['posts/','tags/'].includes(resource);
 if(resource==='images/upload/'){exactKeys(data,['images']);one(data,'images');return;}
 if(browse){
  exactKeys(data,[collection,'meta']);one(data,collection);exactKeys(data.meta,['pagination']);const p=data.meta.pagination;
  exactKeys(p,['page','limit','pages','total','next','prev']);need(url.searchParams.get('limit')==='2'&&p.page===1&&p.limit===2&&p.pages===1&&p.total===1&&p.next===null&&p.prev===null);
 }else{exactKeys(data,[collection]);one(data,collection);}
}
// Exact, site-bound JSON response boundary, including typed absence. It is
// local to the approved batch; ordinary publisher behavior stays unchanged.
export async function exactEditorialAdminResponse(raw,opts,delegate){
 const url=new URL(raw);need(url.origin===SITE&&!url.username&&!url.password&&!url.hash&&url.pathname.startsWith('/ghost/api/admin/'));
 const resource=url.pathname.slice('/ghost/api/admin/'.length),method=opts.method;
 const response=await delegate(raw,{...opts,redirect:'error'});
 const size=response.headers.get('content-length'),absence=method==='GET'&&/^(?:posts|pages|tags)\/slug\//.test(resource);
 const ok=response.status===200||(method==='POST'&&response.status===201)||(absence&&response.status===404);
 if(!ok||response.url!==url.href||response.redirected||response.headers.has('content-range')||response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()!=='application/json'||(size!==null&&(!/^\d+$/.test(size)||Number(size)>4*1024*1024))||!response.body){
  try{await response.body?.cancel();}catch{/* no result */}fail();
 }
 const reader=response.body.getReader(),parts=[];let length=0;
 try{for(;;){const r=await reader.read();if(r.done)break;length+=r.value.byteLength;need(length<=4*1024*1024);parts.push(r.value);}
  const bytes=Buffer.concat(parts,length),data=parseStrictJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  if(response.status===404)typed404(data);else validateAdminEnvelope(data,resource,method,url);
  const validated=new Response(bytes,{status:response.status,headers:response.headers});Object.defineProperty(validated,'url',{value:url.href});return validated;
 }finally{try{await reader.cancel();}catch{/* invalid response stays invalid */}reader.releaseLock();}
}
function rawManaged(post){
 need(post&&ID.test(post.id??'')&&typeof post.updated_at==='string'&&Number.isFinite(Date.parse(post.updated_at))&&
  typeof post.title==='string'&&typeof post.lexical==='string'&&typeof post.featured==='boolean');
 for(const k of ['custom_excerpt','feature_image','feature_image_alt',...SEO])need(Object.hasOwn(post,k)&&(post[k]===null||typeof post[k]==='string'));
 return {id:post.id,slug:post.slug,url:post.url,published_at:post.published_at,updated_at:post.updated_at,status:post.status,visibility:post.visibility,title:post.title,lexical:post.lexical,custom_excerpt:post.custom_excerpt,feature_image:post.feature_image,feature_image_alt:post.feature_image_alt,featured:post.featured,tags:editorialTagRelations(post.tags),seo:Object.fromEntries(SEO.map(k=>[k,post[k]]))};
}
function requireBoundPost(p,b,e){
 need(p?.id===b.ghostPostId&&idDigest(p.id)===e.identityDigest&&p.slug===e.slug&&p.url===e.publicUrl&&p.status==='published'&&p.visibility==='public'&&exactTime(p.published_at,b.publishedAt)&&exactTime(p.published_at,e.publishedAt)&&Number.isFinite(Date.parse(p.updated_at))&&Date.parse(p.updated_at)>=Date.parse(p.published_at));
}
function knownPublicQuery(id){
 need(ID.test(id));
 return {filter:"id:'"+id+"'+status:published+visibility:public",limit:2,fields:KNOWN_CONTENT_FIELDS,formats:'lexical',include:'tags'};
}
function exactKnownPublicQuery(url,id){
 const expected=knownPublicQuery(id),entries=[...url.searchParams];
 return entries.length===Object.keys(expected).length&&Object.entries(expected).every(([k,v])=>url.searchParams.getAll(k).length===1&&url.searchParams.get(k)===String(v));
}
// A detail read could disclose draft/private Lexical after a concurrent
// visibility change. The selection must include both public predicates at
// the provider, before it materializes content, and return exactly one bound
// identity. Zero results are a stop, never a fallback to unfiltered detail.
export async function readKnownEditorialPublicPost(client,binding,entry){
 const p=one(await client.request('posts/',{query:knownPublicQuery(binding.ghostPostId)}),'posts');
 requireBoundPost(p,binding,entry);rawManaged(p);return p;
}
async function readBound(client,b,e){
 const fields='id,slug,url,status,visibility,published_at,updated_at';
 const first=one(await client.request('posts/slug/'+e.slug+'/',{query:{fields,include:'tags'}}),'posts');
 requireBoundPost(first,b,e);need(await client.getPageBySlug(e.slug)===null);
 const p=await client.getPostById(b.ghostPostId);requireBoundPost(p,b,e);
 need(fields.split(',').every(k=>first[k]===p[k])&&same(editorialTagRelations(first.tags),editorialTagRelations(p.tags)));
 rawManaged(p);return p;
}
function checkRawSeoBefore(p){need(SEO.every(k=>Object.hasOwn(p,k)&&p[k]===null));}
function checkSource(before,desired,e){
 need(before.slug===desired.slug&&before.slug===e.slug&&before.title===e.oldTitle&&before.custom_excerpt===e.oldDeck&&desired.title===e.desiredTitle&&desired.custom_excerpt===e.desiredDeck);
}
function beforeSchema(r){return {canonical:r.canonical,ogUrl:r.ogUrl,twitterUrl:r.twitterUrl,ogImage:r.ogImage,twitterImage:r.twitterImage,publicTags:r.publicTags,publishedAt:r.publishedAt,modifiedAt:r.modifiedAt,headline:r.schemaHeadline,description:r.schemaDescription};}
function checkPinnedPublic(r,e){
 need(sameFields(r.effective,e.oldEffective));
 const observed=beforeSchema(r),expected=e.oldSchema;
 need(['canonical','ogUrl','twitterUrl','ogImage','twitterImage','headline','description'].every(k=>observed[k]===expected[k])&&same(observed.publicTags,expected.publicTags)&&exactTime(observed.publishedAt,expected.publishedAt)&&Date.parse(observed.modifiedAt)>=Date.parse(expected.modifiedAt));
 return observed;
}
async function inspectKicker(client,spec){
 const resource='tags/slug/'+spec.slug+'/';
 try{return qualifyEditorialKicker(spec,one(await client.request(resource),'tags'));}
 catch(error){if(error?.status===404)return null;throw error;}
}
function checkExactScope(scope){
 need(scope?.version===1&&scope.operation==='approved-editorial-release'&&scope.priorSource===PRIOR&&scope.activationAuthorized===false&&scope.entries?.length===16&&scope.kickers?.length===9&&scope.manifestRefs?.length===9&&scope.conditionalPinCount===27&&scope.guideManifest==='posts/'+GUIDE+'/article.json');
 need(new Set(scope.entries.map(e=>e.variantId)).size===16&&new Set(scope.manifestRefs).size===9&&new Set(scope.kickers.map(k=>k.slug)).size===9&&scope.entries.filter(e=>e.legacy).length===4&&scope.entries.reduce((n,e)=>n+Object.keys(e.expectedPins).length,0)===27);
}
function legacyPayload(prior,old,p,e,diagnostic){
 const row=diagnostic.rows.find(x=>x.variantId===e.variantId&&x.extraBinding===true);
 need(row&&row.identityDigest===e.identityDigest&&row.expectedOld.sourceFingerprint===old.sourceFingerprint&&row.expectedOld.lexicalSha256===hash(prior.lexical));
 assertProjectionManagedAndUnchanged(p,row.identityTags,{requireSourceFingerprint:true});
 need(getProjectionSourceFingerprint(p)===row.expectedOld.sourceFingerprint&&getProjectionSyncHash(p)===projectionSnapshotHash(p));
 const publicTags=prior.tags.filter(t=>!t.startsWith('#'));
 need(same(publicTags,row.expectedOld.tags));
 const tags=replaceProjectionPublisherTags(publicTags,row.identityTags,projectionSnapshotHash({...p,tags:publicTags}),{sourceFingerprint:row.expectedOld.sourceFingerprint});
 need(same(tags,tagNames(p)));return {...prior,tags};
}
// The batch caller only supplies a checked-in fixed scope and the protected
// current-main authority callback. It does not accept arbitrary target refs,
// raw IDs, SEO values or write instructions from workflow input.
// Reuse the actual accepted per-Article body/cover delivery validators after
// every sibling Article completes. No extra upload or mutation may be exposed
// by these callbacks. A late earlier-Article drift blocks aggregate success.
export async function verifyEditorialAggregateAssets(variantIds,verifiers){
 need(new Set(variantIds).size===variantIds.length&&verifiers.size===variantIds.length);
 for(const variantId of variantIds){
  const verify=verifiers.get(variantId);need(typeof verify==='function');
  await verify();
 }
}
async function verifyEditorialAggregatePosts({liveTargets,entries,restricted,newPosts,finalSnapshots,assertFreshAuthority,fetchImpl}){
  for(const [variantId,t] of liveTargets){
   await assertFreshAuthority();
   const e=entries.get(variantId),desired=t.finalDesired??t.desired;
   const guideMeta=e?null:await restricted.getPostBySlug(desired.slug);
   if(!e)need(guideMeta&&newPosts.get(guideMeta.id)===desired.slug);
   const post=e?await readBound(restricted,t.binding,e):await restricted.getPostById(guideMeta.id);
   need(post&&ID.test(post.id??'')&&post.status==='published'&&post.visibility==='public'&&post.url===SITE+'/'+desired.slug+'/');
   assertMutationApplied(post,desired);assertAttachedEditorialKicker(post,desired,t.kicker);need(same(rawManaged(post),finalSnapshots.get(variantId)));
   const tag=await inspectKicker(restricted,t.kicker);need(sameKicker(t.kicker,tag));
   if(e){
    verifyAdminSeoSnapshot(post,t.plan,'after');
    const pub=await readEditorialPublic({url:e.publicUrl,variantId,phase:'after',payload:desired,kicker:t.kicker,binding:t.binding,fetchImpl});
    need(sameFields(pub.effective,e.oldEffective)&&same(pub.publicTags,e.oldSchema.publicTags)&&pub.ogImage===e.oldSchema.ogImage&&pub.twitterImage===e.oldSchema.twitterImage&&pub.schemaHeadline===e.oldSchema.headline&&pub.schemaDescription===desired.custom_excerpt&&Date.parse(pub.modifiedAt)>=Date.parse(t.beforeSchema.modifiedAt));
   }else{
    const stable=await restricted.getPostById(post.id);need(newPosts.get(post.id)===desired.slug&&same(rawManaged(post),rawManaged(stable))&&await restricted.getPageBySlug(desired.slug)===null);
    checkRawSeoBefore(post);
    const pub=await readEditorialPublic({url:post.url,variantId,phase:'after',payload:desired,kicker:t.kicker,binding:{publicUrl:post.url,publishedAt:post.published_at},requireLocalePair:false,fetchImpl});
    need(sameFields(pub.effective,deriveEffectiveSeo(post)));
   }
  }
}
async function provisionEditorialKickers({allSpecs,specs,restricted,assertFreshAuthority}){
  for(const [name,old] of allSpecs){
   const spec=specs.get(name);const current=await inspectKicker(restricted,spec);
   if(old){need(current&&sameKicker(old,current));continue;}
   need(current===null);await assertFreshAuthority();
   const tag={name:spec.name,slug:spec.slug,description:spec.description};
   const ack=qualifyEditorialKicker(spec,one(await restricted.request('tags/',{method:'POST',body:{tags:[tag]}}),'tags'));
   const checked=await inspectKicker(restricted,spec);need(sameKicker(ack,checked));allSpecs.set(name,checked);
  }
}
function recordGuideCoverReceipts(variants,liveTargets,receipts){
 need(variants.length===2&&receipts.size===0);
 for(const r of variants){
  const t=[...liveTargets.values()].find(t=>t.articleId===GUIDE&&t.locale===r.locale);
  need(t&&r.state==='PUBLISHED_FIRST'&&!receipts.has(r.locale));
  // The lifecycle validates the private original plan/receipt association.
  // Recompilation gives the live target a distinct but equivalent plan, so
  // match the actual verified callback receipt instead of that new object.
  const receipt=r.featureImage;need(t.firstCover&&receipt&&receipt===t.verifiedFirstCoverReceipt&&t.finalDesired?.feature_image===receipt.publicUrl);
  receipts.set(r.locale,receipt);
 }
}
function completeEditorialResults(results,receipts){
 need(receipts.size===2);
 return results.map(r=>r.articleId===GUIDE?{...r,featureImage:receipts.get(r.locale)}:r);
}
export async function runEditorialReleaseOperation({repoRoot,sourceSha,repository,client,hostRuntime,operation,assertFreshAuthority:assertGithubFresh,fetchImpl=globalThis.fetch,scope}){
 checkExactScope(scope);need(repository===REPO&&SHA.test(sourceSha)&&['plan-publish','publish'].includes(operation)&&client instanceof GhostAdminClient&&client.adminUrl===SITE&&typeof assertGithubFresh==='function');
 need(same(scope,await requireEditorialReleaseSource(repoRoot,sourceSha)));
 const assertFreshAuthority=async()=>{
  await requireEditorialReleaseSource(repoRoot,sourceSha);
  await assertGithubFresh();
  await requireEditorialReleaseSource(repoRoot,sourceSha);
 };
 const bindings=validatePublicBindings(parseStrictJson(await readFile(path.join(repoRoot,'published-bindings.json'),'utf8')));
 need(bindings.size===16&&scope.entries.every(e=>{const b=bindings.get(e.variantId);return b?.articleId===e.articleId&&b.locale===e.locale&&idDigest(b.ghostPostId)===e.identityDigest&&b.publicUrl===e.publicUrl&&exactTime(b.publishedAt,e.publishedAt);}));
 const diagnosticBytes=await readFile(path.join(repoRoot,'scripts/approved-post-diagnostic-evidence.json'));
 need(hash(diagnosticBytes)==='3f492f8f6aff5ca4ccdb30eaf7af853885f910a4ab6afb09b13377c85b18e17c');
 const diagnostic=parseStrictJson(diagnosticBytes.toString('utf8'));
 const entries=new Map(scope.entries.map(e=>[e.variantId,e])),specs=new Map(scope.kickers.map(k=>[k.name,k]));
 const known=new Map(scope.entries.map(e=>[bindings.get(e.variantId).ghostPostId,e]));
 const allowedSlugs=new Set([...scope.entries.map(e=>e.slug),GUIDE,GUIDE+'-en']);
 const allowedKickerSlugs=new Set(scope.kickers.map(k=>k.slug));
 const allSpecs=new Map(),plans=new Map(),rawNow=new Map(),liveTargets=new Map(),newPosts=new Map(),sentTagNames=new Set(),sentKnown=new Set(),createdSlugs=new Set(),promotedIds=new Set(),attempted=[];
 let mode='preflight',activeArticle=null;
 function allowMutation(resource,opts){
  const body=opts.body instanceof FormData?null:parseStrictJson(opts.body);
  if(resource==='tags/'&&opts.method==='POST'){
   need(mode==='provision');exactKeys(body,['tags']);const tag=one(body,'tags'),spec=specs.get(tag.name);
   need(spec&&sameFields(tag,{name:spec.name,slug:spec.slug,description:spec.description})&&!sentTagNames.has(tag.name)&&allSpecs.get(tag.name)===null);sentTagNames.add(tag.name);return {tag};
  }
  need(mode==='publish');
  if(resource==='images/upload/'){need(activeArticle===GUIDE&&opts.method==='POST'&&opts.body instanceof FormData);return {};}
  exactKeys(body,['posts']);const payload=one(body,'posts');
  if(resource==='posts/'&&opts.method==='POST'){
   need(activeArticle===GUIDE&&[GUIDE,GUIDE+'-en'].includes(payload.slug)&&payload.status==='draft'&&!createdSlugs.has(payload.slug));createdSlugs.add(payload.slug);return {newSlug:payload.slug};
  }
  const id=/^posts\/([a-f0-9]{24})\/$/.exec(resource)?.[1];need(opts.method==='PUT'&&id);
  if(known.has(id)){
   const e=known.get(id),target=liveTargets.get(e.variantId);need(target&&activeArticle===e.articleId&&!sentKnown.has(id));
   exactKeys(payload,['title','lexical','custom_excerpt','tags','updated_at',...e.expectedPinFields]);
   need(payload.title===target.desired.title&&payload.lexical===target.desired.lexical&&payload.custom_excerpt===target.desired.custom_excerpt&&payload.updated_at===plans.get(e.variantId).raw.updated_at);
   need(same(payload.tags,target.desired.tags.map(t=>t===target.kicker.name?{id:target.kicker.id}:t))&&e.expectedPinFields.every(k=>payload[k]===e.expectedPins[k]));
   sentKnown.add(id);return {};
  }
  need(activeArticle===GUIDE&&newPosts.has(id)&&!promotedIds.has(id));exactKeys(payload,['status','updated_at']);need(payload.status==='published'&&typeof payload.updated_at==='string');promotedIds.add(id);return {};
 }
 const restricted=new GhostAdminClient({url:SITE,key:client.key,timeoutMs:client.timeoutMs,fetchImpl:async(raw,opts)=>{
  const url=new URL(raw),resource=url.pathname.slice('/ghost/api/admin/'.length),method=opts.method;
  need(/^(?:site\/|tags\/|tags\/slug\/[a-z0-9-]+\/|posts\/|posts\/(?:[a-f0-9]{24}|slug\/[a-z0-9-]+)\/|pages\/slug\/[a-z0-9-]+\/|images\/upload\/)$/.test(resource));
  let write;
  if(method==='GET'){
   const slug=/^(?:posts|pages)\/slug\/([a-z0-9-]+)\/$/.exec(resource)?.[1];
   const id=/^posts\/([a-f0-9]{24})\/$/.exec(resource)?.[1];
   const tagSlug=/^tags\/slug\/([a-z0-9-]+)\/$/.exec(resource)?.[1];
   const filteredId=resource==='posts/'?/^id:'([a-f0-9]{24})'\+status:published\+visibility:public$/.exec(url.searchParams.get('filter')??'')?.[1]:null;
   // Known content is never authorized through an unfiltered ID detail.
   need(resource==='site/'||(slug&&allowedSlugs.has(slug))||(id&&newPosts.has(id))||
    (tagSlug&&allowedKickerSlugs.has(tagSlug))||(filteredId&&known.has(filteredId)&&exactKnownPublicQuery(url,filteredId)));
   if(slug){
    const fields=url.searchParams.get('fields')?.split(',')??[];
    need(fields.length>0&&fields.every(k=>['id','slug','status','visibility','url','published_at','updated_at'].includes(k))&&!url.searchParams.has('formats'));
   }
  }
  if(method!=='GET'){need(['POST','PUT'].includes(method));write=allowMutation(resource,opts);attempted.push({articleId:activeArticle,kind:resource==='tags/'?'KICKER':resource==='images/upload/'?'GUIDE_COVER':'POST'});}
  const response=await exactEditorialAdminResponse(raw,opts,client.fetchImpl);
  if(write?.newSlug){const data=parseStrictJson(await response.clone().text()),p=one(data,'posts');need(ID.test(p.id??'')&&p.slug===write.newSlug&&p.status==='draft'&&!known.has(p.id)&&!newPosts.has(p.id));newPosts.set(p.id,p.slug);}
  return response;
 }});
 // Slug-collision lookups reveal identity metadata only, never content from
 // an unbound Post or Page. Actual content is read only by approved ID.
 const readSlugIdentity=async(kind,slug)=>{
  try{return one(await restricted.request(kind+'/slug/'+slug+'/',{query:{fields:'id,slug,status,visibility,url,published_at,updated_at'}}),kind);}
  catch(error){if(error?.status===404)return null;throw error;}
 };
 restricted.getPostBySlug=slug=>readSlugIdentity('posts',slug);
 restricted.getPageBySlug=slug=>readSlugIdentity('pages',slug);
 const readCreatedGuideDetail=restricted.getPostById.bind(restricted);
 restricted.getPostById=id=>{
  const e=known.get(id);
  return e?readKnownEditorialPublicPost(restricted,bindings.get(e.variantId),e):readCreatedGuideDetail(id);
 };
 const tracker={preflightOnly:true};
 tracker.preflightKickers=async(prepared,priorByVariant)=>{
  const result=new Map();
  for(const v of prepared){
   const spec=editorialKickerContract(v),p=priorByVariant.get(v.variant.variantId);
   need(spec&&specs.has(spec.name)&&sameFields(specOf(spec),specOf(specs.get(spec.name)))&&(!p||editorialKickerContract(p)===null));
   if(!allSpecs.has(spec.name))allSpecs.set(spec.name,await inspectKicker(restricted,spec));
   // Placeholder is source-only and cannot enter actual publication; the
   // read-only preflight returns before the normal lifecycle mutation path.
   const kicker=allSpecs.get(spec.name)??qualifyEditorialKicker(spec,{...specOf(spec),id:'f'.repeat(24)});
   result.set(v.variant.variantId,{kicker,priorKicker:null});
  }
  return result;
 };
 tracker.priorPayload=async({variantId,binding,old,prior,desired})=>{
  const e=entries.get(variantId);need(e&&binding);checkSource(prior,desired,e);
  const raw=await readBound(restricted,binding,e);checkRawSeoBefore(raw);
  rawNow.set(variantId,raw);
  const actual=e.legacy?legacyPayload(prior,old,raw,e,diagnostic):prior;
  assertMutationApplied(raw,actual);
  if(!tracker.preflightOnly)need(same(rawManaged(raw),plans.get(variantId)?.raw));
  return actual;
 };
 tracker.qualifyLocale=async(target)=>{
  const {articleId,variantId,binding,prior,desired,kicker,priorKicker,authorizedFirst,firstCover}=target;
  if(!tracker.preflightOnly)need(kicker&&sameKicker(kicker,allSpecs.get(kicker.name)));
  if(!binding){
   need(articleId===GUIDE&&authorizedFirst&&firstCover&&!prior&&!priorKicker&&[GUIDE,GUIDE+'-en'].includes(desired.slug));
   need(await restricted.getPostBySlug(desired.slug)===null&&await restricted.getPageBySlug(desired.slug)===null);
   if(tracker.preflightOnly){need(!plans.has(variantId));plans.set(variantId,{target});}
   else{need(plans.has(variantId));liveTargets.set(variantId,target);}
   return null;
  }
  const e=entries.get(variantId),raw=rawNow.get(variantId);need(e&&raw&&priorKicker===null&&kicker);
  const scoped=editorialSeoScope({...target,binding,slug:desired.slug});
  const plan=planSeoPreservation({scope:scoped,raw,sourceOld:{title:e.oldTitle,deck:e.oldDeck},desired:{title:e.desiredTitle,deck:e.desiredDeck},beforePublic:e.oldEffective});
  need(sameFields(plan.patch,e.expectedPins)&&sameKeySet(Object.keys(plan.patch),e.expectedPinFields));
  const pub=await readEditorialPublic({url:e.publicUrl,variantId,phase:'before',payload:prior,kicker:null,binding,fetchImpl});
  const schema=checkPinnedPublic(pub,e);
  if(tracker.preflightOnly){need(!plans.has(variantId));plans.set(variantId,{target,raw:rawManaged(raw),plan,beforeSchema:schema});return null;}
  const baseline=plans.get(variantId);need(baseline?.plan.planSHA256===plan.planSHA256&&same(schema,baseline.beforeSchema)&&same(rawManaged(raw),baseline.raw));
  const adminRelationsProof={version:raw.updated_at,relations:editorialTagRelations(raw.tags)};
  const adminReceiptSHA256=editorialAdminReceiptDigest({scope:scoped,plan,version:adminRelationsProof.version,relations:adminRelationsProof.relations});
  const managedTargetsSHA256=editorialSeoManagedTargetsDigest(target);
  const entry={plan,beforeSchema:schema,adminReceiptKind:'EXACT_BOUND_ADMIN_CAS_READ',adminReceiptSHA256,adminRelationsProof,allowStructuredDescriptionChange:e.allowStructuredDescriptionChange,managedTargetsSHA256,approvedPlanSHA256:plan.planSHA256};
  entry.ownerApprovalSHA256=editorialSeoApprovalDigest(entry);
  liveTargets.set(variantId,{...target,plan,beforeSchema:schema,entry});
  return {kind:'verified-owner-editorial-seo-v1',entries:[entry],readPublic:async({scope:bound,phase,expected})=>{
   need(same(bound,scoped));const payload=phase==='before'?prior:desired,k=phase==='before'?null:kicker;
   need(expected.projectionSHA256===editorialPublicProjectionHash(payload));
   return readEditorialPublic({url:e.publicUrl,variantId,phase,payload,kicker:k,binding,fetchImpl});
  }};
 };
 const finalSnapshots=new Map(),finalAssetVerifiers=new Map();
 tracker.verifyLocale=async({variantId,observed,desired,kicker,firstCoverReceipt,phase,verifyFinalAssetDelivery})=>{
  const t=liveTargets.get(variantId);need(t&&observed&&desired);
  assertMutationApplied(observed,desired);assertAttachedEditorialKicker(observed,desired,kicker);
  if(firstCoverReceipt){
   need(!t.binding&&desired.feature_image===firstCoverReceipt.publicUrl);
   if(phase==='locale'){t.finalDesired=desired;t.verifiedFirstCoverReceipt=firstCoverReceipt;}
   else need(t.verifiedFirstCoverReceipt===firstCoverReceipt&&same(t.finalDesired,desired));
  }
  const snapshot=rawManaged(observed);
  if(phase==='locale'){need(typeof verifyFinalAssetDelivery==='function');finalSnapshots.set(variantId,snapshot);finalAssetVerifiers.set(variantId,verifyFinalAssetDelivery);}
  else need(same(finalSnapshots.get(variantId),snapshot));
  if(!t.binding){
   need(newPosts.get(observed.id)===desired.slug&&observed.url===SITE+'/'+desired.slug+'/');
   checkRawSeoBefore(observed);
   const pub=await readEditorialPublic({url:observed.url,variantId,phase:'after',payload:desired,kicker,binding:{publicUrl:observed.url,publishedAt:observed.published_at},requireLocalePair:false,fetchImpl});
   need(sameFields(pub.effective,deriveEffectiveSeo(observed)));
  }
 };
 const run=(manifestRef,planningOnly)=>runPublishedWorkflow({context:{manifestRef,sourceSha},repoRoot,priorSha:PRIOR,repository,client:restricted,hostRuntime,planningOnly,authorizedFirst:manifestRef===scope.guideManifest,assertFreshAuthority,fetchImpl,editorialRelease:tracker});
 const results=[],verifiedGuideCovers=new Map();let stage='ALL_PREFLIGHT';
 try{
  await assertFreshAuthority();
  // Source, Admin prior, public body, SEO, existing assets, both Guide slug
  // absences and nine tag lookups all succeed before any mutation.
  for(const ref of scope.manifestRefs){const r=await run(ref,true);need(r.status==='PLANNED');}
  need(plans.size===18&&allSpecs.size===9&&scope.entries.every(e=>plans.has(e.variantId)));
  if(operation==='plan-publish')return {status:'PLANNED',scope:scope.operation,existing:16,guide:2,conditionalPins:27,missingKickers:[...allSpecs.values()].filter(k=>k===null).length,activationAuthorized:false};
  stage='KICKERS';mode='provision';await assertFreshAuthority();
  await provisionEditorialKickers({allSpecs,specs,restricted,assertFreshAuthority});
  tracker.preflightOnly=false;mode='publish';stage='ARTICLE_RELEASE';
  for(const ref of [...scope.manifestRefs.filter(r=>r!==scope.guideManifest),scope.guideManifest]){
   activeArticle=ref.split('/')[1];await assertFreshAuthority();
   const result=await run(ref,false);
   for(const r of result.variants??[])results.push({articleId:activeArticle,locale:r.locale,state:r.state,...(r.reason?{reason:r.reason}:{})});
   if(result.status!=='VERIFIED')return {status:attempted.length?'RECONCILIATION_REQUIRED':'STOPPED',scope:scope.operation,stage,results,attempted:attempted.length,activationAuthorized:false};
   // Retain only receipts attached to the accepted first-cover plan. Never
   // include these in a stopped or reconciliation-required batch result.
   if(activeArticle===GUIDE)recordGuideCoverReceipts(result.variants,liveTargets,verifiedGuideCovers);
  }
  stage='FINAL_AGGREGATE_ASSETS';need(results.length===18&&liveTargets.size===18);await assertFreshAuthority();
  await verifyEditorialAggregateAssets([...liveTargets.keys()],finalAssetVerifiers);
  stage='FINAL_AGGREGATE';
  await verifyEditorialAggregatePosts({liveTargets,entries,restricted,newPosts,finalSnapshots,assertFreshAuthority,fetchImpl});
  await assertFreshAuthority();
  return {status:'PUBLICATION_VERIFIED_LOCALE_PAIR_REFRESH_PENDING',scope:scope.operation,results:completeEditorialResults(results,verifiedGuideCovers),existing:16,guide:2,conditionalPins:27,provisionedKickers:sentTagNames.size,localePairRefreshRequired:true,activationAuthorized:false};
 }catch{
  return {status:attempted.length?'RECONCILIATION_REQUIRED':'STOPPED',scope:scope.operation,stage,results,attempted:attempted.length,activationAuthorized:false};
 }
}
