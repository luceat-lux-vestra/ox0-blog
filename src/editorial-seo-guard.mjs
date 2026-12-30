import {createHash} from 'node:crypto';
import {requireReviewedSeoPatch,verifyAdminSeoSnapshot} from './editorial-seo-plan.mjs';

const controls=new WeakMap();
const hash=v=>createHash('sha256').update(JSON.stringify(v),'utf8').digest('hex');
const nonblank=v=>typeof v==='string'&&v.trim().length>0;
const fail=()=>{throw Error('editorial SEO authority or public receipt not verified');};
const TIMESTAMP=/^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?(?:Z|[+-]\d{2}:\d{2})$/;
function date(v){const m=typeof v==='string'?TIMESTAMP.exec(v):null;if(!m)return NaN;const wall=m[1]+'.'+(m[2]??'').padEnd(3,'0')+'Z';const d=new Date(wall);return Number.isFinite(d.getTime())&&d.toISOString()===wall?Date.parse(v):NaN;}
function copy(v){return JSON.parse(JSON.stringify(v));}
function frozen(v){if(v&&typeof v==='object'){for(const x of Object.values(v))frozen(x);Object.freeze(v);}return v;}
const keys=['documentTitle','metaDescription','ogTitle','ogDescription','twitterTitle','twitterDescription'];
const preservedFields=['slug','feature_image','feature_image_alt','featured','visibility','status','canonical_url'];
const managedFields=['title','custom_excerpt','lexical','tags',...preservedFields];
const kickerFields=['id','name','slug','description','visibility'];
const sameEffective=(a,b)=>a&&b&&Object.keys(a).length===keys.length&&keys.every(k=>Object.hasOwn(a,k)&&a[k]===b[k]);
const sameArray=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
const imageUrl=v=>{try{const u=new URL(v);return typeof v==='string'&&u.protocol==='https:'&&!u.username&&!u.password&&!u.hash;}catch{return false;}};
export function editorialTagRelations(tags){
 if(!Array.isArray(tags))fail();
 const list=tags.map(t=>{
  if(!t||typeof t!=='object'||!(/^[a-f0-9]{24}$/).test(t.id??'')||!nonblank(t.name)||t.name.trim()!==t.name||!(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).test(t.slug??'')||t.visibility!==(t.name.startsWith('#')?'internal':'public'))fail();
  if(t.name.startsWith('#')&&t.slug!=='hash-'+t.name.slice(1).toLowerCase().replace(/:/g,'-'))fail();
  return {id:t.id,name:t.name,slug:t.slug,visibility:t.visibility};
 });
 if(!['id','name','slug'].every(k=>new Set(list.map(t=>t[k])).size===list.length))fail();
 return list;
}
export function editorialAdminReceiptDigest({scope,plan,version,relations}){
 if(!Number.isFinite(date(version)))fail();
 return hash(['editorial-batch-admin-cas-v1',scope.bindingSHA256,plan.beforeRawSHA256,version,editorialTagRelations(relations)]);
}
function checkBatchRelations(guardState,post,phase){
 const proof=guardState.entry.adminRelationsProof;if(!proof)return;
 const relations=editorialTagRelations(post.tags),now=date(post.updated_at);
 if(!Number.isFinite(now)||now<date(proof.version))fail();
 if(phase==='before'){
  if(post.updated_at!==proof.version||JSON.stringify(relations)!==JSON.stringify(proof.relations))fail();
 }else{
  const publicOnly=v=>v.filter(t=>t.visibility==='public');
  if(JSON.stringify(publicOnly(relations))!==JSON.stringify(publicOnly(proof.relations))||!sameArray(relations.map(t=>t.name),guardState.desired.tags))fail();
  const previousLanguage=proof.relations.find(t=>t.name==='#blog-list-'+(guardState.scope.locale==='ko-KR'?'ko':'en'));
  if(previousLanguage&&JSON.stringify(relations.find(t=>t.name===previousLanguage.name))!==JSON.stringify(previousLanguage))fail();
  const snapshot=JSON.stringify(relations);
  if(guardState.afterRelations==null)guardState.afterRelations=snapshot;
  else if(guardState.afterRelations!==snapshot)fail();
 }
}


