// Exact reviewed source-side Article contracts, not Ghost IDs or tag provisioning.
const CONTRACTS = new Map([
  ["muse-glimmer-1-5-30b-livecodebench-pilot-ko", "ko-KR", "muse-glimmer-1-5-30b-livecodebench-pilot", "#editorial-kicker-local-llm-benchmark-pilot", "LOCAL LLM BENCHMARK · PILOT"],
  ["muse-glimmer-1-5-30b-livecodebench-pilot-en", "en", "muse-glimmer-1-5-30b-livecodebench-pilot-en", "#editorial-kicker-local-llm-benchmark-pilot", "LOCAL LLM BENCHMARK · PILOT"],
  ["muse-glimmer-1-5-sol-hard-coding-deathmatch-ko", "ko-KR", "muse-glimmer-1-5-sol-hard-coding-deathmatch", "#editorial-kicker-local-llm-benchmark-hard-10", "LOCAL LLM BENCHMARK · HARD 10"],
  ["muse-glimmer-1-5-sol-hard-coding-deathmatch-en", "en", "muse-glimmer-1-5-sol-hard-coding-deathmatch-en", "#editorial-kicker-local-llm-benchmark-hard-10", "LOCAL LLM BENCHMARK · HARD 10"],
  ["local-llm-benchmark-bonus-2-rust-batch-design-ko", "ko-KR", "local-llm-benchmark-bonus-2-rust-batch-design", "#editorial-kicker-local-llm-benchmark-bonus-2", "LOCAL LLM BENCHMARK · BONUS 2"],
  ["local-llm-benchmark-bonus-2-rust-batch-design-en", "en", "local-llm-benchmark-bonus-2-rust-batch-design-en", "#editorial-kicker-local-llm-benchmark-bonus-2", "LOCAL LLM BENCHMARK · BONUS 2"],
  ["local-llm-benchmark-bonus-3-java-batch-design-ko", "ko-KR", "local-llm-benchmark-bonus-3-java-batch-design", "#editorial-kicker-local-llm-benchmark-bonus-3", "LOCAL LLM BENCHMARK · BONUS 3"],
  ["local-llm-benchmark-bonus-3-java-batch-design-en", "en", "local-llm-benchmark-bonus-3-java-batch-design-en", "#editorial-kicker-local-llm-benchmark-bonus-3", "LOCAL LLM BENCHMARK · BONUS 3"],
  ["local-llm-benchmark-bonus-4-rust-feedback-context7-ko", "ko-KR", "local-llm-benchmark-bonus-4-rust-feedback-context7", "#editorial-kicker-local-llm-benchmark-bonus-4", "LOCAL LLM BENCHMARK · BONUS 4"],
  ["local-llm-benchmark-bonus-4-rust-feedback-context7-en", "en", "local-llm-benchmark-bonus-4-rust-feedback-context7-en", "#editorial-kicker-local-llm-benchmark-bonus-4", "LOCAL LLM BENCHMARK · BONUS 4"],
  ["local-llm-benchmark-bonus-5-arkst-contract-feedback-ko", "ko-KR", "local-llm-benchmark-bonus-5-arkst-contract-feedback", "#editorial-kicker-local-llm-benchmark-bonus-5", "LOCAL LLM BENCHMARK · BONUS 5"],
  ["local-llm-benchmark-bonus-5-arkst-contract-feedback-en", "en", "local-llm-benchmark-bonus-5-arkst-contract-feedback-en", "#editorial-kicker-local-llm-benchmark-bonus-5", "LOCAL LLM BENCHMARK · BONUS 5"],
  ["review-bots-adversarial-readers-ko", "ko-KR", "review-bots-adversarial-readers", "#editorial-kicker-ai-assisted-engineering-code-review", "AI-ASSISTED ENGINEERING · CODE REVIEW"],
  ["review-bots-adversarial-readers-en", "en", "review-bots-adversarial-readers-en", "#editorial-kicker-ai-assisted-engineering-code-review", "AI-ASSISTED ENGINEERING · CODE REVIEW"],
  ["local-llm-benchmark-bonus-6-arkst-tool-evidence-ko", "ko-KR", "local-llm-benchmark-bonus-6-arkst-tool-evidence", "#editorial-kicker-local-llm-benchmark-bonus-6", "LOCAL LLM BENCHMARK · BONUS 6"],
  ["local-llm-benchmark-bonus-6-arkst-tool-evidence-en", "en", "local-llm-benchmark-bonus-6-arkst-tool-evidence-en", "#editorial-kicker-local-llm-benchmark-bonus-6", "LOCAL LLM BENCHMARK · BONUS 6"],
  ["local-llm-coding-agent-basic-operation-ko", "ko-KR", "local-llm-coding-agent-basic-operation", "#editorial-kicker-local-llm-practical-workflow", "LOCAL LLM · PRACTICAL WORKFLOW"],
  ["local-llm-coding-agent-basic-operation-en", "en", "local-llm-coding-agent-basic-operation-en", "#editorial-kicker-local-llm-practical-workflow", "LOCAL LLM · PRACTICAL WORKFLOW"],
].map(([variantId, locale, articleSlug, name, description]) => [variantId, Object.freeze({
  locale, articleSlug, name, slug: `hash-${name.slice(1)}`, description, visibility: 'internal'
})]));
const ID=/^[a-f0-9]{24}$/;
const refuse=()=>{throw new Error('editorial kicker not explicitly qualified');};

