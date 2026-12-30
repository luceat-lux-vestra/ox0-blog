import test from 'node:test';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {execFileSync} from 'node:child_process';import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {runPublishedWorkflow} from '../src/published-workflow.mjs';import {prepareArticlePublicationSource} from '../src/article-planning.mjs';import {writePassingClaimProof} from './helpers/claim-proof-fixture.mjs';import {desiredPublishedPayload,publishPreparedLocales} from '../src/published-lifecycle.mjs';import {editorialKickerContract,qualifyEditorialKicker} from '../src/editorial-kicker.mjs';import {deriveEffectiveSeo} from '../src/editorial-seo-plan.mjs';import {editorialSeoApprovalDigest} from '../src/editorial-seo-guard.mjs';import {rawSeo,makeSeoFixture} from './helpers/editorial-seo-fixture.mjs';
const articleId='local-llm-benchmark-bonus-3-java-batch-design',tag={name:'#editorial-kicker-local-llm-benchmark-bonus-3',slug:'hash-editorial-kicker-local-llm-benchmark-bonus-3',description:'LOCAL LLM BENCHMARK · BONUS 3',visibility:'internal',id:'a'.repeat(24)};
const digest=v=>createHash('sha256').update(JSON.stringify(v),'utf8').digest('hex');const fields=Object.keys(rawSeo());
const clone=x=>structuredClone(x);
function prepared(locale,title,excerpt,addKicker){const suffix=locale==='en'?'-en':'';return {variant:{variantId:articleId+(locale==='en'?'-en':'-ko'),locale},projection:{title,slug:articleId+suffix,excerpt,tags:['Local LLM',...(addKicker?[tag.name]:[])],visibility:'public',featured:false},compiledDocument:{htmlFragment:'<p>Fixture original body.</p>'}};}
class Ghost {
 constructor(){this.posts=new Map();this.events=[];this.trace=[];this.authority=true;this.last='';this.afterWrite=null;this.publicOverride=null;this.publicReads=[];this.nextId=100;}
 async getPublicationSiteOrigin(){this.mark('origin');return 'https://example.invalid';}
 async createPost(p){assert.equal(this.last,'authority');const id=(++this.nextId).toString(16).padStart(24,'0');const next={...rawSeo(),...p,id,updated_at:'t0'};this.posts.set(id,next);this.events.push({id,p:clone(p)});this.mark('create');return clone(next);}
 mark(s){this.last=s;this.trace.push(s);}
 async getEditorialKickerBySlug(){this.mark('kicker');return clone(tag);}
 async getPostBySlug(slug){this.mark('slug');return clone([...this.posts.values()].find(p=>p.slug===slug)??null);}
 async getPageBySlug(){this.mark('page');return null;}
 async getPostById(id){this.mark('admin');return clone(this.posts.get(id)??null);}
 async assertMain(){this.mark('authority');if(!this.authority)throw Error('main moved');}
 async updatePost(id,p){assert.equal(this.last,'authority');assert(this.authority);this.events.push({id,p:clone(p)});this.mark('update');const old=this.posts.get(id);assert.equal(p.updated_at,old.updated_at);const promoting=old.status==='draft';const next={...old,...p,...(p.tags?{tags:p.tags.map(t=>typeof t==='string'?t:clone(tag))}:{}),updated_at:promoting?'t1':'t2',modified_at:promoting?'2026-12-22T13:45:00Z':'2026-12-23T13:45:00Z',...(promoting?{url:'https://example.invalid/'+old.slug+'/',published_at:'2026-12-21T13:45:00Z'}:{})};this.posts.set(id,next);this.afterWrite?.(next);return clone(next);}
 async verifyPublic(query,fallback){this.mark('public');this.publicReads.push(query.phase);const {scope}=query;const post=[...this.posts.values()].find(p=>p.url===scope.publicUrl);const tagNames=post.tags.map(t=>typeof t==='string'?t:t.name);const p={slug:post.slug,title:post.title,custom_excerpt:post.custom_excerpt,lexical:post.lexical,tags:tagNames};const projectionSHA256=digest(['editorial-expected-public-projection-v1',p.slug,p.title,p.custom_excerpt,p.lexical,p.tags]);const current={...fallback,headline:post.title,deck:post.custom_excerpt,kicker:post.tags.find(t=>typeof t==='object'&&t.name===tag.name)?.description??null,projectionSHA256,sourceProjectionVerified:projectionSHA256===query.expected.projectionSHA256,effective:deriveEffectiveSeo(post),schemaHeadline:deriveEffectiveSeo(post).documentTitle,schemaDescription:post.custom_excerpt,publicTags:tagNames.filter(t=>!t.startsWith('#')),publishedAt:post.published_at,modifiedAt:post.modified_at};return this.publicOverride?.(query,current)??current;}
}
function setup(g,locale='en',overrides={}){const p=prepared(locale,'New headline '+locale,'New deck '+locale,true),before=prepared(locale,'Previous headline '+locale,'Previous deck '+locale,false),kicker=qualifyEditorialKicker(editorialKickerContract(p),tag),desired=desiredPublishedPayload(p,{kicker}),prior=desiredPublishedPayload(before);const ghostPostId=(locale==='en'?'c':'d').repeat(24),publicUrl='https://example.invalid/'+p.projection.slug+'/',publishedAt='2026-12-21T13:45:00Z';const binding={articleId,variantId:p.variant.variantId,locale,ghostPostId,publicUrl,publishedAt};const raw={...prior,...rawSeo(),...overrides,id:ghostPostId,url:publicUrl,published_at:publishedAt,modified_at:'2026-12-22T13:45:00Z',updated_at:'t0'};g.posts.set(ghostPostId,raw);const readPublic=(q,f)=>g.verifyPublic(q,f);const fixture=makeSeoFixture({prior,desired,binding,kicker,raw,readPublic});return {p,prior,desired,binding,kicker,raw,fixture,locale,authorizedFirst:false};}
const v=(x,seoGuard)=>({locale:x.locale,prior:x.prior,desired:x.desired,binding:x.binding,authorizedFirst:false,kicker:x.kicker,seoGuard});const run=(g,locales,options={})=>publishPreparedLocales({client:g,locales,planningOnly:false,assertFreshAuthority:g.assertMain.bind(g),...options});
test('existing editorial conversion without actual Admin/owner guard cannot plan, prepare assets or write; Guide first-create is independent in existing tests',async()=>{const g=new Ghost(),x=setup(g);let assets=0;await assert.rejects(()=>run(g,[v(x,null)],{prepareAssets:async()=>assets++}),/EDITORIAL_SEO_AUTHORIZATION_REQUIRED/);await assert.rejects(()=>run(g,[v(x,null)],{planningOnly:true}),/EDITORIAL_SEO_AUTHORIZATION_REQUIRED/);assert.equal(assets,0);assert.equal(g.events.length,0);assert.throws(()=>x.fixture.create(null));});
test('Content representation, wrong approval source/digest, or missing explicit structured-description authorization rejects before any mutation',()=>{const g=new Ghost(),x=setup(g);for(const entry of [{...x.fixture.entry,adminReceiptKind:'PUBLIC_CONTENT_API_SEO_VERIFIED'},{...x.fixture.entry,approvedPlanSHA256:'wrong'},{...x.fixture.entry,ownerApprovalSHA256:'wrong'},{...x.fixture.entry,plan:{...x.fixture.plan,scope:{...x.fixture.plan.scope,candidateSourceSha:'3'.repeat(40)}}}])assert.throws(()=>x.fixture.create({...x.fixture.authority,entries:[entry]}));const noSchema={...x.fixture.entry,allowStructuredDescriptionChange:false};noSchema.ownerApprovalSHA256=editorialSeoApprovalDigest(noSchema);assert.throws(()=>x.fixture.create({...x.fixture.authority,entries:[noSchema]}));assert.deepEqual(g.events,[]);});
test('authorized minimal pins in same CAS preserve six effective fields and untouched explicit image/SEO values; last external read exact main',async()=>{const g=new Ghost(),x=setup(g,'en',{og_title:'Explicit social headline',og_image:'https://example.invalid/old-image.png'}),scope=x.fixture.create();const result=await run(g,[v(x,scope)]);assert.equal(result.status,'VERIFIED');assert.equal(g.events.length,1);const p=g.events[0].p;assert.deepEqual(Object.keys(p).filter(f=>fields.includes(f)).sort(),['meta_description','meta_title','og_description','twitter_description']);assert.equal(p.meta_title,x.prior.title);assert.equal(p.meta_description,x.prior.custom_excerpt);assert.equal(p.og_description,x.prior.custom_excerpt);assert.equal(p.twitter_description,x.prior.custom_excerpt);assert(!Object.hasOwn(p,'og_title'));assert(!Object.hasOwn(p,'og_image'));assert.equal(g.posts.get(x.binding.ghostPostId).og_title,'Explicit social headline');assert.equal(g.posts.get(x.binding.ghostPostId).og_image,'https://example.invalid/old-image.png');assert.deepEqual(deriveEffectiveSeo(g.posts.get(x.binding.ghostPostId)),x.fixture.plan.beforePublic);assert.equal(g.posts.get(x.binding.ghostPostId).custom_excerpt,x.desired.custom_excerpt);assert.deepEqual(g.trace.slice(g.trace.indexOf('update')-3,g.trace.indexOf('update')),['public','kicker','authority']);});
test('Admin field missing/explicit changed, or mismatched approved target title even with same scope, rejects prewrite',async()=>{
 for(const change of ['missing','explicit','target']){const g=new Ghost(),x=setup(g);const guard=x.fixture.create();if(change==='missing')delete g.posts.get(x.binding.ghostPostId).twitter_image;else if(change==='explicit')g.posts.get(x.binding.ghostPostId).meta_title='Independent edit';const y=change==='target'?{...x,desired:{...x.desired,title:'Other target'}}:x;await assert.rejects(()=>run(g,[v(y,guard)]),/EDITORIAL_SEO_ADMIN_NOT_VERIFIED|EDITORIAL_SEO_AUTHORIZATION_SCOPE_INVALID/);assert.equal(g.events.length,0);}
});
test('plan for a different desired raw title/deck cannot cause unapproved write even if matched source SHA and target guard',async()=>{const g=new Ghost(),x=setup(g);const different={...x.desired,title:'Different target approved by mock'};const f=makeSeoFixture({prior:x.prior,desired:different,binding:x.binding,kicker:x.kicker,raw:x.raw});const mismatched={...x.fixture.entry,plan:f.plan,approvedPlanSHA256:f.plan.planSHA256};mismatched.ownerApprovalSHA256=editorialSeoApprovalDigest(mismatched);const guard=x.fixture.create({...x.fixture.authority,entries:[mismatched]});await assert.rejects(()=>run(g,[v(x,guard)]),/EDITORIAL_SEO_ADMIN_NOT_VERIFIED/);assert.equal(g.events.length,0);});
test('public cache with stale old header despite preserved effective SEO, or a postwrite altered explicit field, cannot pass; next locale not attempted',async()=>{for(const mode of ['stale','explicit']){const g=new Ghost(),a=setup(g,'ko-KR'),b=setup(g,'en');if(mode==='stale')g.publicOverride=(q,r)=>q.phase==='after'?{...r,headline:a.prior.title}:r;else g.afterWrite=post=>{post.twitter_image='changed';};const result=await run(g,[v(a,a.fixture.create()),v(b,b.fixture.create())]);assert.equal(result.status,'RECONCILIATION_REQUIRED');assert.deepEqual(result.variants.map(v=>v.state),['RECONCILIATION_REQUIRED','NOT_ATTEMPTED']);assert.equal(g.events.length,1);}});
test('exact already-applied source and approved after-hash can no-op, stale after-raw or structured description mismatch cannot',async()=>{const g=new Ghost(),x=setup(g);const guard=x.fixture.create();assert.equal((await run(g,[v(x,guard)])).status,'VERIFIED');assert.equal(g.events.length,1);assert.equal((await run(g,[v(x,guard)])).variants[0].state,'ALREADY_MATCHING');assert.equal(g.events.length,1);g.publicOverride=(q,r)=>q.phase==='after'?{...r,schemaDescription:x.prior.custom_excerpt}:r;await assert.rejects(()=>run(g,[v(x,guard)]),/EDITORIAL_SEO_PUBLIC_NOT_VERIFIED/);assert.equal(g.events.length,1);});
test('authority changes during actual last SEO/kicker reads stop before CAS; no extra dispatch',async()=>{const g=new Ghost(),x=setup(g);let before=0;g.publicOverride=(q,r)=>{if(q.phase==='before'&&++before===2)g.authority=false;return r;};const result=await run(g,[v(x,x.fixture.create())]);assert.equal(result.status,'STOPPED');assert.equal(result.variants[0].reason,'PROTECTED_MAIN_NOT_VERIFIED');assert.equal(g.events.length,0);});