export function requiresEditorialSeo({prior,desired,kicker,priorKicker}){
 return Boolean(prior&&kicker&&(!priorKicker||prior.title!==desired.title||prior.custom_excerpt!==desired.custom_excerpt));
}
export function editorialSeoScope({articleId,variantId,locale,binding,priorSourceSha,candidateSourceSha,slug}){
 if(!binding||binding.articleId!==articleId||binding.variantId!==variantId||binding.locale!==locale||
    !/^[a-f0-9]{24}$/.test(binding.ghostPostId??'')||!Number.isFinite(date(binding.publishedAt)))fail();
 return {articleId,variantId,locale,slug,publicUrl:binding.publicUrl,
  bindingSHA256:hash(['editorial-seo-bound-ghost-v1',articleId,variantId,locale,binding.ghostPostId,binding.publicUrl,new Date(date(binding.publishedAt)).toISOString()]),priorSourceSha,candidateSourceSha};
}
export function editorialSeoApprovalDigest({plan,beforeSchema,adminReceiptSHA256,allowStructuredDescriptionChange,managedTargetsSHA256}){
 return hash(['editorial-seo-owner-approval-v2',plan.planSHA256,adminReceiptSHA256,managedTargetsSHA256,['canonical','ogUrl','twitterUrl','ogImage','twitterImage','publicTags','publishedAt','modifiedAt','headline','description'].map(k=>beforeSchema?.[k]),allowStructuredDescriptionChange]);
}
// Separate from the visible/public projection digest: this also binds every
// internal managed field and the exact qualified kicker relationship.
function managedValues(payload){
 if(!payload||Object.keys(payload).length!==managedFields.length||managedFields.some(k=>!Object.hasOwn(payload,k))||
    ['title','custom_excerpt','lexical','slug'].some(k=>!nonblank(payload[k]))||
    !Array.isArray(payload.tags)||payload.tags.some(t=>!nonblank(t))||
    ['feature_image','feature_image_alt','canonical_url'].some(k=>payload[k]!==null&&typeof payload[k]!=='string')||
    typeof payload.featured!=='boolean'||payload.visibility!=='public'||payload.status!=='published')fail();
 return managedFields.map(k=>payload[k]);
}
function kickerValues(kicker){
 if(kicker==null)return null;
 if(Object.keys(kicker).length!==kickerFields.length||kickerFields.some(k=>!Object.hasOwn(kicker,k)||!nonblank(kicker[k])))fail();
 return kickerFields.map(k=>kicker[k]);
}
export function editorialSeoManagedTargetsDigest({prior,desired,kicker,priorKicker}){
 const before=managedValues(prior),after=managedValues(desired);
 if(preservedFields.some(k=>prior[k]!==desired[k]))fail();
 return hash(['editorial-managed-targets-v1',before,after,kickerValues(priorKicker),kickerValues(kicker)]);
}
function projectionDigest(payload){return hash(['editorial-expected-public-projection-v1',payload.slug,payload.title,payload.custom_excerpt,payload.lexical,payload.tags]);}
function checkBeforeSchema(schema,binding,plan,prior){
 if(!schema||Object.keys(schema).length!==10||!imageUrl(schema.ogImage)||!imageUrl(schema.twitterImage)||!Array.isArray(schema.publicTags)||schema.publicTags.some(t=>!nonblank(t)||t.startsWith('#'))||!sameArray(schema.publicTags,prior.tags.filter(t=>typeof t==='string'&&!t.startsWith('#')))||schema.canonical!==binding.publicUrl||schema.ogUrl!==binding.publicUrl||schema.twitterUrl!==binding.publicUrl||date(schema.publishedAt)!==date(binding.publishedAt)||
    !Number.isFinite(date(schema.modifiedAt))||schema.headline!==plan.beforePublic.documentTitle||schema.description!==prior.custom_excerpt)fail();
}

