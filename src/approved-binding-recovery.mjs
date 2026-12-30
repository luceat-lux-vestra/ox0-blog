import { createHash } from 'node:crypto';
import { GhostAdminClient } from './ghost-client.mjs';
import { ghostGetOnly, createApprovedInspectionReader, inspectPreparedPrior } from './approved-prior-inspection.mjs';
import { projectionLookupTag, normalizeProjectionIdentityTags, getProjectionSourceFingerprint, getProjectionSyncHash, REVISION_TAG_PREFIX, SYNC_TAG_PREFIX } from './projection-managed-state.mjs';
import { desiredPublishedPayload, validPublishedIdentity } from './published-lifecycle.mjs';
import { assertMutationApplied } from './publish-guards.mjs';
import { verifyUnchangedKnownCover } from './published-cover-provenance.mjs';
import { verifiedAssetDelivery } from './published-workflow.mjs';
import { planAssetDelivery } from './asset-publisher.mjs';
import { parseStrictJson } from './strict-json.mjs';
import { SITE, PRIOR, REPOSITORY, idDigest } from './approved-binding-migration-source.mjs';

const IDENTITY_FIELDS='id,slug,status,visibility,url,published_at,updated_at';
const SEO_OVERRIDE_FIELDS=Object.freeze(['meta_title','meta_description','og_title','og_description','og_image','twitter_title','twitter_description','twitter_image']);
const SEO_FIELDS=Object.freeze([...SEO_OVERRIDE_FIELDS,'canonical_url']);
const NULLABLE_MANAGED_FIELDS=Object.freeze(['custom_excerpt','feature_image','feature_image_alt','canonical_url']);
const CONTENT_FIELDS=IDENTITY_FIELDS+',title,lexical,custom_excerpt,feature_image,feature_image_alt,featured,'+SEO_FIELDS.join(',');
const MAX_RESPONSE_BYTES=4*1024*1024;
const HEX_ID=/^[a-f0-9]{24}$/;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const deny=()=>{throw Error('RECOVERY_OPERATION_NOT_APPROVED');};
const requireTruth=v=>{if(!v)deny();};
function tagRelations(p){
 requireTruth(Array.isArray(p?.tags));
 const list=p.tags.map(t=>{
  requireTruth(t&&typeof t==='object'&&!Array.isArray(t)&&['id','name','slug','visibility'].every(k=>Object.hasOwn(t,k)));
  const {id,name,slug,visibility}=t;
  requireTruth(typeof id==='string'&&HEX_ID.test(id)&&typeof name==='string'&&name.length&&name===name.trim()&&!/[\x00-\x1f\x7f]/.test(name)&&typeof slug==='string'&&/^[a-z0-9][a-z0-9-]*$/.test(slug));
  if(name.startsWith('#'))requireTruth(visibility==='internal'&&slug==='hash-'+name.slice(1).toLowerCase().replace(/:/g,'-'));
  else requireTruth(visibility==='public');
  return {id,name,slug,visibility};
 });
 for(const k of ['id','name','slug'])requireTruth(new Set(list.map(t=>t[k])).size===list.length);
 return list;
}
const names=p=>tagRelations(p).map(t=>t.name);
const dateValid=d=>validPublishedIdentity({publicUrl:SITE+'/fixture/',publishedAt:d});
function boundIdentity(p,t){
 const b=t.binding;requireTruth(p&&p.id===b.ghostPostId&&HEX_ID.test(p.id)&&p.slug===t.slug&&p.url===b.publicUrl&&p.status==='published'&&p.visibility==='public'&&dateValid(p.published_at)&&dateValid(p.updated_at)&&Date.parse(p.published_at)===Date.parse(b.publishedAt)&&Date.parse(p.updated_at)>=Date.parse(p.published_at));
 names(p);return p;
}
function metadata(p,t){boundIdentity(p,t);requireTruth(!['lexical','html','mobiledoc','plaintext'].some(k=>Object.hasOwn(p,k)));return p;}
function identity(p){return {id:p.id,url:p.url,slug:p.slug,status:p.status,visibility:p.visibility,publishedAt:p.published_at,version:p.updated_at,tags:tagRelations(p)};}
function consistentIdentities(first,...rest){
 const expected=identity(first);
 requireTruth(rest.every(p=>same(identity(p),expected)));
}
function rawNullable(p,fields){
 requireTruth(fields.every(k=>Object.hasOwn(p,k)&&(p[k]===null||typeof p[k]==='string')));
 return Object.fromEntries(fields.map(k=>[k,p[k]]));
}
function baseSnapshot(p){
 // Missing raw optional fields must never be interpreted as a proven null.
 requireTruth(['title','lexical','featured'].every(k=>Object.hasOwn(p,k))&&typeof p.title==='string'&&typeof p.lexical==='string'&&typeof p.featured==='boolean');
 return {...identity(p),title:p.title,lexical:p.lexical,featured:p.featured,...rawNullable(p,NULLABLE_MANAGED_FIELDS)};
}
function seoSnapshot(p){return rawNullable(p,SEO_FIELDS);}
function snapshot(p){return {...baseSnapshot(p),seo:seoSnapshot(p)};}
const hash=b=>createHash('sha256').update(b).digest('hex');
export const diagnosticVersionDigest=version=>hash('ox0-post-diagnostic-version-v1\0'+version);
// Canonical key order/domain must remain byte-identical to the separate
// authenticated diagnostic. Digests, never raw fields, bind the first read.
export function diagnosticFirstDigests(p){
 baseSnapshot(p);
 const immutable={id:p.id,slug:p.slug,url:p.url,status:p.status,visibility:p.visibility,published_at:p.published_at,title:p.title,lexicalSha256:hash(p.lexical),custom_excerpt:p.custom_excerpt,feature_image:p.feature_image,feature_image_alt:p.feature_image_alt,featured:p.featured,canonical_url:p.canonical_url};
 return {
  versionDigest:diagnosticVersionDigest(p.updated_at),
  tagRelationsDigest:hash('ox0-post-diagnostic-tag-relations-v1\0'+JSON.stringify(tagRelations(p))),
  seoSnapshotDigest:hash('ox0-post-diagnostic-seo-v1\0'+JSON.stringify(seoSnapshot(p))),
  immutableFieldsDigest:hash('ox0-post-diagnostic-immutable-v1\0'+JSON.stringify(immutable))
 };
}
const modernTags=t=>[...t.prepared.projection.tags,t.locale==='ko-KR'?'#blog-list-ko':'#blog-list-en'];
const writable=t=>t.ordinal>=2&&t.ordinal<=12;
function stateDigest(p){return createHash('sha256').update('ox0-binding-recovery-private-state-v1\0'+JSON.stringify(snapshot(p))).digest('hex');}
function exactNonTag(p,desired){assertMutationApplied(p,{...desired,tags:names(p)});}
function requestUrl(resource,query){const u=new URL(SITE+'/ghost/api/admin/'+resource);for(const [k,v] of Object.entries(query??{}))u.searchParams.set(k,String(v));return u.href;}
function onePost(payload){requireTruth(Array.isArray(payload?.posts)&&payload.posts.length===1);return payload.posts[0];}
function exactKeys(value,expected){
 requireTruth(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===expected.length&&expected.every(k=>Object.hasOwn(value,k)));
}
function exactResourceEnvelope(payload,url,{pageAbsence,write}){
 const resource=url.pathname.slice('/ghost/api/admin/'.length);
 if(write){exactKeys(payload,['posts']);onePost(payload);return;}
 if(pageAbsence){exactKeys(payload,['pages']);requireTruth(Array.isArray(payload.pages)&&payload.pages.length===1);return;}
 if(resource==='site/'){exactKeys(payload,['site']);requireTruth(payload.site&&typeof payload.site==='object'&&!Array.isArray(payload.site));return;}
 const browse=resource==='posts/'||resource==='tags/';
 if(browse){
  const type=resource==='posts/'?'posts':'tags';
  exactKeys(payload,[type,'meta']);requireTruth(Array.isArray(payload[type])&&payload[type].length===1&&url.searchParams.get('limit')==='2');
  exactKeys(payload.meta,['pagination']);const p=payload.meta.pagination;
  exactKeys(p,['page','limit','pages','total','next','prev']);
  requireTruth(p.page===1&&p.limit===2&&p.pages===1&&p.total===1&&p.next===null&&p.prev===null);
  return;
 }
 requireTruth(/^posts\/(?:[a-f0-9]{24}|slug\/[a-z0-9-]+)\/$/.test(resource));
 exactKeys(payload,['posts']);onePost(payload);
}