test('unchanged raw Admin but altered effective social image or leaked internal tag fails before any write',async()=>{
 for(const changed of [{ogImage:'https://example.invalid/wrong.png'},{publicTags:['Local LLM',tag.name]}]){const g=new Ghost(),x=setup(g);g.publicOverride=(q,r)=>({...r,...changed});await assert.rejects(()=>run(g,[v(x,x.fixture.create())]),/EDITORIAL_SEO_PUBLIC_NOT_VERIFIED/);assert.equal(g.events.length,0);}
});

test('hidden raw SEO drift during final asset check, even same effective public output, prevents sibling dispatch',async()=>{
 const g=new Ghost(),a=setup(g,'ko-KR'),b=setup(g,'en');let changed=false;
 const result=await run(g,[v(a,a.fixture.create()),v(b,b.fixture.create())],{verifyFinalAssets:async index=>{if(index===0&&!changed){changed=true;const post=g.posts.get(a.binding.ghostPostId);post.twitter_title=a.fixture.plan.beforePublic.twitterTitle;}}});
 assert(changed);assert.equal(result.status,'RECONCILIATION_REQUIRED');assert.deepEqual(result.variants.map(v=>v.state),['RECONCILIATION_REQUIRED','NOT_ATTEMPTED']);assert.equal(result.variants[0].reason,'EDITORIAL_SEO_ADMIN_NOT_VERIFIED');assert.equal(g.events.length,1);
});

