// Fixed incident reconciliation: reuse the already delivered cover for the two
// uncreated Guide locales. The ordinary publisher and original 16 revisions
// never receive this narrowly scoped transport or cover recovery capability.
import {createHash} from 'node:crypto';
import {GhostAdminClient,createAdminToken} from './ghost-client.mjs';
import {parseStrictJson} from './strict-json.mjs';
import {exactEditorialAdminResponse} from './editorial-release-operation.mjs';
import {runPublishedWorkflow} from './published-workflow.mjs';
import {reuseReviewedFirstPngCover,verifyFirstPngCoverReceipt} from './published-first-cover.mjs';
import {editorialWirePayload,assertAttachedEditorialKicker,qualifyEditorialKicker} from './editorial-kicker.mjs';
import {editorialTagRelations} from './editorial-seo-guard.mjs';
import {assertMutationApplied} from './publish-guards.mjs';
import {deriveEffectiveSeo} from './editorial-seo-plan.mjs';
import {readEditorialPublic} from './editorial-public-reader.mjs';
import {requireApprovedGuideRecoverySource} from './approved-guide-recovery-source.mjs';

const SITE='https://blog.ox0.uk',REPO='luceat-lux-vestra/ox0-blog';
const ID=/^[a-f0-9]{24}$/;
const SEO=['meta_title','meta_description','og_title','og_description','og_image','twitter_title','twitter_description','twitter_image','canonical_url'];
const fail=()=>{throw Error('GUIDE_RECOVERY_NOT_VERIFIED');};
const need=ok=>{if(!ok)fail();};
const hash=v=>createHash('sha256').update(v).digest('hex');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const metadata='id,slug,status,visibility,url,published_at,updated_at';
function one(value,key){need(Array.isArray(value?.[key])&&value[key].length===1);return value[key][0];}
export function approvedGuideTargetDigest(t){return hash(JSON.stringify(['guide-recovery-target-v1',t.slug,t.title,t.custom_excerpt,t.lexical,t.tags,t.feature_image_alt,t.featured,t.visibility,t.canonical_url,t.status]));}
function queryIs(url,expected){return [...url.searchParams].length===Object.keys(expected).length&&Object.entries(expected).every(([k,v])=>url.searchParams.getAll(k).length===1&&url.searchParams.get(k)===v);}
const relation=t=>({id:t.id,name:t.name,slug:t.slug,visibility:t.visibility});
function requireCoverEvidence(receipt,cover){need(receipt&&['ref','sourceFingerprint','publicUrl','deliveryFingerprint','width','height','pixelFingerprint','colorFingerprint'].every(k=>receipt[k]===cover[k]));}
function requirePostEvidence(post,target,cover,tags,status){
 const desired={...target.desired,feature_image:cover.publicUrl,status};
 need(post&&ID.test(post.id??'')&&typeof post.updated_at==='string'&&Number.isFinite(Date.parse(post.updated_at))&&SEO.every(k=>Object.hasOwn(post,k)&&post[k]===null));
 need(['custom_excerpt','feature_image','feature_image_alt'].every(k=>Object.hasOwn(post,k)&&post[k]===desired[k]));
 assertMutationApplied(post,desired);assertAttachedEditorialKicker(post,desired,target.kicker);
 need(same(editorialTagRelations(post.tags),desired.tags.map(t=>tags.get(t))));
 if(status==='published')need(post.url===SITE+'/'+desired.slug+'/'&&Number.isFinite(Date.parse(post.published_at))&&Date.parse(post.updated_at)>=Date.parse(post.published_at));
 else need(post.published_at===null);
 return post;
}