// Transport validation is separate from resource schema validation. The
// limited reader cancels oversized/invalid responses and never forwards a
// partly read body to the Ghost client.
function approvedResponseHeaders(response,url,pageAbsence){
 const {headers,status,redirected}=response;
 const declared=headers.get('content-length');
 const withinBudget=declared===null||(/^\d+$/.test(declared)&&Number(declared)<=MAX_RESPONSE_BYTES);
 const json=headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()==='application/json';
 return !redirected&&response.url===url&&json&&withinBudget&&!headers.has('content-range')&&
  (status===200||(status===404&&pageAbsence));
}
async function readRecoveryJson(response){
 const reader=response.body?.getReader(),chunks=[];let size=0;
 try{
  if(reader){
   for(;;){
    const result=await reader.read();
    if(result.done)break;
    size+=result.value.byteLength;requireTruth(size<=MAX_RESPONSE_BYTES);
    chunks.push(Buffer.from(result.value));
   }
  }
  const bytes=Buffer.concat(chunks,size);
  return {bytes,data:parseStrictJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes))};
 }catch{
  try{await reader?.cancel();}catch{/* failed body remains untrusted */}
  deny();
 }finally{reader?.releaseLock();}
}
function requirePageNotFound(data,pageAbsence){
 // Ghost's typed absence is distinct from arbitrary proxy, HTML or
 // ambiguous error responses. Both documented modern and legacy type
 // spellings are accepted only if every supplied spelling agrees.
 exactKeys(data,['errors']);
 const list=data.errors;
 requireTruth(pageAbsence&&Array.isArray(list)&&list.length===1);
 const error=list[0];
 requireTruth(error&&typeof error.message==='string'&&error.message.trim());
 const types=['type','errorType'].filter(k=>Object.hasOwn(error,k));
 requireTruth(types.length>0&&types.every(k=>error[k]==='NotFoundError'));
}
async function exactResponse(raw,options,fetchImpl,{pageAbsence=false,write=false}={}){
 const url=new URL(raw);
 requireTruth(url.origin===SITE&&!url.username&&!url.password&&!url.hash);
 const response=await fetchImpl(raw,{...options,redirect:'error'});
 if(!approvedResponseHeaders(response,url.href,pageAbsence)){
  try{await response.body?.cancel();}catch{/* invalid response stays invalid */}
  deny();
 }
 const {bytes,data}=await readRecoveryJson(response);
 if(response.status===404)requirePageNotFound(data,pageAbsence);
 else exactResourceEnvelope(data,url,{pageAbsence,write});
 const validated=new Response(bytes,{status:response.status,headers:response.headers});
 Object.defineProperty(validated,'url',{value:url.href});
 return validated;
}