const repo=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const git=(cwd,...a)=>execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','core.hooksPath=/dev/null',...a],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
test('actual Git-source workflow refuses missing adapter/approval, then exact synthetic owner-Admin receipt supports two scoped revisions and no-op readback',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'editorial-seo-workflow-'));try{
  git(root,'init','-q','-b','main');for(const d of ['posts','assets']){await mkdir(path.join(root,d));await writeFile(path.join(root,d,'.gitkeep'),'');}git(root,'add','.');git(root,'commit','-qm','empty prior');const genesis=git(root,'rev-parse','HEAD');
  const ref=`posts/${articleId}/article.json`,dir=path.dirname(path.join(root,ref)),manifestPath=path.join(root,ref);await mkdir(dir,{recursive:true});const manifest=JSON.parse(await readFile(path.join(repo,'posts/request-scope-bean-context-boundary/article.json'),'utf8'));manifest.articleId=articleId;for(const v of manifest.variants){const p=prepared(v.locale,'Old title '+v.locale,'Old deck '+v.locale,false);v.variantId=p.variant.variantId;v.slug=p.projection.slug;v.title=p.projection.title;v.excerpt=p.projection.excerpt;v.publication.tags=p.projection.tags;v.publication.featureImage=null;v.publication.featureImageAlt=null;v.publication.canonicalUrl=null;await writeFile(path.join(dir,v.source),'Fixture article body for '+v.locale+'.\n');}
  async function reviewed(){await writeFile(manifestPath,JSON.stringify(manifest)+'\n');const p=await writePassingClaimProof({repoRoot:root,manifestPath});manifest.translationCheckpoint.accepted=p.translationFingerprints;manifest.readiness.checkpoint.sourceFingerprint=p.articleSourceFingerprint;manifest.readiness.checkpoint.claimProofFingerprint=p.fingerprint;await writeFile(manifestPath,JSON.stringify(manifest)+'\n');}
  await reviewed();git(root,'add','.');git(root,'commit','-qm','reviewed first old Article');const original=git(root,'rev-parse','HEAD');const g=new Ghost(),common={repoRoot:root,repository:'fixture/ox0',client:g,hostRuntime:{},planningOnly:false,assertFreshAuthority:g.assertMain.bind(g)};
  assert.equal((await runPublishedWorkflow({...common,context:{sourceSha:original,manifestRef:ref},priorSha:genesis,authorizedFirst:true})).status,'VERIFIED');assert.equal(g.posts.size,2);
  const bindings=manifest.variants.map(v=>{const p=[...g.posts.values()].find(x=>x.slug===v.slug);return {articleId,variantId:v.variantId,locale:v.locale,ghostPostId:p.id,publicUrl:p.url,publishedAt:p.published_at};});await writeFile(path.join(root,'published-bindings.json'),JSON.stringify({version:1,entries:bindings})+'\n');git(root,'add','published-bindings.json');git(root,'commit','-qm','reviewed public binding fixtures');const priorSha=git(root,'rev-parse','HEAD');
  const priorPrepared=await prepareArticlePublicationSource({manifestPath,repoRoot:root,action:'publish',client:g});const priorBy=new Map(priorPrepared.prepared.map(p=>[p.variant.variantId,desiredPublishedPayload(p)]));
  for(const v of manifest.variants){v.title='New title '+v.locale;v.excerpt='New deck '+v.locale;v.publication.tags.push(tag.name);}await reviewed();git(root,'add',ref,path.join(dir,'claim-proof.json'));git(root,'commit','-qm','reviewed title deck and kicker');const sourceSha=git(root,'rev-parse','HEAD');
  const nextPrepared=await prepareArticlePublicationSource({manifestPath,repoRoot:root,action:'publish',client:g});const fixtures=new Map();for(const p of nextPrepared.prepared){const kicker=qualifyEditorialKicker(editorialKickerContract(p),tag),binding=bindings.find(b=>b.variantId===p.variant.variantId),prior=priorBy.get(p.variant.variantId),desired=desiredPublishedPayload(p,{kicker});const raw=g.posts.get(binding.ghostPostId);fixtures.set(p.variant.variantId,makeSeoFixture({prior,desired,binding,kicker,raw,priorSourceSha:priorSha,candidateSourceSha:sourceSha}));}
  const options={...common,context:{sourceSha,manifestRef:ref},priorSha,authorizedFirst:false};const writes=g.events.length;
  await assert.rejects(()=>runPublishedWorkflow(options),/editorial SEO authority/);assert.equal(g.events.length,writes);
  const authority={kind:'verified-owner-editorial-seo-v1',entries:[...fixtures.values()].map(f=>f.entry),readPublic:q=>g.verifyPublic(q,fixtures.get(q.scope.variantId).defaultPublic(q))};
  const r=await runPublishedWorkflow({...options,editorialSeoAuthority:authority});assert.equal(r.status,'VERIFIED');assert.equal(g.events.length,writes+2);for(const b of bindings){const post=g.posts.get(b.ghostPostId),f=fixtures.get(b.variantId);assert.deepEqual(deriveEffectiveSeo(post),f.plan.beforePublic);assert.equal(post.meta_title,'Old title '+b.locale);assert.equal(post.custom_excerpt,'New deck '+b.locale);assert.deepEqual(g.events.findLast(e=>e.id===b.ghostPostId).p.tags[1],{id:tag.id});}
  const again=await runPublishedWorkflow({...options,editorialSeoAuthority:authority});assert.deepEqual(again.variants.map(v=>v.state),['ALREADY_MATCHING','ALREADY_MATCHING']);assert.equal(g.events.length,writes+2);
 }finally{await rm(root,{recursive:true,force:true});}
});

