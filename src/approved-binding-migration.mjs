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
const CONTENT_FIELDS=IDENTITY_FIELDS+',title,lexical,custom_excerpt,feature_image,feature_image_alt,featured,canonical_url';
const MAX_RESPONSE_BYTES=4*1024*1024;
const HEX_ID=/^[a-f0-9]{24}$/;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const deny=()=>{throw Error('MIGRATION_OPERATION_NOT_APPROVED');};
const requireTruth=v=>{if(!v)deny();};
const names=p=>{
 requireTruth(Array.isArray(p?.tags));const list=p.tags.map(t=>typeof t==='string'?t:t?.name);
 requireTruth(list.every(n=>typeof n==='string'&&n.length&&n===n.trim())&&new Set(list).size===list.length);
 return list;
};
const dateValid=d=>validPublishedIdentity({publicUrl:SITE+'/fixture/',publishedAt:d});
function boundIdentity(p,t){
 const b=t.binding;requireTruth(p&&p.id===b.ghostPostId&&HEX_ID.test(p.id)&&p.slug===t.slug&&p.url===b.publicUrl&&p.status==='published'&&p.visibility==='public'&&dateValid(p.published_at)&&dateValid(p.updated_at)&&Date.parse(p.published_at)===Date.parse(b.publishedAt));
 names(p);return p;
}
function metadata(p,t){boundIdentity(p,t);requireTruth(!['lexical','html','mobiledoc','plaintext'].some(k=>Object.hasOwn(p,k)));return p;}
function identity(p){return {id:p.id,url:p.url,slug:p.slug,status:p.status,visibility:p.visibility,publishedAt:p.published_at,version:p.updated_at,tags:names(p)};}
function snapshot(p){return {...identity(p),title:p.title,lexical:p.lexical,custom_excerpt:p.custom_excerpt??null,feature_image:p.feature_image??null,feature_image_alt:p.feature_image_alt??null,featured:p.featured,canonical_url:p.canonical_url??null};}
function stateDigest(p){return createHash('sha256').update('ox0-binding-migration-private-state-v1\0'+JSON.stringify(snapshot(p))).digest('hex');}
function exactNonTag(p,desired){assertMutationApplied(p,{...desired,tags:names(p)});}
function requestUrl(resource,query){const u=new URL(SITE+'/ghost/api/admin/'+resource);for(const [k,v] of Object.entries(query??{}))u.searchParams.set(k,String(v));return u.href;}
function onePost(payload){requireTruth(Array.isArray(payload?.posts)&&payload.posts.length===1);return payload.posts[0];}

