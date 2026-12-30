import { createHtmlCardLexical } from './lexical.mjs';
import { verifiedKnownCoverUrl } from './published-cover-provenance.mjs';
import {isPreparedFirstPngCover,isFirstPngPlan,verifiedFirstPngCoverUrl} from './published-first-cover.mjs';
import {requiresEditorialSeo,assertEditorialSeoTargets,approvedEditorialSeoPatch,assertEditorialSeoAdmin,assertEditorialSeoPublic} from './editorial-seo-guard.mjs';
import { assertDesiredSlugAvailable, assertMutationApplied } from './publish-guards.mjs';
import {editorialKickerContract,requireEditorialKickerProof,verifyEditorialKicker,editorialWirePayload,assertAttachedEditorialKicker} from './editorial-kicker.mjs';

const LANGUAGE_TAGS = new Map([['ko-KR', '#blog-list-ko'], ['en', '#blog-list-en']]);
const HEX_ID = /^[a-f0-9]{24}$/;
const STATUS = new Set(['draft','published']);
const PUBLIC_TIMESTAMP = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?(?:Z|[+-]\d{2}:\d{2})$/;
function publishedInstant(value) {
  const fields = typeof value === 'string' ? PUBLIC_TIMESTAMP.exec(value) : null;
  if (!fields) return Number.NaN;
  // Reject a silently normalized calendar date, while supporting Ghost's Z or offset notation.
  const wall = fields[1] + '.' + (fields[2] ?? '').padEnd(3, '0') + 'Z';
  const parsedWall = new Date(wall);
  if (!Number.isFinite(parsedWall.getTime()) || parsedWall.toISOString() !== wall) return Number.NaN;
  return Date.parse(value);
}
export function validPublishedIdentity(binding) {
  const url = binding?.publicUrl;
  if (typeof url !== 'string' || /[?#]/.test(url) || !Number.isFinite(publishedInstant(binding.publishedAt))) {
    return false;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname !== '' && parsed.href === url
      && !parsed.username && !parsed.password && parsed.pathname !== '/';
  } catch {
    return false;
  }
}
class ProjectionStop extends Error {
  constructor(reason){ super(reason); this.reason = reason; }
}
const refuse = (reason) => { throw new ProjectionStop(reason); };
function tagNames(tags) { return (tags ?? []).map(t => typeof t === 'string' ? t : t?.name); }

export function desiredPublishedPayload(prepared, options = {}) {
  if (arguments.length>2) refuse('PUBLICATION_PROOF_OPTIONS_INVALID');
  // The already-completed one-time engines use a positional null or an
  // authentic known-cover proof. Preserve those original payload calls, not
  // replay authority: arbitrary positional objects and extra arguments fail.
  if(options===null)options={};
  if (!options || typeof options !== 'object' || Array.isArray(options)) refuse('PUBLICATION_PROOF_OPTIONS_INVALID');
  if (Object.keys(options).some(k=>!['coverProof','firstCover','kicker'].includes(k))) {
    try { verifiedKnownCoverUrl(prepared,options); }
    catch { refuse('PUBLICATION_PROOF_OPTIONS_INVALID'); }
    options={coverProof:options};
  }
  const {coverProof=null,firstCover=null,kicker=null}=options;
  const p = prepared.projection;
  const language = LANGUAGE_TAGS.get(prepared.variant.locale);
  if (!language || p.visibility !== 'public') refuse('PUBLIC_LOCALE_REQUIRED');
  // Local covers are never uploaded by this path. A known unchanged source
  // may use only the verified prior public cover URL.
  let featureImage = p.featureImage ?? null;
  const pendingFirstCover=firstCover!=null;
  if(pendingFirstCover){
    if(coverProof||!isPreparedFirstPngCover(prepared,firstCover))refuse('FIRST_LOCAL_COVER_PLAN_INVALID');
  }else if (featureImage && !/^https:\/\//.test(featureImage)) {
    try { featureImage = verifiedKnownCoverUrl(prepared, coverProof); }
    catch { refuse('LOCAL_FEATURE_IMAGE_REQUIRES_PROVENANCE'); }
  }
  let spec;
  try { spec=editorialKickerContract(prepared); }
  catch { refuse('SUBJECT_TAGS_MUST_BE_PUBLIC'); }
  try { requireEditorialKickerProof(spec,kicker); }
  catch { refuse('EDITORIAL_KICKER_NOT_QUALIFIED'); }
  return {
    title: p.title, slug: p.slug, lexical: createHtmlCardLexical(prepared.compiledDocument.htmlFragment),
    custom_excerpt: p.excerpt ?? null, tags: [...p.tags, language], ...(pendingFirstCover?{}:{feature_image:featureImage}),
    feature_image_alt: p.featureImageAlt ?? null, featured: p.featured, visibility: 'public',
    canonical_url: p.canonicalUrl ?? null, status: 'published'
  };
}

function exact(post, payload, kicker = null) {
  try { assertMutationApplied(post, payload); assertAttachedEditorialKicker(post,payload,kicker); return true; } catch { return false; }
}
function requireSeoAdmin(seoGuard,post,phase){try{assertEditorialSeoAdmin(seoGuard,post,phase);}catch{refuse('EDITORIAL_SEO_ADMIN_NOT_VERIFIED');}}
async function requireSeoPublic(seoGuard,phase){try{await assertEditorialSeoPublic(seoGuard,phase);}catch{refuse('EDITORIAL_SEO_PUBLIC_NOT_VERIFIED');}}
async function requireLiveKicker(client,kicker) {
  try { await verifyEditorialKicker(client,kicker); }
  catch { refuse('EDITORIAL_KICKER_AUTHORITY_NOT_VERIFIED'); }
}
function requirePost(post, id, status) {
  if (!STATUS.has(status) || !HEX_ID.test(post?.id ?? '') || (id && post.id !== id) ||
      post.status !== status || post.visibility !== 'public' || !post.updated_at) refuse('GHOST_ID_OR_VERSION_INVALID');
  if (status === 'published' &&
      !validPublishedIdentity({ publicUrl:post.url, publishedAt:post.published_at })) {
    refuse('PUBLISHED_URL_OR_DATE_INVALID');
  }
}
function samePublication(a, b) {
  return a.id === b.id && a.url === b.url && publishedInstant(a.published_at) === publishedInstant(b.published_at);
}
async function requireSlug(client, desired, owner) {
  try { await assertDesiredSlugAvailable(client, desired, owner); }
  catch { refuse('SLUG_OWNERSHIP_OR_COLLISION'); }
}

export async function inspectPublishedLocale({ client, desired, prior, binding, locale, authorizedFirst, kicker = null, priorKicker = null, firstCover = null, seoGuard = null }) {
  if(requiresEditorialSeo({prior,desired,kicker,priorKicker})&&!seoGuard)refuse('EDITORIAL_SEO_AUTHORIZATION_REQUIRED');
  if(seoGuard&&!requiresEditorialSeo({prior,desired,kicker,priorKicker}))refuse('EDITORIAL_SEO_AUTHORIZATION_SCOPE_INVALID');
  try{
    const approved=assertEditorialSeoTargets(seoGuard,{prior,desired,kicker,priorKicker,binding,locale});
    if(approved)({prior,desired,kicker,priorKicker,binding,locale}=approved);
  }catch{refuse('EDITORIAL_SEO_AUTHORIZATION_SCOPE_INVALID');}
  try { editorialWirePayload(desired,kicker); if (prior) editorialWirePayload(prior,priorKicker); }
  catch { refuse('EDITORIAL_KICKER_AUTHORITY_NOT_VERIFIED'); }
  await requireLiveKicker(client,kicker);
  if (!binding) {
    if (!authorizedFirst || prior != null) refuse('KNOWN_PUBLIC_BINDING_REQUIRED');
    await requireSlug(client, desired.slug, null);
    if(firstCover&&(!isFirstPngPlan(firstCover)||Object.hasOwn(desired,'feature_image')))refuse('FIRST_LOCAL_COVER_PLAN_INVALID');
    return { operation:'first', desired, prior:null, observed:null, kicker, priorKicker:null, firstCover };
  }
  if(firstCover)refuse('FIRST_LOCAL_COVER_PLAN_INVALID');
  if (!HEX_ID.test(binding.ghostPostId) || !prior || !validPublishedIdentity(binding)) {
    refuse('KNOWN_PUBLIC_BASELINE_REQUIRED');
  }
  if (prior.slug !== desired.slug) refuse('PUBLIC_URL_CHANGE_REQUIRES_SEPARATE_REVIEW');
  const observed = await client.getPostById(binding.ghostPostId);
  requirePost(observed, binding.ghostPostId, 'published');
  if (observed.url !== binding.publicUrl || publishedInstant(observed.published_at) !== publishedInstant(binding.publishedAt)) {
    refuse('PUBLIC_URL_OR_DATE_BASELINE_MISMATCH');
  }
  await requireSlug(client, desired.slug, observed);
  if (exact(observed, desired, kicker)) {
    requireSeoAdmin(seoGuard,observed,'after');await requireSeoPublic(seoGuard,'after');
    return { operation:'noop', desired, prior, observed, kicker, priorKicker, seoGuard, locale };
  }
  if (!exact(observed, prior, priorKicker)) refuse('MANUAL_DRIFT_OR_BASELINE_MISMATCH');
  requireSeoAdmin(seoGuard,observed,'before');await requireSeoPublic(seoGuard,'before');
  const preserveFeatureImage = Boolean(binding.featureImage) && prior.feature_image === desired.feature_image;
  return { operation:'revision', desired, prior, observed, preserveFeatureImage, kicker, priorKicker, seoGuard, locale };
}

async function verifyPublishedReadback(client, expected, desired, mismatchReason, kicker = null, seoGuard = null) {
  await requireLiveKicker(client,kicker);
  const result = await client.getPostById(expected.id);
  requirePost(result, expected.id, 'published');
  if (!samePublication(expected, result) || result.updated_at !== expected.updated_at
     || !exact(result, desired, kicker)) refuse(mismatchReason);
  requireSeoAdmin(seoGuard,result,'after');await requireSeoPublic(seoGuard,'after');
  await requireSlug(client, desired.slug, result);
  return result;
}
async function verifyPublished(client, changed, desired, priorIdentity, kicker = null, seoGuard = null) {
  requirePost(changed, priorIdentity?.id, 'published');
  if (priorIdentity && !samePublication(priorIdentity, changed)) refuse('PUBLIC_ID_URL_DATE_CHANGED');
  if (!exact(changed, desired, kicker)) refuse('POST_WRITE_ACK_PAYLOAD_MISMATCH');
  requireSeoAdmin(seoGuard,changed,'after');
  return verifyPublishedReadback(client, changed, desired, 'POST_WRITE_READBACK_MISMATCH',kicker,seoGuard);
}
async function requireCurrentAuthority(assertFreshAuthority) {
  try { await assertFreshAuthority(); }
  catch { refuse('PROTECTED_MAIN_NOT_VERIFIED'); }
}
async function requireAssetReadback(verifyAssets,index,reason='FINAL_ASSET_READBACK_NOT_VERIFIED') {
  try { await verifyAssets(index); }
  catch { refuse(reason); }
}
async function requireFirstCoverBodyReadback(reverifyBodyAssets) {
  try{await reverifyBodyAssets();}catch{refuse('PRE_WRITE_ASSET_READBACK_NOT_VERIFIED');}
}
async function requireCoverReadback(coverOperations,receipt,reason) {
  if(!receipt)return;
  try{await coverOperations.verify(receipt);}catch{refuse(reason);}
}
async function publishFirst(client, plan, assertFreshAuthority, markWriteAttempted, coverOperations, reverifyBodyAssets) {
  await requireSlug(client, plan.desired.slug, null);
  await requireLiveKicker(client,plan.kicker);
  await requireCurrentAuthority(assertFreshAuthority);
  let desired=plan.desired,firstCoverReceipt=null;
  if(plan.firstCover){
    if(!coverOperations?.upload||!coverOperations?.verify)refuse('FIRST_LOCAL_COVER_PLAN_INVALID');
    try {
      firstCoverReceipt=await coverOperations.upload(plan.firstCover,markWriteAttempted,plan.kicker);
      desired={...desired,feature_image:verifiedFirstPngCoverUrl(plan.firstCover,firstCoverReceipt)};
    }catch{refuse('FIRST_COVER_UPLOAD_NOT_VERIFIED');}
    await requireFirstCoverBodyReadback(reverifyBodyAssets);
    await requireSlug(client,desired.slug,null);
    await requireCoverReadback(coverOperations,firstCoverReceipt,'FIRST_COVER_DELIVERY_CHANGED_BEFORE_DRAFT');
    await requireLiveKicker(client,plan.kicker);
    await requireCurrentAuthority(assertFreshAuthority);
  }
  let acknowledged;
  const draft=editorialWirePayload({...desired,status:'draft'},plan.kicker);
  markWriteAttempted();
  try { acknowledged = await client.createPost(draft); }
  catch { refuse('FIRST_CREATE_OUTCOME_UNKNOWN'); }
  requirePost(acknowledged, null, 'draft');
  if (!exact(acknowledged, { ...desired, status:'draft' },plan.kicker)) refuse('DRAFT_CREATE_ACK_MISMATCH_NO_PROMOTION');
  const staged = await client.getPostById(acknowledged.id);
  requirePost(staged, acknowledged.id, 'draft');
  if (staged.updated_at !== acknowledged.updated_at || !exact(staged, { ...desired, status:'draft' },plan.kicker)) {
    refuse('STAGED_DRAFT_CHANGED_NO_PROMOTION');
  }
  await requireSlug(client, desired.slug, staged);
  if(firstCoverReceipt)await requireFirstCoverBodyReadback(reverifyBodyAssets);
  await requireCoverReadback(coverOperations,firstCoverReceipt,'FIRST_COVER_DELIVERY_CHANGED_BEFORE_PROMOTION');
  await requireLiveKicker(client,plan.kicker);
  await requireCurrentAuthority(assertFreshAuthority);
  let promoted;
  try { promoted = await client.updatePost(staged.id, { status:'published', updated_at:staged.updated_at }); }
  catch { refuse('FIRST_PROMOTION_OUTCOME_OR_CONFLICT'); }
  requirePost(promoted, staged.id, 'published');
  const observed = await verifyPublished(client, promoted, desired, null,plan.kicker);
  await requireCoverReadback(coverOperations,firstCoverReceipt,'FIRST_COVER_DELIVERY_CHANGED_AFTER_PROMOTION');
  return { state:'PUBLISHED_FIRST', observed, desired, firstCoverReceipt };
}
async function publishKnown(client, plan, assertFreshAuthority, markWriteAttempted) {
  await requireSlug(client, plan.desired.slug, plan.observed);
  const fresh = await client.getPostById(plan.observed.id);
  requirePost(fresh, plan.observed.id, 'published');
  if (!samePublication(plan.observed,fresh) || plan.observed.updated_at !== fresh.updated_at) refuse('PRE_WRITE_VERSION_CHANGED');
  const noop=plan.operation==='noop'&&exact(fresh,plan.desired,plan.kicker);
  if(plan.seoGuard){
    if(!noop&&!exact(fresh,plan.prior,plan.priorKicker))refuse('MANUAL_DRIFT_OR_BASELINE_MISMATCH');
    const phase=noop?'after':'before';requireSeoAdmin(plan.seoGuard,fresh,phase);await requireSeoPublic(plan.seoGuard,phase);
  }
  await requireLiveKicker(client,plan.kicker);
  await requireCurrentAuthority(assertFreshAuthority);
  if (noop) return { state:'ALREADY_MATCHING', observed:fresh };
  if(!exact(fresh,plan.prior,plan.priorKicker))refuse('MANUAL_DRIFT_OR_BASELINE_MISMATCH');
  let changed;
  // Editorial-only CAS: submit content and approved new SEO pins, never
  // retransmit unchanged ancillary fields (especially raw null/empty canonical).
  // Both acknowledgement and subsequent Admin readback still verify them.
  const {title,lexical,custom_excerpt,tags}=plan.desired;
  const revision=plan.seoGuard?{title,lexical,custom_excerpt,tags}:plan.desired;
  const payload=editorialWirePayload({...revision,...approvedEditorialSeoPatch(plan.seoGuard),updated_at:fresh.updated_at},plan.kicker);
  markWriteAttempted();
  // Known verified local covers stay exactly where they are: do not even
  // submit the unchanged image URL in the revision mutation. Readback still
  // verifies the complete desired projection, including the cover.
  if (plan.preserveFeatureImage) delete payload.feature_image;
  try { changed = await client.updatePost(fresh.id, payload); }
  catch { refuse('REVISION_OUTCOME_OR_CONFLICT'); }
  const observed = await verifyPublished(client, changed, plan.desired, plan.observed,plan.kicker,plan.seoGuard);
  return { state:'PUBLISHED_REVISION', observed };
}

export async function publishPreparedLocales({
 client, locales, planningOnly, assertFreshAuthority, prepareAssets = async () => {},
 verifyBeforeLocaleAssets = async () => {}, verifyFinalAssets = async () => {}, coverOperations = null, verifyEditorialReleaseLocale = null
}) {
  if (!Array.isArray(locales)||locales.length===0||new Set(locales.map(v=>v.locale)).size!==locales.length) refuse('LOCALE_SET_INVALID');
  if (new Set(locales.map(v=>v.desired.slug)).size!==locales.length) refuse('DUPLICATE_SLUG');
  const plans=[];
  // Guard every locale before even the first asset-side effect.
  for (const v of locales) plans.push(await inspectPublishedLocale({ client, ...v }));
  if (planningOnly) return {status:'PLANNED',variants:plans.map((p,i)=>({locale:p.locale??locales[i].locale,operation:p.operation,...(p.firstCover?{featureImage:p.firstCover}:{})}))};
  await assertFreshAuthority();
  await prepareAssets();
  const variants=[];
  const successful=[];
  let stopped=false;
  let requiresReconciliation=false;
  for (const [i,p] of plans.entries()) {
    const locale=p.locale??locales[i].locale;
    if (stopped) { variants.push({ locale,state:'NOT_ATTEMPTED' }); continue; }
    let writeAttempted=false;
    let publicationObserved=false;
    const markWriteAttempted=()=>{writeAttempted=true;};
    try {
      // Shared preparation can become stale between locales. Confirm this
      // locale's delivery again before its own protected publication path.
      await requireAssetReadback(verifyBeforeLocaleAssets,i,'PRE_WRITE_ASSET_READBACK_NOT_VERIFIED');
      const publish=p.operation==='first' ? publishFirst : publishKnown;
      const {state,observed,desired=p.desired,firstCoverReceipt=null}=await publish(client,p,assertFreshAuthority,markWriteAttempted,coverOperations,()=>verifyBeforeLocaleAssets(i));
      publicationObserved=true;
      // Finish this locale's resource evidence before any sibling proceeds.
      // Recheck again after sibling operations to detect later drift.
      await requireAssetReadback(verifyFinalAssets,i);
      await requireCoverReadback(coverOperations,firstCoverReceipt,'FINAL_ASSET_READBACK_NOT_VERIFIED');
      if(p.seoGuard)await verifyPublishedReadback(client,observed,desired,'EDITORIAL_SEO_FINAL_READBACK_NOT_VERIFIED',p.kicker,p.seoGuard);
      else await requireLiveKicker(client,p.kicker);
      if(verifyEditorialReleaseLocale)await verifyEditorialReleaseLocale({index:i,observed,desired,kicker:p.kicker,firstCoverReceipt,phase:'locale'});
      variants.push({locale,state,...(firstCoverReceipt?{featureImage:firstCoverReceipt}:{})});
      successful.push({index:i,observed,desired,kicker:p.kicker,firstCoverReceipt,seoGuard:p.seoGuard});
    } catch(error) {
      // A failed check before dispatch did not write to this locale in Ghost.
      // Once a mutation was sent, report reconciliation even if a later
      // authority check fails (e.g. an unpublished first draft now exists).
      // An observed already-matching public record also needs reconciliation
      // when its resource evidence fails, even though no mutation was sent.
      const needsReconciliation=writeAttempted||publicationObserved;
      const reason=error instanceof ProjectionStop ? error.reason : (needsReconciliation?'RESPONSE_NOT_VERIFIED':'PRE_WRITE_CHECK_FAILED');
      variants.push({locale,state:needsReconciliation?'RECONCILIATION_REQUIRED':'NOT_ATTEMPTED',reason});
      requiresReconciliation=needsReconciliation;
      stopped=true;
    }
  }
  // A locale may change while a sibling is processed (even when that
  // sibling stops). Reconfirm all successful observations before reporting
  // the aggregate outcome; these final reads never attempt another write.
  for (const {index,observed,desired,kicker,firstCoverReceipt,seoGuard} of successful) {
    try {
      await verifyPublishedReadback(client, observed, desired, 'FINAL_READBACK_MISMATCH',kicker,seoGuard);
      await requireAssetReadback(verifyFinalAssets,index);
      await requireCoverReadback(coverOperations,firstCoverReceipt,'FINAL_ASSET_READBACK_NOT_VERIFIED');
      if(seoGuard)await verifyPublishedReadback(client,observed,desired,'EDITORIAL_SEO_FINAL_READBACK_NOT_VERIFIED',kicker,seoGuard);
      else await requireLiveKicker(client,kicker);
      if(verifyEditorialReleaseLocale)await verifyEditorialReleaseLocale({index,observed:await client.getPostById(observed.id),desired,kicker,firstCoverReceipt,phase:'aggregate'});
    } catch (error) {
      const reason=error instanceof ProjectionStop ? error.reason : 'FINAL_READBACK_NOT_VERIFIED';
      variants[index]={locale:plans[index].locale??locales[index].locale,state:'RECONCILIATION_REQUIRED',reason};
      requiresReconciliation=true;
    }
  }
  return {status:requiresReconciliation?'RECONCILIATION_REQUIRED':stopped?'STOPPED':'VERIFIED',variants};
}