const unchangedManaged=['slug','feature_image','feature_image_alt','featured','visibility','status','canonical_url'];
test('editorial CAS omits all unchanged managed identity/cover fields, retaining explicit nonnull values exactly',async()=>{
 const g=new Ghost(),x=setup(g);
 const preserved={feature_image:'https://example.invalid/cover.png',feature_image_alt:'Old alt',featured:true,canonical_url:x.binding.publicUrl};
 Object.assign(x.prior,preserved);Object.assign(x.desired,preserved);Object.assign(x.raw,preserved);
 const approval=makeSeoFixture({prior:x.prior,desired:x.desired,binding:x.binding,kicker:x.kicker,raw:x.raw,readPublic:(q,f)=>g.verifyPublic(q,f)});
 assert.equal((await run(g,[v(x,approval.create())])).status,'VERIFIED');assert.equal(g.events.length,1);
 const post=g.posts.get(x.binding.ghostPostId);
 for(const k of unchangedManaged){assert(!Object.hasOwn(g.events[0].p,k),k);assert(Object.hasOwn(post,k));assert.equal(post[k],x.prior[k]);}
});

test('editorial owner approval is bound to exact full prior and desired managed targets, and never permits ancillary changes',async(t)=>{
 const retargets={feature_image:'https://example.invalid/unapproved.png',feature_image_alt:'Unapproved alt',featured:true,visibility:'members',status:'draft',canonical_url:'https://example.invalid/other/',slug:'other-slug',extra:'unapproved'};
 for(const [key,value] of Object.entries(retargets))await t.test(key,async()=>{
  const g=new Ghost(),x=setup(g),guard=x.fixture.create();
  for(const side of ['prior','desired']){
   const target={...x,[side]:{...x[side],[key]:value}};
   let assets=0;await assert.rejects(()=>run(g,[v(target,guard)],{prepareAssets:async()=>assets++}),/EDITORIAL_SEO_AUTHORIZATION_SCOPE_INVALID/);
   assert.equal(assets,0);assert.equal(g.events.length,0);
  }
  assert.throws(()=>makeSeoFixture({prior:x.prior,desired:{...x.desired,[key]:value},binding:x.binding,kicker:x.kicker,raw:x.raw}),key==='slug'?/invalid bound public URL/:/editorial SEO authority/);
 });
 const g=new Ghost(),x=setup(g);
 const entry={...x.fixture.entry,managedTargetsSHA256:'0'.repeat(64)};entry.ownerApprovalSHA256=editorialSeoApprovalDigest(entry);
 assert.throws(()=>x.fixture.create({...x.fixture.authority,entries:[entry]}),/editorial SEO authority/);
 // Even a matching prior/desired ancillary substitution is not the exact owner-approved target.
 x.prior.featured=true;x.desired.featured=true;
 assert.throws(()=>x.fixture.create(),/editorial SEO authority/);
 assert.equal(g.events.length,0);
});