// No production route supplies this authority yet. An eventual protected
// caller must verify real Admin and owner approvals and implement a qualified
// anonymous public projection reader. Content API receipts cannot substitute.
export function prepareEditorialSeoGuard({articleId,variantId,locale,binding,priorSourceSha,candidateSourceSha,prior,desired,kicker,priorKicker,authority}){
 if(!requiresEditorialSeo({prior,desired,kicker,priorKicker}))return null;
 if(!authority||authority.kind!=='verified-owner-editorial-seo-v1'||!Array.isArray(authority.entries)||typeof authority.readPublic!=='function')fail();
 const scope=editorialSeoScope({articleId,variantId,locale,binding,priorSourceSha,candidateSourceSha,slug:desired.slug});
 const entries=authority.entries.filter(e=>e?.plan?.scope?.variantId===variantId);
 if(entries.length!==1)fail();
 const entry=frozen(copy(entries[0]));const {plan,beforeSchema,adminReceiptSHA256,allowStructuredDescriptionChange,managedTargetsSHA256}=entry;
 if(!plan||!plan.scope||Object.keys(plan.scope).length!==Object.keys(scope).length||Object.keys(scope).some(k=>scope[k]!==plan.scope[k])||
    entry.adminReceiptKind!=='EXACT_BOUND_ADMIN_CAS_READ'||!/^[a-f0-9]{64}$/.test(adminReceiptSHA256??'')||
    typeof allowStructuredDescriptionChange!=='boolean'||managedTargetsSHA256!==editorialSeoManagedTargetsDigest({prior,desired,kicker,priorKicker})||
    entry.ownerApprovalSHA256!==editorialSeoApprovalDigest({plan,beforeSchema,adminReceiptSHA256,allowStructuredDescriptionChange,managedTargetsSHA256}))fail();
 if(entry.adminRelationsProof){
  const proof=entry.adminRelationsProof;
  if(Object.keys(proof).length!==2||!sameArray(editorialTagRelations(proof.relations).map(t=>t.name),prior.tags)||
    adminReceiptSHA256!==editorialAdminReceiptDigest({scope,plan,version:proof.version,relations:proof.relations}))fail();
 }
 if((prior.custom_excerpt!==desired.custom_excerpt)!==allowStructuredDescriptionChange)fail();
 checkBeforeSchema(beforeSchema,binding,plan,prior);
 if(!sameArray(beforeSchema.publicTags,desired.tags.filter(t=>typeof t==='string'&&!t.startsWith('#'))))fail();
 // Validate the exact approved raw-plan hash and source scope before storing.
 const patch=requireReviewedSeoPatch(plan,entry.approvedPlanSHA256);
 if(entry.approvedPlanSHA256!==plan.planSHA256)fail();
 const guard=Object.freeze({});const targets=frozen(copy({binding,prior,desired,kicker,priorKicker:priorKicker??null,locale}));
 controls.set(guard,{entry,patch:frozen(patch),scope:frozen(scope),targets,binding:targets.binding,prior:targets.prior,desired:targets.desired,beforeKicker:priorKicker?.description??null,afterKicker:kicker.description,readPublic:authority.readPublic});return guard;
}
export function editorialSeoEvidence(guard){
 if(guard==null)return null;
 const v=controls.get(guard);if(!v)fail();return {planSHA256:v.entry.plan.planSHA256,ownerApprovalSHA256:v.entry.ownerApprovalSHA256,managedTargetsSHA256:v.entry.managedTargetsSHA256};
}
export function assertEditorialSeoTargets(guard,{prior,desired,kicker,priorKicker,binding,locale}){
 if(guard==null)return;
 const v=controls.get(guard);
 if(!v||!binding||binding.articleId!==v.scope.articleId||binding.variantId!==v.scope.variantId||binding.locale!==v.scope.locale||locale!==v.scope.locale||
    v.binding.ghostPostId!==binding.ghostPostId||v.binding.publicUrl!==binding.publicUrl||date(v.binding.publishedAt)!==date(binding.publishedAt)||
    v.entry.managedTargetsSHA256!==editorialSeoManagedTargetsDigest({prior,desired,kicker,priorKicker}))fail();
 // Use the immutable approved targets after validation, not references held
 // by the caller that can change across the subsequent read/asset awaits.
 return v.targets;
}
export function approvedEditorialSeoPatch(guard){
 if(guard==null)return {};
 const value=controls.get(guard);if(!value)fail();return {...value.patch};
}
export function assertEditorialSeoAdmin(guard,post,phase){
 if(guard==null)return;
 const value=controls.get(guard);if(!value||!post||post.id!==value.binding.ghostPostId||post.url!==value.scope.publicUrl||date(post.published_at)!==date(value.binding.publishedAt)||
    preservedFields.some(k=>!Object.hasOwn(post,k)||post[k]!==value.prior[k]))fail();
 verifyAdminSeoSnapshot(post,value.entry.plan,phase);
 checkBatchRelations(value,post,phase);
 if(phase==='before')verifyAdminSeoSnapshot({...post,title:value.desired.title,custom_excerpt:value.desired.custom_excerpt,...value.patch},value.entry.plan,'after');
}
export async function assertEditorialSeoPublic(guard,phase){
 if(guard==null)return;
 const v=controls.get(guard);if(!v||!['before','after'].includes(phase))fail();
 const payload=phase==='before'?v.prior:v.desired,kicker=phase==='before'?v.beforeKicker:v.afterKicker;
 const expected=Object.freeze({headline:payload.title,deck:payload.custom_excerpt,kicker,projectionSHA256:projectionDigest(payload)});
 const r=await v.readPublic({scope:v.scope,phase,expected});
 const schema=v.entry.beforeSchema;
 if(!r||r.kind!=='EXACT_PUBLIC_EDITORIAL_SEO_RECEIPT'||r.status!==200||r.redirected!==false||r.url!==v.scope.publicUrl||r.canonical!==v.scope.publicUrl||r.ogUrl!==v.scope.publicUrl||r.twitterUrl!==v.scope.publicUrl||r.ogImage!==schema.ogImage||r.twitterImage!==schema.twitterImage||!sameArray(r.publicTags,schema.publicTags)||
    r.variantId!==v.scope.variantId||r.phase!==phase||r.headline!==expected.headline||r.deck!==expected.deck||r.kicker!==expected.kicker||r.projectionSHA256!==expected.projectionSHA256||r.sourceProjectionVerified!==true||
    !sameEffective(r.effective,v.entry.plan.beforePublic)||r.schemaHeadline!==schema.headline||r.schemaDescription!==(phase==='after'?payload.custom_excerpt:schema.description)||date(r.publishedAt)!==date(v.binding.publishedAt)||!Number.isFinite(date(r.modifiedAt))||
    (phase==='before'?date(r.modifiedAt)!==date(schema.modifiedAt):date(r.modifiedAt)<date(schema.modifiedAt)))fail();
}