// Separate recovery facade. Existing #143 GET-only transport remains
// unchanged; its independently sequenced tag→metadata→slug→public-content
// read is reused only for the old, legacy-tagged state. The additional
// allowlist handles fixed-ID metadata and public-filtered content after the
// tag is removed. Ordinal one is read-only; exactly eleven remaining IDs
// can receive one consumed PUT capability each.
export function createRecoveryGhostAccess({key,targets,firstProof,fetchImpl=globalThis.fetch}){
 requireTruth(typeof key==='string'&&key.length>0&&Array.isArray(targets)&&targets.length===12&&targets.every((t,i)=>t.ordinal===i+1)&&targets[0].articleId==='muse-glimmer-1-5-sol-hard-coding-deathmatch'&&targets[0].locale==='ko-KR'&&firstProof&&['versionDigest','tagRelationsDigest','seoSnapshotDigest','immutableFieldsDigest'].every(k=>Object.hasOwn(firstProof,k)&&typeof firstProof[k]==='string'&&/^[a-f0-9]{64}$/.test(firstProof[k])));
 const expectedFirst=Object.freeze(Object.fromEntries(['versionDigest','tagRelationsDigest','seoSnapshotDigest','immutableFieldsDigest'].map(k=>[k,firstProof[k]])));
 const byId=new Map(targets.map(t=>[t.binding.ghostPostId,t]));requireTruth(byId.size===12);
 const bySlug=new Set(targets.map(t=>t.slug));requireTruth(bySlug.size===12);
 const firstTarget=targets[0],writeIds=new Set(targets.slice(1).map(t=>t.binding.ghostPostId));requireTruth(writeIds.size===11&&!writeIds.has(firstTarget.binding.ghostPostId));
 const find=t=>{const found=byId.get(t?.binding?.ghostPostId);requireTruth(found&&found.slug===t.slug&&found.variantId===t.variantId&&found.ordinal===t.ordinal&&found.articleId===t.articleId&&found.locale===t.locale&&found.identityDigest===t.identityDigest&&found.classification===t.classification&&same(found.binding,t.binding));return found;};
 let activeLegacy=null;
 const clientWith=transport=>new GhostAdminClient({url:SITE,key,fetchImpl:transport});
 const legacyTransport=ghostGetOnly((raw,opts)=>{
  requireTruth(opts.method==='GET'&&opts.body==null);
  const filter=new URL(raw).searchParams.get('filter');
  // Legacy content is permitted only for the currently selected approved
  // ID; the existing inspection reader independently binds its source/slug.
  if(filter?.startsWith('id:')){
   const id=/^id:'([a-f0-9]{24})'\+/.exec(filter)?.[1];
   requireTruth(byId.has(id)&&activeLegacy?.binding.ghostPostId===id);
  }
  return exactResponse(raw,opts,fetchImpl);
 });
 const legacy=createApprovedInspectionReader(clientWith(legacyTransport));
 // A separately sealed ordered list authorizes the next capability only.
 const observed=new Map(),attemptedIds=new Set(),acknowledged=new Map(),readbackVerified=new Set();
 let sealed=null,firstObserved=null,nextIndex=0,freshGate=null,inProgress=null,blocked=false;
 let pending=null;
 function consumeCapability(raw,options){
  const permit=pending;
  requireTruth(permit&&permit.url===new URL(raw).href&&permit.method===options.method&&permit.body===options.body);
  if(permit.method==='PUT'){
   const id=/^\/ghost\/api\/admin\/posts\/([a-f0-9]{24})\/$/.exec(new URL(raw).pathname)?.[1];
   requireTruth(writeIds.has(id)&&id!==firstTarget.binding.ghostPostId);
  }
  pending=null;
  permit.mark?.();
  return permit;
 }
 const restricted=clientWith((raw,options)=>{
  const permit=consumeCapability(raw,options);
  return exactResponse(raw,options,fetchImpl,{pageAbsence:permit.pageAbsence,write:permit.method==='PUT'});
 });
 async function allow(spec,call){
  requireTruth(pending===null);
  const {method='GET',resource,query,body,pageAbsence=false,mark}=spec;
  pending=Object.freeze({url:requestUrl(resource,query),method,body:body==null?undefined:JSON.stringify(body),pageAbsence,mark});
  try{return await call(restricted);}finally{pending=null;}
 }
 const metadataQuery={fields:IDENTITY_FIELDS,include:'tags'};
 async function pageAbsent(t){
  find(t);
  const resource='pages/slug/'+encodeURIComponent(t.slug)+'/',query={fields:'id,slug,status,visibility'};
  try{await allow({resource,query,pageAbsence:true},c=>c.request(resource,{query}));}
  catch(e){if(e?.status===404)return;throw e;}
  deny(); // A successfully fetched Page collides with the approved Post.
 }
 async function exactContent(t){
  find(t);const id=t.binding.ghostPostId,resource='posts/',query={filter:"id:'"+id+"'+status:published+visibility:public",limit:2,fields:CONTENT_FIELDS,formats:'lexical',include:'tags'};
  const c=boundIdentity(onePost(await allow({resource,query},client=>client.request(resource,{query}))),t);
  requireTruth(typeof c.lexical==='string');seoSnapshot(c);return c;
 }
 async function readBound(t){
  find(t);const id=t.binding.ghostPostId,byIdPath='posts/'+id+'/',slugPath='posts/slug/'+encodeURIComponent(t.slug)+'/';
  const first=metadata(onePost(await allow({resource:byIdPath,query:metadataQuery},c=>c.request(byIdPath,{query:metadataQuery}))),t);
  const stable=metadata(onePost(await allow({resource:slugPath,query:metadataQuery},c=>c.request(slugPath,{query:metadataQuery}))),t);
  consistentIdentities(first,stable);await pageAbsent(t);
  const content=await exactContent(t);consistentIdentities(first,content);return content;
 }
 return Object.freeze({
  getPublicationSiteOrigin:()=>legacy.getPublicationSiteOrigin(),
  async readFirst(t,desired){
   const found=find(t);requireTruth(found===firstTarget&&t.ordinal===1&&same(desired.tags,modernTags(t)));
   const p=await readBound(found);assertMutationApplied(p,desired);
   const seo=seoSnapshot(p);requireTruth(same(diagnosticFirstDigests(p),expectedFirst)&&SEO_OVERRIDE_FIELDS.every(k=>seo[k]===null||seo[k]===''));
   const digest=stateDigest(p);
   if(firstObserved===null){requireTruth(!sealed&&!blocked);firstObserved=digest;}
   else requireTruth(digest===firstObserved);
   return p;
  },
  async readLegacy(t){const found=find(t);requireTruth(writable(found)&&writeIds.has(found.binding.ghostPostId)&&firstObserved!==null&&!blocked&&activeLegacy===null);
   const id=t.binding.ghostPostId;
   if(sealed)requireTruth(!inProgress&&sealed[nextIndex]?.id===id);else requireTruth(!observed.has(id));
   activeLegacy=t;
   try{
    const source=projectionLookupTag(t.prepared.projection.identityTags);
    const entries=await legacy.getPostsBySourceTag(source);requireTruth(entries.length===1);const first=metadata(entries[0],t);
    const stable=metadata(await legacy.getPostBySlug(t.slug),t);consistentIdentities(first,stable);
    await pageAbsent(t);const legacyContent=boundIdentity(await legacy.getPostById(id),t);
    requireTruth(typeof legacyContent.lexical==='string');consistentIdentities(first,legacyContent);
    const content=await exactContent(t);requireTruth(same(baseSnapshot(legacyContent),baseSnapshot(content)));
    const digest=stateDigest(content);
    if(sealed){requireTruth(digest===sealed[nextIndex].digest);freshGate={id,digest};}
    else observed.set(id,digest);
    return {first,stable,content};
   }catch(e){blocked=true;throw e;}finally{activeLegacy=null;}
  },
  sealPreflight(first,records){
   requireTruth(!blocked&&!sealed&&firstObserved!==null&&stateDigest(first)===firstObserved&&first.id===firstTarget.binding.ghostPostId&&Array.isArray(records)&&records.length===11&&observed.size===11);
   sealed=records.map(({t,old,digest,desired},i)=>{
    const found=find(t);const id=found.binding.ghostPostId;requireTruth(found.ordinal===i+2&&writeIds.has(id)&&observed.get(id)===digest&&stateDigest(old)===digest&&same(desired.tags,modernTags(t)));
    return Object.freeze({id,digest,version:old.updated_at,tags:Object.freeze([...desired.tags]),old:structuredClone(old),desired:structuredClone(desired)});
   });requireTruth(new Set(sealed.map(x=>x.id)).size===11&&!sealed.some(x=>x.id===firstTarget.binding.ghostPostId));
  },
  async readMigrated(t){const found=find(t);const id=found.binding.ghostPostId;requireTruth(writable(found)&&writeIds.has(id)&&attemptedIds.has(id)&&acknowledged.has(id));
   const content=await readBound(found);
   const expected=acknowledged.get(id);exactUpdated(content,found,expected.desired,expected.old,expected.ack);
   readbackVerified.add(id);return content;
  },
  async update(t,old,desired,mark){const found=find(t);requireTruth(writable(found)&&writeIds.has(found.binding.ghostPostId));boundIdentity(old,t);
   const id=t.binding.ghostPostId,expected=sealed?.[nextIndex],tagList=[...desired.tags];
   requireTruth(!blocked&&!inProgress&&expected?.id===id&&freshGate?.id===id&&freshGate.digest===expected.digest&&stateDigest(old)===expected.digest&&old.updated_at===expected.version&&same(tagList,expected.tags)&&!attemptedIds.has(id));
   freshGate=null;inProgress=id;const resource='posts/'+id+'/',query={formats:'lexical'},payload={tags:tagList,updated_at:old.updated_at};
   try{const ack=await allow({method:'PUT',resource,query,body:{posts:[payload]},mark:()=>{attemptedIds.add(id);mark();}},c=>c.updatePostMetadata(id,payload));
    exactUpdated(ack,t,expected.desired,expected.old);acknowledged.set(id,{desired:expected.desired,old:expected.old,ack:structuredClone(ack)});return ack;}
   catch(e){blocked=true;throw e;}
  },
  complete(t){const found=find(t);const id=t.binding.ghostPostId;requireTruth(writable(found)&&writeIds.has(id)&&!blocked&&inProgress===id&&attemptedIds.has(id)&&readbackVerified.has(id));inProgress=null;nextIndex++;},
  stop(){blocked=true;freshGate=null;}

 });
}