// This scoped transport never shares a Ghost token with public image reads.
// Bound and validate the actual HTTP response before the general client parses
// it, even for valid-looking 206, redirects or an unsuccessful request.
async function exactResponse(raw,options,fetchImpl,{pageAbsence=false,write=false}={}){
 const url=new URL(raw);requireTruth(url.origin===SITE&&!url.username&&!url.password&&!url.hash);
 const r=await fetchImpl(raw,{...options,redirect:'error'});
 const declared=r.headers.get('content-length');
 const type=r.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase();
 if(r.redirected||r.url!==url.href||r.headers.has('content-range')||!(r.status===200||(pageAbsence&&r.status===404))||
    type!=='application/json'||(declared!=null&&(!/^\d+$/.test(declared)||Number(declared)>MAX_RESPONSE_BYTES))){
  try{await r.body?.cancel();}catch{/* invalid response stays invalid */}
  deny();
 }
 const chunks=[];let length=0;
 if(r.body)for await(const chunk of r.body){length+=chunk.byteLength;requireTruth(length<=MAX_RESPONSE_BYTES);chunks.push(Buffer.from(chunk));}
 const bytes=Buffer.concat(chunks,length);
 let data;try{data=parseStrictJson(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{deny();}
 if(r.status===404){
  // Absence is evidence only when the exact Ghost page endpoint returns its
  // typed JSON not-found error, never an arbitrary CDN/proxy/HTML 404. Ghost
  // documents errorType and modern Admin errors also carry type; reject
  // missing, mixed or conflicting types and ambiguous multiple errors.
  const err=data?.errors?.[0];
  requireTruth(pageAbsence&&data&&Object.keys(data).length===1&&Array.isArray(data.errors)&&data.errors.length===1&&err&&typeof err.message==='string'&&err.message.trim()&&
   (err.type==='NotFoundError'||err.errorType==='NotFoundError')&&(!Object.hasOwn(err,'type')||err.type==='NotFoundError')&&(!Object.hasOwn(err,'errorType')||err.errorType==='NotFoundError'));
 }else if(write)onePost(data);
 const result=new Response(bytes,{status:r.status,headers:r.headers});Object.defineProperty(result,'url',{value:url.href});return result;
}

// Separate one-time migration facade. Existing #143 GET-only transport remains
// unchanged; its independently sequenced tag→metadata→slug→public-content
// read is reused only for the old, legacy-tagged state. The additional
// allowlist handles fixed-ID metadata and public-filtered content after the
// tag is removed, plus a single consumed PUT capability.
export function createMigrationGhostAccess({key,targets,fetchImpl=globalThis.fetch}){
 requireTruth(typeof key==='string'&&key.length>0&&Array.isArray(targets)&&targets.length===12);
 const byId=new Map(targets.map(t=>[t.binding.ghostPostId,t]));requireTruth(byId.size===12);
 const bySlug=new Set(targets.map(t=>t.slug));requireTruth(bySlug.size===12);
 const find=t=>{const found=byId.get(t?.binding?.ghostPostId);requireTruth(found&&found.slug===t.slug&&found.variantId===t.variantId);return found;};
 let activeLegacy=null;
 const legacyTransport=ghostGetOnly(async(raw,opts)=>{
  const u=new URL(raw);requireTruth(opts.method==='GET'&&opts.body==null);
  // Before the original read-only facade can fetch content, require this ID
  // to be one of the twelve owner-reviewed public bindings.
  const filter=u.searchParams.get('filter')??'';
  if(filter.startsWith('id:')){const id=/^id:'([a-f0-9]{24})'\+/.exec(filter)?.[1];requireTruth(activeLegacy&&id===activeLegacy.binding.ghostPostId&&byId.has(id));}
  return exactResponse(raw,opts,fetchImpl);
 });
 const legacy=createApprovedInspectionReader(new GhostAdminClient({url:SITE,key,fetchImpl:legacyTransport}));
 let pending=null;
 // All twelve observed preflights must be sealed before any write
 // capability exists. A fresh read authorizes only the next ordinal; the
 // capability is consumed before one PUT and its successor waits for the
 // verified per-record completion. No call can reauthorize a sent record.
 const observed=new Map(),attemptedIds=new Set(),acknowledged=new Map(),readbackVerified=new Set();
 let sealed=null,nextIndex=0,freshGate=null,inProgress=null,blocked=false;
 const restricted=new GhostAdminClient({url:SITE,key,fetchImpl:async(raw,opts)=>{
  const current=pending;requireTruth(current&&new URL(raw).href===current.url&&opts.method===current.method&&opts.body===current.body);
  pending=null; // A matching operation is consumed before transport, no retry.
  current.mark?.();
  return exactResponse(raw,opts,fetchImpl,{pageAbsence:current.pageAbsence,write:current.method==='PUT'});
 }});
 async function allow({method='GET',resource,query,body,pageAbsence=false,mark},call){
  requireTruth(pending===null);pending={url:requestUrl(resource,query),method,body:body==null?undefined:JSON.stringify(body),pageAbsence,mark};
  try{return await call(restricted);}finally{pending=null;}
 }
 const metadataQuery={fields:IDENTITY_FIELDS,include:'tags'};
 async function pageAbsent(t){find(t);const resource='pages/slug/'+encodeURIComponent(t.slug)+'/',query={fields:'id,slug,status,visibility'};
  try{await allow({resource,query,pageAbsence:true},c=>c.request(resource,{query}));deny();}
  catch(e){if(e?.status!==404)throw e;}
 }
 return Object.freeze({
  getPublicationSiteOrigin:()=>legacy.getPublicationSiteOrigin(),
  async readLegacy(t){find(t);requireTruth(!blocked&&activeLegacy===null);
   const id=t.binding.ghostPostId;
   if(sealed)requireTruth(!inProgress&&sealed[nextIndex]?.id===id);else requireTruth(!observed.has(id));
   activeLegacy=t;
   try{
    const source=projectionLookupTag(t.prepared.projection.identityTags);
    const entries=await legacy.getPostsBySourceTag(source);requireTruth(entries.length===1);const first=metadata(entries[0],t);
    const stable=metadata(await legacy.getPostBySlug(t.slug),t);requireTruth(same(identity(first),identity(stable)));
    await pageAbsent(t);const content=boundIdentity(await legacy.getPostById(id),t);
    requireTruth(typeof content.lexical==='string'&&same(identity(first),identity(content)));
    const digest=stateDigest(content);
    if(sealed){requireTruth(digest===sealed[nextIndex].digest);freshGate={id,digest};}
    else observed.set(id,digest);
    return {first,stable,content};
   }catch(e){blocked=true;throw e;}finally{activeLegacy=null;}
  },
  sealPreflight(records){
   requireTruth(!blocked&&!sealed&&Array.isArray(records)&&records.length===12&&observed.size===12);
   sealed=records.map(({t,old,digest,desired},i)=>{
    find(t);const id=t.binding.ghostPostId;requireTruth(t.ordinal===i+1&&observed.get(id)===digest&&stateDigest(old)===digest&&same(desired.tags,[...t.prepared.projection.tags,t.locale==='ko-KR'?'#blog-list-ko':'#blog-list-en']));
    return Object.freeze({id,digest,version:old.updated_at,tags:Object.freeze([...desired.tags]),old:structuredClone(old),desired:structuredClone(desired)});
   });requireTruth(new Set(sealed.map(x=>x.id)).size===12);
  },
  async readMigrated(t){find(t);const id=t.binding.ghostPostId;requireTruth(attemptedIds.has(id)&&acknowledged.has(id));
   const byIdPath='posts/'+id+'/',slugPath='posts/slug/'+encodeURIComponent(t.slug)+'/';
   const first=metadata(onePost(await allow({resource:byIdPath,query:metadataQuery},c=>c.request(byIdPath,{query:metadataQuery}))),t);
   const stable=metadata(onePost(await allow({resource:slugPath,query:metadataQuery},c=>c.request(slugPath,{query:metadataQuery}))),t);
   requireTruth(same(identity(first),identity(stable)));await pageAbsent(t);
   const resource='posts/',query={filter:"id:'"+id+"'+status:published+visibility:public",limit:2,fields:CONTENT_FIELDS,formats:'lexical',include:'tags'};
   const content=boundIdentity(onePost(await allow({resource,query},c=>c.request(resource,{query}))),t);
   requireTruth(typeof content.lexical==='string'&&same(identity(first),identity(content)));
   const expected=acknowledged.get(id);exactUpdated(content,t,expected.desired,expected.old,expected.ack);
   readbackVerified.add(id);return content;
  },
  async update(t,old,desired,mark){find(t);boundIdentity(old,t);
   const id=t.binding.ghostPostId,expected=sealed?.[nextIndex],tagList=[...desired.tags];
   requireTruth(!blocked&&!inProgress&&expected?.id===id&&freshGate?.id===id&&freshGate.digest===expected.digest&&stateDigest(old)===expected.digest&&old.updated_at===expected.version&&same(tagList,expected.tags)&&!attemptedIds.has(id));
   freshGate=null;inProgress=id;const resource='posts/'+id+'/',query={formats:'lexical'},payload={tags:tagList,updated_at:old.updated_at};
   try{const ack=await allow({method:'PUT',resource,query,body:{posts:[payload]},mark:()=>{attemptedIds.add(id);mark();}},c=>c.updatePostMetadata(id,payload));
    exactUpdated(ack,t,expected.desired,expected.old);acknowledged.set(id,{desired:expected.desired,old:expected.old,ack:structuredClone(ack)});return ack;}
   catch(e){blocked=true;throw e;}
  },
  complete(t){find(t);const id=t.binding.ghostPostId;requireTruth(!blocked&&inProgress===id&&attemptedIds.has(id)&&readbackVerified.has(id));inProgress=null;nextIndex++;},
  stop(){blocked=true;freshGate=null;}

 });
}

// Use the existing inspection's exact 11-field comparison and approved
// B2/B3 stale-pattern verifier against the three recorded reads. Requiring
// the entire legacy tag list in canonical order also rules out migrated,
// unknown, duplicate, reordered or mixed language tags before every write.
async function legacyProjection(t,records,desired){
 const {first,stable,content}=records;metadata(first,t);metadata(stable,t);boundIdentity(content,t);
 requireTruth(same(identity(first),identity(stable))&&same(identity(first),identity(content)));
 const reader={getPublicationSiteOrigin:async()=>SITE,getPostsBySourceTag:async()=>[first],getPostBySlug:async()=>stable,getPostById:async()=>content};
 const observed=await inspectPreparedPrior({prepared:t.prepared,cover:t.cover,client:reader});
 requireTruth(observed.identityDigest===t.identityDigest&&observed.identityDigest===idDigest(content.id)&&observed.publicationInstantMatches&&Object.keys(observed.fieldEquality??{}).length===11&&Object.values(observed.fieldEquality).every(Boolean));
 const revision=getProjectionSourceFingerprint(content),sync=getProjectionSyncHash(content);requireTruth(revision&&sync);
 const canonical=[...t.prepared.projection.tags,...normalizeProjectionIdentityTags(t.prepared.projection.identityTags),REVISION_TAG_PREFIX+revision.slice(7),SYNC_TAG_PREFIX+sync];
 requireTruth(same(names(content),canonical));
 if(t.classification==='EXACT_LEGACY')requireTruth(observed.status==='MATCH'&&observed.storedSyncHashMatches&&observed.sourceRevisionMatches);
 else requireTruth(t.classification==='KNOWN_STALE_PAIR'&&observed.status==='DRIFT_DETECTED'&&!observed.storedSyncHashMatches&&!observed.sourceRevisionMatches&&observed.metadataReconciliation?.status==='METADATA_ONLY_PLAN_VERIFIED');
 exactNonTag(content,desired);return content;
}
async function verifyAssets({t,priorRoot,repoRoot,access,fetchImpl}){
 const p=t.prepared,cover=await verifyUnchangedKnownCover({prior:p,priorRoot,desired:p,repoRoot:priorRoot,binding:t.binding,client:access,fetchImpl});
 const context={repoRoot,repository:REPOSITORY,sourceSha:PRIOR,legacyCarrier:t.binding.priorAssetCarrier};
 const publisher=verifiedAssetDelivery({priorPlans:p.assetPlans,hostPublisher:null,known:true,carrierContext:context,priorCarrierContext:context,fetchImpl});
 for(const asset of p.assetPlans){const {plan}=await planAssetDelivery(publisher,asset);requireTruth(plan.action==='reuse'&&plan.url===asset.url);}
 return desiredPublishedPayload(p,cover);
}
function exactUpdated(p,t,desired,old,ack=null){
 boundIdentity(p,t);requireTruth(Date.parse(p.updated_at)>Date.parse(old.updated_at)&&(!ack||p.updated_at===ack.updated_at));assertMutationApplied(p,desired);
 const {version:pv,tags:pt,...a}=snapshot(p),{version:ov,tags:ot,...b}=snapshot(old);
 requireTruth(same(a,b));return p;
}
const row=(t,state,reason=null)=>({ordinal:t.ordinal,articleId:t.articleId,locale:t.locale,identityDigest:t.identityDigest,state,...(reason?{reason}:{})});
function report(targets,rows,verified){
 const states=rows.map(r=>r.state);const reconciles=states.includes('RECONCILIATION_REQUIRED');
 return {status:verified?'VERIFIED':reconciles?'RECONCILIATION_REQUIRED':'STOPPED',scope:'KNOWN_PUBLIC_12_TAG_MIGRATION',counts:{total:targets.length,verified:states.filter(s=>s==='VERIFIED').length,reconciliation:states.filter(s=>s==='RECONCILIATION_REQUIRED').length,notAttempted:states.filter(s=>s==='NOT_ATTEMPTED').length},results:rows,activationAuthorized:false};
}
export async function migratePreparedBindings({repoRoot,priorRoot,targets,access,assertFreshAuthority,fetchImpl=globalThis.fetch}){
 requireTruth(Array.isArray(targets)&&targets.length===12);
 const rows=targets.map(t=>row(t,'NOT_ATTEMPTED')),preflight=[],successful=[];
 try{
  await assertFreshAuthority();
  // Every exact prior identity, asset and version is proven before any PUT.
  for(const t of targets){const desired=await verifyAssets({t,priorRoot,repoRoot,access,fetchImpl});const old=await legacyProjection(t,await access.readLegacy(t),desired);preflight.push({t,desired,old,digest:stateDigest(old)});}
  requireTruth(preflight.length===12);access.sealPreflight(preflight);
 }catch{ access.stop();return report(targets,rows.map((r,i)=>i===Math.min(preflight.length,targets.length-1)?row(targets[i],'NOT_ATTEMPTED','ALL_RECORD_PREFLIGHT_NOT_VERIFIED'):r),false); }
 for(const [index,record] of preflight.entries()){
  const {t,desired,old,digest}=record;let attempted=false;
  try{
   const freshDesired=await verifyAssets({t,priorRoot,repoRoot,access,fetchImpl});requireTruth(same(freshDesired,desired));
   const fresh=await legacyProjection(t,await access.readLegacy(t),desired);requireTruth(stateDigest(fresh)===digest);
   await assertFreshAuthority();
   const ack=exactUpdated(await access.update(t,fresh,desired,()=>{attempted=true;}),t,desired,old);
   requireTruth(attempted);
   const readback=exactUpdated(await access.readMigrated(t),t,desired,old,ack);
   requireTruth(same(await verifyAssets({t,priorRoot,repoRoot,access,fetchImpl}),desired));
   access.complete(t);rows[index]=row(t,'VERIFIED');successful.push({index,record,readback});
  }catch{
   access.stop();rows[index]=row(t,attempted?'RECONCILIATION_REQUIRED':'NOT_ATTEMPTED',attempted?'WRITE_OUTCOME_OR_READBACK_NOT_VERIFIED':'PRE_WRITE_NOT_VERIFIED');break;
  }
 }
 // No later sibling may erase an earlier uncertain or changed record.
 // Re-read every verified prefix, even when a sibling stopped; never write
 // again to repair or replay an ambiguous migration.
 for(const {index,record,readback} of successful){const {t,desired,old}=record;
  try{await assertFreshAuthority();exactUpdated(await access.readMigrated(t),t,desired,old,readback);requireTruth(same(await verifyAssets({t,priorRoot,repoRoot,access,fetchImpl}),desired));}
  catch{rows[index]=row(t,'RECONCILIATION_REQUIRED','FINAL_AGGREGATE_NOT_VERIFIED');}
 }
 return report(targets,rows,rows.every(r=>r.state==='VERIFIED'));
}
