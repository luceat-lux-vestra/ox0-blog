// Pure planning/verification of a scoped owner-approved editorial SEO receipt. No transport or writes.
import {createHash} from 'node:crypto';
export const FIELDS=Object.freeze(['meta_title','meta_description','og_title','og_description','twitter_title','twitter_description']);
const ANCILLARY=Object.freeze(['og_image','twitter_image','canonical_url']);
const INDEX=Object.freeze({meta_title:'documentTitle',meta_description:'metaDescription',og_title:'ogTitle',og_description:'ogDescription',twitter_title:'twitterTitle',twitter_description:'twitterDescription'});
const OWN=(o,k)=>Object.hasOwn(o,k);const fail=message=>{throw new Error(message);};
const str=v=>typeof v==='string';const nonblank=v=>str(v)&&v.trim().length>0;
const normalized=v=>(v||'').trim()||null;const unset=v=>v===null||v==='';
const same=(a,b)=>Object.keys(INDEX).every(f=>a[INDEX[f]]===b[INDEX[f]]);
const hash=x=>createHash('sha256').update(JSON.stringify(x),'utf8').digest('hex');
function fields(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||!nonblank(raw.title)||!nonblank(raw.custom_excerpt))fail('typed title and nonempty deck required for this exact editorial scope');
 for(const f of [...FIELDS,...ANCILLARY])if(!OWN(raw,f)||!(raw[f]===null||str(raw[f])))fail('missing or invalid explicit SEO field receipt: '+f);
 return Object.fromEntries([...FIELDS,...ANCILLARY].map(f=>[f,raw[f]]));
}
// Ghost v6.45.0 actual post-context title and description helpers. Nonempty
// decks in this named 16-variant scope avoid generated/site-excerpt fallback.
export function deriveEffectiveSeo(raw){
 const f=fields(raw);return {
  documentTitle:normalized(f.meta_title||raw.title),metaDescription:normalized(f.meta_description||raw.custom_excerpt),
  ogTitle:normalized(f.og_title||f.meta_title||raw.title),ogDescription:normalized(f.og_description||raw.custom_excerpt||f.meta_description),
  twitterTitle:normalized(f.twitter_title||f.meta_title||raw.title),twitterDescription:normalized(f.twitter_description||raw.custom_excerpt||f.meta_description)
 };
}
const rawDigest=raw=>{const f=fields(raw);return hash(['editorial-seo-raw-v1',raw.title,raw.custom_excerpt,...[...FIELDS,...ANCILLARY].map(k=>f[k])]);};
const HEX40=/^[a-f0-9]{40}$/,HEX64=/^[a-f0-9]{64}$/;
function checkedScope(scope){
 const keys=['articleId','variantId','locale','slug','publicUrl','bindingSHA256','priorSourceSha','candidateSourceSha'];
 if(!scope||Object.keys(scope).length!==keys.length||keys.some(k=>!OWN(scope,k)||!nonblank(scope[k]))||!['ko-KR','en'].includes(scope.locale)||!HEX40.test(scope.priorSourceSha)||!HEX40.test(scope.candidateSourceSha)||scope.priorSourceSha===scope.candidateSourceSha||!HEX64.test(scope.bindingSHA256))fail('exact binding and two source revisions required');
 let u;try{u=new URL(scope.publicUrl);}catch{fail('invalid bound public URL');}
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash||u.href!==scope.publicUrl||u.pathname!=='/'+scope.slug+'/')fail('invalid bound public URL');
 return Object.freeze(Object.fromEntries(keys.map(k=>[k,scope[k]])));
}
function planHash(p){return hash(['editorial-seo-plan-v1',checkedScope(p.scope),p.beforeRawSHA256,p.afterRawSHA256,checkedPublic(p.beforePublic),FIELDS.filter(f=>OWN(p.patch,f)).map(f=>[f,p.patch[f]])]);}
function verifyPlan(p){
 if(!p||!HEX64.test(p.beforeRawSHA256)||!HEX64.test(p.afterRawSHA256)||!p.patch||Object.keys(p.patch).some(f=>!OWN(INDEX,f)||p.patch[f]!==p.beforePublic[INDEX[f]]||!nonblank(p.patch[f])||p.patch[f].length>fieldLimit(f))||p.planSHA256!==planHash(p))fail('SEO plan integrity invalid');
}
function checkedPublic(before){
 if(!before||typeof before!=='object'||Array.isArray(before)||Object.keys(before).length!==6||Object.values(INDEX).some(k=>!OWN(before,k)||!nonblank(before[k])))fail('complete six effective public metadata values required');
 return Object.fromEntries(FIELDS.map(f=>[INDEX[f],before[INDEX[f]]]));
}
const fieldLimit=f=>f.endsWith('_title')?300:500;
function candidates(raw,before){return FIELDS.filter(f=>unset(raw[f])&&str(before[INDEX[f]])&&before[INDEX[f]].length<=fieldLimit(f));}
export function planSeoPreservation({scope,raw,sourceOld,desired,beforePublic}){
 const bound=checkedScope(scope);
 if(!sourceOld||!desired||!nonblank(sourceOld.title)||!nonblank(sourceOld.deck)||!nonblank(desired.title)||!nonblank(desired.deck))fail('exact source headline/deck before and after required');
 fields(raw);if(raw.title!==sourceOld.title||raw.custom_excerpt!==sourceOld.deck)fail('existing source title/deck mismatch; do not adopt current admin metadata');
 const before=checkedPublic(beforePublic);if(!same(deriveEffectiveSeo(raw),before))fail('explicit/default SEO receipt differs from public effective baseline');
 const candidate={...raw,title:desired.title,custom_excerpt:desired.deck};const writable=candidates(raw,before);let best=null;
 // Exhaustive tiny search proves minimal count under unchanged-explicit-field
 // and Ghost precedence constraints. A pin's value is previously public only.
 for(let bits=0;bits<(1<<writable.length);bits++){
  const patch={};for(let i=0;i<writable.length;i++)if(bits&(1<<i))patch[writable[i]]=before[INDEX[writable[i]]];
  if(best&&Object.keys(patch).length>=Object.keys(best).length)continue;
  if(same(deriveEffectiveSeo({...candidate,...patch}),before))best=patch;
 }
 if(best===null)fail('cannot preserve effective SEO without altering existing explicit values or exceeding field limit');
 const after={...candidate,...best};for(const f of [...FIELDS,...ANCILLARY])if(!unset(raw[f])&&after[f]!==raw[f])fail('explicit field changed');
 const result={version:1,scope:bound,beforeRawSHA256:rawDigest(raw),afterRawSHA256:rawDigest(after),beforePublic:Object.freeze(before),patch:Object.freeze(best),explicitPinsRequireOwnerApproval:Object.keys(best).length>0,titleChanged:sourceOld.title!==desired.title,deckChanged:sourceOld.deck!==desired.deck,structuredDescriptionMayChange:sourceOld.deck!==desired.deck};
 return Object.freeze({...result,planSHA256:planHash(result)});
}
export function requireReviewedSeoPatch(plan,approvedPlanSHA256){
 verifyPlan(plan);
 if(Object.keys(plan.patch).length>0&&approvedPlanSHA256!==plan.planSHA256)fail('explicit SEO fallback pins not owner-approved for exact plan');
 return {...plan.patch};
}
export function verifyAdminSeoSnapshot(raw,plan,phase){
 verifyPlan(plan);
 const expected=phase==='before'?plan.beforeRawSHA256:phase==='after'?plan.afterRawSHA256:null;
 if(!expected||rawDigest(raw)!==expected||!same(deriveEffectiveSeo(raw),plan.beforePublic))fail('exact raw/effective SEO snapshot changed');
 return true;
}