test('retargeted binding article/variant/locale, locale argument or kicker relation cannot dispatch',async(t)=>{
 for(const key of ['articleId','variantId','locale'])await t.test(key,async()=>{
  const g=new Ghost(),x=setup(g),guard=x.fixture.create();
  const other={...x,binding:{...x.binding,[key]:key==='locale'?'ko-KR':'other'}};
  let assets=0;await assert.rejects(()=>run(g,[v(other,guard)],{prepareAssets:async()=>assets++}),/EDITORIAL_SEO_AUTHORIZATION_SCOPE_INVALID/);
  assert.equal(assets,0);assert.equal(g.events.length,0);
 });
 const g=new Ghost(),x=setup(g),guard=x.fixture.create();
 await assert.rejects(()=>run(g,[{...v(x,guard),locale:'ko-KR'}]),/EDITORIAL_SEO_AUTHORIZATION_SCOPE_INVALID/);
 await assert.rejects(()=>run(g,[v({...x,kicker:{...x.kicker,id:'e'.repeat(24)}},guard)]),/EDITORIAL_SEO_AUTHORIZATION_SCOPE_INVALID/);
 assert.equal(g.events.length,0);
});

test('guarded targets are immutable approved snapshots across asset and authority awaits',async()=>{
 const g=new Ghost(),x=setup(g),guard=x.fixture.create(),input=v(x,guard),title=x.desired.title,lexical=x.desired.lexical;
 const result=await run(g,[input],{prepareAssets:async()=>{
  x.desired.featured=true;x.desired.title='Retargeted';x.desired.lexical='Retargeted';x.desired.tags.push('Unapproved');x.binding.variantId='other';input.locale='ko-KR';
 }});
 assert.equal(result.status,'VERIFIED');assert.equal(result.variants[0].locale,'en');assert.equal(g.events.length,1);
 const p=g.events[0].p;assert.equal(p.title,title);assert.equal(p.lexical,lexical);assert(!p.tags.includes('Unapproved'));assert(!Object.hasOwn(p,'featured'));assert.equal(g.posts.get(input.binding.ghostPostId).featured,false);
});

test('missing raw null managed cover fields fail closed before dispatch or stop siblings on readback',async(t)=>{
 for(const key of ['feature_image','feature_image_alt'])await t.test(key,async()=>{
  const g=new Ghost(),a=setup(g,'ko-KR'),b=setup(g,'en'),guard=a.fixture.create();
  const original=g.posts.get(a.binding.ghostPostId);delete original[key];
  await assert.rejects(()=>run(g,[v(a,guard),v(b,b.fixture.create())]),/EDITORIAL_SEO_ADMIN_NOT_VERIFIED/);assert.equal(g.events.length,0);
  original[key]=null;g.afterWrite=post=>{delete post[key];};
  const result=await run(g,[v(a,guard),v(b,b.fixture.create())]);assert.equal(result.status,'RECONCILIATION_REQUIRED');assert.deepEqual(result.variants.map(v=>v.state),['RECONCILIATION_REQUIRED','NOT_ATTEMPTED']);assert.equal(g.events.length,1);
 });
});