// The frozen original inspection produces the legacy revision and immutable
// proof. Recovery consumes that proof through the recorded reader, while its
// own nested relation and raw-SEO fences remain separate.
function recordedInspectionReader({first,stable,content}){
 return {
  getPublicationSiteOrigin:async()=>SITE,
  getPostsBySourceTag:async()=>[first],
  getPostBySlug:async()=>stable,
  getPostById:async()=>content
 };
}
function legacyClassificationMatches(classification,proof){
 switch(classification){
  case 'EXACT_LEGACY':
   return proof.status==='MATCH'&&proof.storedSyncHashMatches&&proof.sourceRevisionMatches;
  case 'KNOWN_STALE_PAIR':
   return proof.status==='DRIFT_DETECTED'&&!proof.storedSyncHashMatches&&!proof.sourceRevisionMatches&&
    proof.metadataReconciliation?.status==='METADATA_ONLY_PLAN_VERIFIED';
  default:return false;
 }
}
function requireOrderedLegacyTags(content,projection){
 const revision=getProjectionSourceFingerprint(content),sync=getProjectionSyncHash(content);
 requireTruth(revision&&sync);
 const tags=projection.tags.concat(normalizeProjectionIdentityTags(projection.identityTags),
  REVISION_TAG_PREFIX+revision.slice(7),SYNC_TAG_PREFIX+sync);
 requireTruth(same(names(content),tags));
}
async function legacyProjection(t,records,desired){
 const {first,stable,content}=records;
 for(const entry of [first,stable])metadata(entry,t);
 boundIdentity(content,t);
 consistentIdentities(first,stable,content);
 const proof=await inspectPreparedPrior({prepared:t.prepared,cover:t.cover,client:recordedInspectionReader(records)});
 const fields=Object.values(proof.fieldEquality??{});
 requireTruth(proof.identityDigest===t.identityDigest&&proof.identityDigest===idDigest(content.id)&&
  proof.publicationInstantMatches&&fields.length===11&&fields.every(Boolean));
 requireOrderedLegacyTags(content,t.prepared.projection);
 requireTruth(legacyClassificationMatches(t.classification,proof));
 exactNonTag(content,desired);
 return content;
}
async function requireExistingAssetDelivery(p,context,fetchImpl){
 const publisher=verifiedAssetDelivery({
  priorPlans:p.assetPlans,hostPublisher:null,known:true,
  carrierContext:context,priorCarrierContext:context,fetchImpl
 });
 for(const asset of p.assetPlans){
  const result=await planAssetDelivery(publisher,asset);
  requireTruth(result.plan.action==='reuse'&&result.plan.url===asset.url);
 }
}
async function verifyAssets({t,priorRoot,repoRoot,access,fetchImpl}){
 const p=t.prepared,binding=t.binding;
 const cover=await verifyUnchangedKnownCover({prior:p,priorRoot,desired:p,
  repoRoot:priorRoot,binding,client:access,fetchImpl});
 await requireExistingAssetDelivery(p,{repoRoot,repository:REPOSITORY,
  sourceSha:PRIOR,legacyCarrier:binding.priorAssetCarrier},fetchImpl);
 return desiredPublishedPayload(p,cover);
}
function exactUpdated(p,t,desired,old,ack=null){
 boundIdentity(p,t);
 // Ghost v6.45 relation-only edits can preserve the timestamp. Accept only
 // the exact old literal or a strictly newer instant, never regress, and
 // still require full ACK/readback/non-tag/ordered-tag equality.
 requireTruth((p.updated_at===old.updated_at||Date.parse(p.updated_at)>Date.parse(old.updated_at))&&(!ack||p.updated_at===ack.updated_at));assertMutationApplied(p,desired);
 const {version:pv,tags:pt,...a}=snapshot(p),{version:ov,tags:ot,...b}=snapshot(old);
 // A tag name alone is not relation identity: retain all public tag IDs,
 // names, slugs and visibility in order and bind full ACK/readback equality.
 requireTruth(same(a,b)&&same(pt.filter(x=>x.visibility==='public'),ot.filter(x=>x.visibility==='public'))&&(!ack||same(pt,tagRelations(ack))));
 return p;
}
const row=(t,state,reason=null)=>({ordinal:t.ordinal,articleId:t.articleId,locale:t.locale,identityDigest:t.identityDigest,mode:t.ordinal===1?'READ_ONLY_FIRST':'REMAINING_TAG_ONLY',state,...(reason?{reason}:{})});
function report(targets,rows,verified){
 const states=rows.map(r=>r.state);const reconciles=states.includes('RECONCILIATION_REQUIRED');
 return {status:verified?'VERIFIED':reconciles?'RECONCILIATION_REQUIRED':'STOPPED',scope:'RECOVERY_KNOWN_PUBLIC_REMAINING_11',counts:{total:targets.length,readOnlyVerified:rows[0].state==='VERIFIED'?1:0,writeVerified:rows.slice(1).filter(r=>r.state==='VERIFIED').length,reconciliation:states.filter(s=>s==='RECONCILIATION_REQUIRED').length,notAttempted:states.filter(s=>s==='NOT_ATTEMPTED').length},results:rows,activationAuthorized:false};
}
export async function recoverPreparedBindings({repoRoot,priorRoot,targets,access,assertFreshAuthority,fetchImpl=globalThis.fetch}){
 requireTruth(Array.isArray(targets)&&targets.length===12&&targets.every((t,i)=>t.ordinal===i+1));
 const rows=targets.map(t=>row(t,'NOT_ATTEMPTED')),preflight=[],successful=[];
 const first=targets[0];let firstDesired,firstOld;
 async function checkFirst(){
  const desired=await verifyAssets({t:first,priorRoot,repoRoot,access,fetchImpl});
  requireTruth(same(desired,firstDesired));
  const p=await access.readFirst(first,desired);requireTruth(stateDigest(p)===stateDigest(firstOld));
 }
 try{
  await assertFreshAuthority();
  // The incident's first record is a read-only prerequisite, never a PUT.
  firstDesired=await verifyAssets({t:first,priorRoot,repoRoot,access,fetchImpl});
  firstOld=await access.readFirst(first,firstDesired);
  for(const t of targets.slice(1)){const desired=await verifyAssets({t,priorRoot,repoRoot,access,fetchImpl});const old=await legacyProjection(t,await access.readLegacy(t),desired);preflight.push({t,desired,old,digest:stateDigest(old)});}
  requireTruth(preflight.length===11);access.sealPreflight(firstOld,preflight);
 }catch{access.stop();return report(targets,rows.map((r,i)=>i===(!firstOld?0:Math.min(preflight.length+1,targets.length-1))?row(targets[i],'NOT_ATTEMPTED','ALL_RECORD_PREFLIGHT_NOT_VERIFIED'):r),false);}
 for(const [index,record] of preflight.entries()){
  const {t,desired,old,digest}=record;let attempted=false;const i=index+1;
  try{
   // First record remains modern and immutable before every subsequent PUT.
   await checkFirst();
   const freshDesired=await verifyAssets({t,priorRoot,repoRoot,access,fetchImpl});requireTruth(same(freshDesired,desired));
   const fresh=await legacyProjection(t,await access.readLegacy(t),desired);requireTruth(stateDigest(fresh)===digest);
   await assertFreshAuthority();
   const ack=exactUpdated(await access.update(t,fresh,desired,()=>{attempted=true;}),t,desired,old);
   requireTruth(attempted);
   const readback=exactUpdated(await access.readMigrated(t),t,desired,old,ack);
   requireTruth(same(await verifyAssets({t,priorRoot,repoRoot,access,fetchImpl}),desired));
   access.complete(t);rows[i]=row(t,'VERIFIED');successful.push({i,record,readback});
  }catch{
   access.stop();rows[i]=row(t,attempted?'RECONCILIATION_REQUIRED':'NOT_ATTEMPTED',attempted?'WRITE_OUTCOME_OR_READBACK_NOT_VERIFIED':'PRE_WRITE_NOT_VERIFIED');break;
  }
 }
 // Reverify first and all successful writes, even after a sibling stopped.
 try{await assertFreshAuthority();await checkFirst();rows[0]=row(first,'VERIFIED');}
 catch{rows[0]=row(first,'RECONCILIATION_REQUIRED','FIRST_READ_ONLY_AGGREGATE_NOT_VERIFIED');}
 for(const {i,record,readback} of successful){const {t,desired,old}=record;
  try{await assertFreshAuthority();exactUpdated(await access.readMigrated(t),t,desired,old,readback);requireTruth(same(await verifyAssets({t,priorRoot,repoRoot,access,fetchImpl}),desired));}
  catch{rows[i]=row(t,'RECONCILIATION_REQUIRED','FINAL_AGGREGATE_NOT_VERIFIED');}
 }
 return report(targets,rows,rows.every(r=>r.state==='VERIFIED'));
}