// The publisher owns language tags. Source subject tags remain public; only
// the one reviewed exact kicker, at the end of an actual subject list, is allowed.
export function editorialKickerContract(prepared) {
  const tags=prepared?.projection?.tags;
  if(!Array.isArray(tags)||tags.some(t=>typeof t!=='string')) throw new Error('SUBJECT_TAGS_MUST_BE_PUBLIC');
  const internal=tags.filter(t=>t.startsWith('#'));
  if(internal.length===0) return null;
  const spec=CONTRACTS.get(prepared.variant?.variantId);
  if(internal.length!==1||tags.length<2||tags.at(-1)!==internal[0]||!spec||
     spec.locale!==prepared.variant.locale||spec.articleSlug!==prepared.projection.slug||spec.name!==internal[0]) throw new Error('SUBJECT_TAGS_MUST_BE_PUBLIC');
  return spec;
}
export function sameKicker(a,b) {
  return a?.id===b?.id&&a?.name===b?.name&&a?.slug===b?.slug&&a?.description===b?.description&&a?.visibility===b?.visibility;
}
export function qualifyEditorialKicker(spec, observed) {
  if(!spec||!observed||!ID.test(observed.id??'')||observed.name!==spec.name||observed.slug!==spec.slug||
     observed.description!==spec.description||observed.visibility!==spec.visibility) refuse();
  return Object.freeze({id:observed.id,name:spec.name,slug:spec.slug,description:spec.description,visibility:spec.visibility});
}
export async function readEditorialKicker(client,spec) {
  if(spec==null) return null;
  return qualifyEditorialKicker(spec,await client.getEditorialKickerBySlug(spec.slug));
}
export async function verifyEditorialKicker(client,expected) {
  if(expected==null) return;
  if(!sameKicker(expected,await readEditorialKicker(client,expected))) refuse();
}
export async function qualifyEditorialLocaleSet(prepared,priorByVariant,client,seen) {
  // All source selections must be valid before any tag lookup or asset work.
  const requests=prepared.map(v=>{
    const variantId=v.variant.variantId;
    const spec=editorialKickerContract(v),old=priorByVariant.get(variantId);
    const priorSpec=old?editorialKickerContract(old):null;
    if(priorSpec&&(!spec||spec.name!==priorSpec.name)) refuse();
    return {variantId,spec,priorSpec};
  });
  if(new Set(requests.map(r=>r.variantId)).size!==requests.length) refuse();
  const selected=requests.filter(r=>r.spec);
  if(selected.length&&(selected.length!==requests.length||selected.some(r=>r.spec.name!==selected[0].spec.name))) refuse();
  const result=new Map();
  for(const {variantId,spec,priorSpec} of requests){
    const kicker=await readEditorialKicker(client,spec);
    if(kicker){
      const prior=seen.get(kicker.name);
      if(prior&&!sameKicker(prior,kicker)) refuse();
      seen.set(kicker.name,kicker);
    }
    result.set(variantId,{kicker,priorKicker:priorSpec?kicker:null});
  }
  return result;
}
export function requireEditorialKickerProof(spec,proof) {
  if(spec===null){if(proof!==null)refuse();return;}
  qualifyEditorialKicker(spec,proof);
}
function requireLogicalKicker(tags,kicker) {
  const editorial=tags.filter(t=>typeof t==='string'&&t.startsWith('#editorial-kicker-'));
  if(editorial.length!==(kicker?1:0)||(kicker&&editorial[0]!==kicker.name)) refuse();
}
// ID-only: no name/slug/description in the relation mutation. Never create or
// edit an editorial tag through an Article write. Readback verifies full tag identity.
export function editorialWirePayload(payload,kicker) {
  requireLogicalKicker(payload.tags,kicker);
  return kicker?{...payload,tags:payload.tags.map(t=>t===kicker.name?{id:kicker.id}:t)}:payload;
}
export function assertAttachedEditorialKicker(post,payload,kicker) {
  requireLogicalKicker(payload.tags,kicker);
  if(kicker){
    const attached=post.tags.filter(t=>t?.name===kicker.name);
    if(attached.length!==1||!sameKicker(kicker,attached[0])) refuse();
  }
}