export async function runApprovedGuideRecovery({repoRoot,sourceSha,repository,client,hostRuntime,assertFreshAuthority:assertGithubFresh,fetchImpl=globalThis.fetch}){
 need(repository===REPO&&client instanceof GhostAdminClient&&client.adminUrl===SITE&&typeof assertGithubFresh==='function');
 const scope=await requireApprovedGuideRecoverySource(repoRoot,sourceSha),cover=scope.cover;
 const assertFreshAuthority=async()=>{await requireApprovedGuideRecoverySource(repoRoot,sourceSha);await assertGithubFresh();await requireApprovedGuideRecoverySource(repoRoot,sourceSha);};
 const expected=new Map(scope.targets.map(t=>[t.variantId,t])),slugs=new Set(scope.targets.map(t=>t.slug));
 const tagSpecs=new Map(scope.tagContracts.map(t=>[t.slug,t])),tags=new Map(),targets=new Map(),created=new Map(),creations=new Set(),promotions=new Set(),draftVersions=new Map();
 const snapshots=new Map(),coverReceipts=new Map(),dispatchedLocales=new Set();let attempted=0,results=[];
 // All requests use the existing strict bounded same-origin JSON response
 // adapter. No upload/tag write, existing-post detail, or broader read route.
 const restricted=new GhostAdminClient({url:SITE,key:client.key,timeoutMs:client.timeoutMs,fetchImpl:async(raw,opts)=>{
  const url=new URL(raw),resource=url.pathname.slice('/ghost/api/admin/'.length),method=opts.method;
  need(url.origin===SITE&&url.pathname.startsWith('/ghost/api/admin/'));
  const slug=/^(?:posts|pages)\/slug\/([a-z0-9-]+)\/$/.exec(resource)?.[1],tagSlug=/^tags\/slug\/([a-z0-9-]+)\/$/.exec(resource)?.[1],id=/^posts\/([a-f0-9]{24})\/$/.exec(resource)?.[1];
  let creating=null,promoting=null;
  if(method==='GET')need((resource==='site/'&&queryIs(url,{}))||(slug&&slugs.has(slug)&&queryIs(url,{fields:metadata}))||(tagSlug&&tagSpecs.has(tagSlug)&&queryIs(url,{}))||(id&&created.has(id)&&queryIs(url,{formats:'lexical',include:'tags'})));
  else{
   const body=parseStrictJson(opts.body),payload=one(body,'posts');need(Object.keys(body).length===1);
   await verifyTags();
   if(method==='POST'&&resource==='posts/'&&queryIs(url,{formats:'lexical'})){
    const t=targets.get(payload.slug);need(t&&!creations.has(payload.slug)&&coverReceipts.size===creations.size+1);
    const wanted=wireDraft(t);need(same(payload,wanted));
    need(await restricted.getPostBySlug(payload.slug)===null&&await restricted.getPageBySlug(payload.slug)===null);
    creating=t;creations.add(payload.slug);
   }else if(method==='PUT'&&id&&created.has(id)&&!promotions.has(id)&&queryIs(url,{save_revision:'true',formats:'lexical'})){
    const t=created.get(id),draft=await restricted.getPostById(id);need(draftVersions.get(id)===draft.updated_at&&same(payload,{status:'published',updated_at:draft.updated_at}));
    requirePostEvidence(draft,t,cover,tags,'draft');need((await restricted.getPostBySlug(t.desired.slug))?.id===id&&await restricted.getPageBySlug(t.desired.slug)===null);
    promoting=t;promotions.add(id);
   }else fail();
   await assertFreshAuthority();
  }
  // The request's original timer and token were created before sequential
  // read-only guards. Start the bounded network budget and mint the same
  // scoped authorization only at the actual write dispatch, never on retry.
  const delegate=creating||promoting?(request,options)=>{
   const signal=AbortSignal.timeout(client.timeoutMs);
   const headers={...options.headers,Authorization:'Ghost '+createAdminToken(client.key)};
   dispatchedLocales.add((creating??promoting).locale);attempted++;
   return client.fetchImpl(request,{...options,headers,signal});
  }:client.fetchImpl;
  const response=await exactEditorialAdminResponse(raw,opts,delegate);
  if(creating||promoting||id&&method==='GET'){
   const p=one(parseStrictJson(await response.clone().text()),'posts');
   if(creating){need(!created.has(p.id));requirePostEvidence(p,creating,cover,tags,'draft');created.set(p.id,creating);draftVersions.set(p.id,p.updated_at);}
   else if(promoting){need(p.id===id);requirePostEvidence(p,promoting,cover,tags,'published');}
   else{need(p.id===id);const status=promotions.has(id)?'published':'draft';requirePostEvidence(p,created.get(id),cover,tags,status);if(status==='draft')need(p.updated_at===draftVersions.get(id));}
  }
  return response;
 }});
 const readSlug=async(kind,slug)=>{need(slugs.has(slug));try{return one(await restricted.request(kind+'/slug/'+slug+'/',{query:{fields:metadata}}),kind);}catch(error){if(error?.status===404)return null;throw error;}};
 restricted.getPostBySlug=slug=>readSlug('posts',slug);restricted.getPageBySlug=slug=>readSlug('pages',slug);
 async function verifyTags(){
  const observed=new Map();
  for(const spec of tagSpecs.values()){
   const t=one(await restricted.request('tags/slug/'+spec.slug+'/'),'tags');
   need(t?.name===spec.name&&t.slug===spec.slug&&t.visibility===spec.visibility&&ID.test(t.id??''));
   if(spec.description!==undefined)qualifyEditorialKicker(spec,t);
   observed.set(t.name,relation(t));
  }
  need(observed.size===tagSpecs.size&&new Set([...observed.values()].map(t=>t.id)).size===observed.size);
  if(tags.size)need(same([...observed],[...tags]));else for(const [name,t] of observed)tags.set(name,t);
 }
 function wireDraft(t){return {...editorialWirePayload({...t.desired,feature_image:cover.publicUrl,status:'draft'},t.kicker),tags:t.desired.tags.map(name=>({id:tags.get(name).id}))};}
 const create=restricted.createPost.bind(restricted);
 restricted.createPost=payload=>{const t=targets.get(payload.slug);need(t&&same(payload,editorialWirePayload({...t.desired,feature_image:cover.publicUrl,status:'draft'},t.kicker)));return create(wireDraft(t));};
 async function qualifyCover(plan){const receipt=await reuseReviewedFirstPngCover({plan,client:restricted,publicUrl:cover.publicUrl,deliveryFingerprint:cover.deliveryFingerprint,fetchImpl});requireCoverEvidence(receipt,cover);return receipt;}
 const tracker={
  async qualifyLocale(t){
   const e=expected.get(t.variantId);need(e&&t.articleId===scope.manifestRef.split('/')[1]&&t.locale===e.locale&&t.desired.slug===e.slug&&approvedGuideTargetDigest(t.desired)===e.targetSHA256&&!t.binding&&!t.prior&&!t.priorKicker&&t.authorizedFirst&&t.firstCover&&t.kicker&&t.desired.tags.every(name=>tags.has(name)));
   need(await restricted.getPostBySlug(e.slug)===null&&await restricted.getPageBySlug(e.slug)===null);
   await qualifyCover(t.firstCover);targets.set(e.slug,t);return null;
  },
  async reuseFirstCover(plan,fresh){await fresh();const receipt=await qualifyCover(plan);coverReceipts.set(plan,receipt);return receipt;},
  async verifyLocale({variantId,observed,desired,kicker,firstCoverReceipt,phase}){
   const e=expected.get(variantId),t=targets.get(e?.slug);need(t&&created.get(observed.id)===t&&!Object.hasOwn(t.desired,'feature_image')&&desired.feature_image===cover.publicUrl);
   requireCoverEvidence(firstCoverReceipt,cover);await verifyFirstPngCoverReceipt(firstCoverReceipt,restricted,fetchImpl);
   requirePostEvidence(observed,t,cover,tags,'published');await verifyTags();
   const snapshot=JSON.stringify([['id','slug','url','status','visibility','published_at','updated_at','title','lexical','custom_excerpt','feature_image','feature_image_alt','featured',...SEO].map(k=>observed[k]),editorialTagRelations(observed.tags)]);if(phase==='locale')snapshots.set(variantId,snapshot);else need(snapshots.get(variantId)===snapshot);
   const pub=await readEditorialPublic({url:observed.url,variantId,phase:'after',payload:desired,kicker,binding:{publicUrl:observed.url,publishedAt:observed.published_at},requireLocalePair:false,fetchImpl});
   need(same(pub.effective,deriveEffectiveSeo(observed)));
  }
 };
 try{
  await assertFreshAuthority();await verifyTags();
  for(const slug of slugs)need(await restricted.getPostBySlug(slug)===null&&await restricted.getPageBySlug(slug)===null);
  // This exact Guide has no body-storage asset plans. Any unexpected asset
  // operation is a stop; even a new plan cannot gain upload authority here.
  const denyAsset=async()=>fail(),readOnlyRuntime={...hostRuntime,assetPublisher:{planAsset:denyAsset,planAssetAtSource:denyAsset,publishAsset:denyAsset}};
  const r=await runPublishedWorkflow({context:{manifestRef:scope.manifestRef,sourceSha},repoRoot,priorSha:scope.priorSource,repository,client:restricted,hostRuntime:readOnlyRuntime,planningOnly:false,authorizedFirst:true,assertFreshAuthority,fetchImpl,editorialRelease:tracker});
  results=r.variants.map(v=>{
   // Shared lifecycle conservatively marks writes before calling the guarded
   // client. Only this restricted transport knows if a write was dispatched.
   const sent=dispatchedLocales.has(v.locale);
   if(v.state==='RECONCILIATION_REQUIRED'&&!sent)return {locale:v.locale,state:'NOT_ATTEMPTED',reason:'GUIDE_WRITE_NOT_DISPATCHED'};
   const state=v.state==='NOT_ATTEMPTED'&&sent?'RECONCILIATION_REQUIRED':v.state;
   return {locale:v.locale,state,...(v.reason?{reason:v.reason}:{})};
  });
  if(r.status!=='VERIFIED')return {status:attempted?'RECONCILIATION_REQUIRED':'STOPPED',scope:scope.operation,results,attempted,activationAuthorized:false};
  need(results.length===2&&results.every(x=>x.state==='PUBLISHED_FIRST')&&attempted===4&&created.size===2&&snapshots.size===2&&r.completedAssets.length===0);
  await assertFreshAuthority();
  for(const v of r.variants)requireCoverEvidence(v.featureImage,cover);
  return {status:'PUBLICATION_VERIFIED_LOCALE_PAIR_REFRESH_PENDING',scope:scope.operation,results:r.variants.map(v=>({locale:v.locale,state:v.state,featureImage:v.featureImage})),guide:2,existingTouched:0,uploads:0,attempted,localePairRefreshRequired:true,activationAuthorized:false};
 }catch{return {status:attempted?'RECONCILIATION_REQUIRED':'STOPPED',scope:scope.operation,results,attempted,activationAuthorized:false};}
}
