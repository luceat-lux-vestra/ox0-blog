import test from 'node:test';
import assert from 'node:assert/strict';
import { editorialKickerContract, qualifyEditorialKicker, readEditorialKicker, qualifyEditorialLocaleSet, editorialWirePayload } from '../src/editorial-kicker.mjs';
import {desiredPublishedPayload,publishPreparedLocales} from '../src/published-lifecycle.mjs';
import {GhostAdminClient} from '../src/ghost-client.mjs';
import {rawSeo,makeSeoFixture} from './helpers/editorial-seo-fixture.mjs';
const tag='#editorial-kicker-local-llm-practical-workflow';
const spec={name:tag,slug:'hash-editorial-kicker-local-llm-practical-workflow',description:'LOCAL LLM · PRACTICAL WORKFLOW',visibility:'internal'};
const known={...spec,id:'a'.repeat(24)};
function prepared(locale='en',tags=['Local LLM',tag]) {
 const slug='local-llm-coding-agent-basic-operation'+(locale==='en'?'-en':'');
 return {variant:{variantId:'local-llm-coding-agent-basic-operation-'+(locale==='en'?'en':'ko'),locale},projection:{title:'Fixture',slug,excerpt:'Scope',tags,featured:false,visibility:'public'},compiledDocument:{htmlFragment:'<p>Body</p>'}};
}
const proof=p=>qualifyEditorialKicker(editorialKickerContract(p),known);
const desired=p=>desiredPublishedPayload(p,{kicker:proof(p)});
const first=locale=>{const p=prepared(locale);return {locale,desired:desired(p),prior:null,binding:null,authorizedFirst:true,kicker:proof(p)}};
const run=(g,locales,options={})=>publishPreparedLocales({client:g,locales,planningOnly:false,assertFreshAuthority:async()=>{},...options});
class Ghost {
 constructor(){this.tag=structuredClone(known);this.posts=new Map();this.events=[];this.tagReads=0;this.n=0;}
 async getEditorialKickerBySlug(slug){assert.equal(slug,spec.slug);this.tagReads++;return this.tag&&structuredClone(this.tag);}
 async getPostById(id){return structuredClone(this.posts.get(id)??null);}
 async getPostBySlug(slug){return structuredClone([...this.posts.values()].find(p=>p.slug===slug)??null);}
 async getPageBySlug(){return null;}
 resolveTags(tags){return tags.map(t=>{if(typeof t==='string') return t;assert.deepEqual(t,{id:known.id});assert.equal(this.tag.id,t.id);return structuredClone(this.tag);});}
 async createPost(p){this.events.push(['create',structuredClone(p)]);const id=(++this.n).toString(16).padStart(24,'0');const post={...p,tags:this.resolveTags(p.tags),id,updated_at:'t'+this.n};this.posts.set(id,post);return this.getPostById(id);}
 async updatePost(id,p){this.events.push(['update',structuredClone(p)]);const old=this.posts.get(id);assert.equal(p.updated_at,old.updated_at);const post={...old,...p,...(p.tags?{tags:this.resolveTags(p.tags)}:{}),updated_at:'t'+(++this.n),url:'https://example.invalid/'+old.slug+'/',published_at:'2026-12-21T13:45:00Z'};this.posts.set(id,post);return this.getPostById(id);}
}
test('known editorial kicker requires exact explicitly reviewed variant, locale, slug, tag, and actual metadata proof',()=>{
 const p=prepared();assert.equal(editorialKickerContract(p).description,spec.description);
 assert.throws(()=>desiredPublishedPayload(p),/NOT_QUALIFIED/);
 assert.deepEqual(desired(p).tags,['Local LLM',tag,'#blog-list-en']);
 for(const tags of [[tag], [tag,'Local LLM'], ['Subject',tag,tag], ['Subject','#ox0-source-x'], ['Subject','#blog-list-en'], ['Subject','#other'], ['Subject','#editorial-kicker-unknown'], ['Subject',tag,'#ox0-source-x']]) assert.throws(()=>editorialKickerContract(prepared('en',tags)));
 for(const patch of [{variant:{variantId:'unrelated',locale:'en'}},{variant:{...p.variant,locale:'ko-KR'}},{projection:{...p.projection,slug:'some-other-slug'}}])assert.throws(()=>editorialKickerContract({...p,...patch}));
 for(const invalid of [null,{...known,id:'bad'},{...known,name:'different'},{...known,slug:'other'},{...known,description:''},{...known,description:'Wrong'},{...known,visibility:'public'}])assert.throws(()=>qualifyEditorialKicker(editorialKickerContract(p),invalid));
});
test('ordinary public subjects do not require any editorial capability and retain exact order',async()=>{
 const p=prepared('en',['Local LLM','Rust']);assert.equal(editorialKickerContract(p),null);assert.equal(await readEditorialKicker({},null),null);const payload=desiredPublishedPayload(p);assert.deepEqual(payload.tags,['Local LLM','Rust','#blog-list-en']);assert.equal(editorialWirePayload(payload,null),payload);
});
test('exact Ghost read-only tag slug lookup rejects malformed/duplicate and never provisions',async()=>{
 const calls=[];let payload={tags:[known]};let reply={};const client=new GhostAdminClient({url:'https://ghost.example.invalid',key:'fixture:00',fetchImpl:async(url,opt)=>{
  calls.push({path:url.pathname,method:opt.method,body:opt.body,redirect:opt.redirect});
  const response=new Response(reply.raw??JSON.stringify(payload),{status:reply.status??200,headers:{'content-type':reply.type??'application/json',...reply.headers}});
  Object.defineProperties(response,{url:{value:reply.url??url.href},redirected:{value:reply.redirected??false}});return response;
 }});
 assert.deepEqual(await readEditorialKicker(client,editorialKickerContract(prepared())),known);
 assert.deepEqual(calls,[{path:'/ghost/api/admin/tags/slug/'+spec.slug+'/',method:'GET',body:undefined,redirect:'error'}]);
 for(const invalid of [null,{tags:[]},{tags:[known,known]},{tags:[{...known,description:''}]}]){payload=invalid;await assert.rejects(()=>readEditorialKicker(client,editorialKickerContract(prepared())));}
 payload={tags:[known]};
 for(const invalid of [{status:201},{status:206,headers:{'content-range':'bytes 0-99/1000'}},{headers:{'content-range':'bytes 0-99/1000'}},{status:302},{redirected:true},{url:'https://ghost.example.invalid/different'},{url:''},{type:'text/plain'},{raw:'{"tags":[],"tags":[{}]}'},{raw:'{'},{raw:' '.repeat(128*1024+1)},{headers:{'content-length':'131073'}}]){reply=invalid;await assert.rejects(()=>readEditorialKicker(client,editorialKickerContract(prepared())));}
 await assert.rejects(()=>client.getEditorialKickerBySlug('external-tag'));assert(calls.every(c=>c.method==='GET'&&c.body===undefined&&c.redirect==='error'));
});
test('first publication relation is ID-only, same known tag for both locales, no tag creation/edition',async()=>{
 const g=new Ghost();const r=await run(g,[first('ko-KR'),first('en')]);assert.equal(r.status,'VERIFIED');assert.equal(g.events.length,4);for(const [verb,p] of g.events){if(verb==='create'){assert.deepEqual(p.tags[1],{id:known.id});assert(!JSON.stringify(p.tags).includes(tag));}else assert(!('tags' in p));}assert(g.tagReads>=8);for(const post of g.posts.values())assert.deepEqual(post.tags[1],known);
});
test('missing or changed authoritative tag blocks all first writes and asset preparation',async()=>{
 for(const invalid of [null,{...known,id:'b'.repeat(24)},{...known,visibility:'public'},{...known,description:'Wrong'}]){const g=new Ghost();g.tag=invalid;let assets=0;await assert.rejects(()=>run(g,[first('ko-KR'),first('en')],{prepareAssets:async()=>assets++}),/EDITORIAL_KICKER_AUTHORITY_NOT_VERIFIED/);assert.equal(assets,0);assert.deepEqual(g.events,[]);}
});
test('tag metadata or identity drift after staged draft stops promotion and all siblings',async()=>{
 for(const invalid of [{...known,id:'b'.repeat(24)},{...known,description:'Changed'}]){const g=new Ghost(),create=g.createPost.bind(g);g.createPost=async p=>{const result=await create(p);g.tag=invalid;return result;};const result=await run(g,[first('ko-KR'),first('en')]);assert.equal(result.status,'RECONCILIATION_REQUIRED');assert.deepEqual(result.variants.map(x=>x.state),['RECONCILIATION_REQUIRED','NOT_ATTEMPTED']);assert.equal(g.events.length,1);assert.equal([...g.posts.values()][0].status,'draft');}
});
test('attached wrong tag identity despite matching name is not accepted as successful draft or promoted',async()=>{
 const g=new Ghost(),create=g.createPost.bind(g);g.createPost=async p=>{const result=await create(p);result.tags[1].id='b'.repeat(24);return result;};const r=await run(g,[first('en'),first('ko-KR')]);assert.equal(r.variants[0].reason,'DRAFT_CREATE_ACK_MISMATCH_NO_PROMOTION');assert.equal(g.events.length,1);
});
test('known revision preserves exact existing ownership and uses ID-only kicker; later exact noop stays read-only',async()=>{
 const g=new Ghost(),p=prepared(),prior=desiredPublishedPayload(prepared('en',['Local LLM'])),target=desired(p),id='c'.repeat(24),binding={articleId:'local-llm-coding-agent-basic-operation',variantId:p.variant.variantId,locale:'en',ghostPostId:id,publishedAt:'2026-12-21T13:45:00Z',publicUrl:'https://example.invalid/'+p.projection.slug+'/'};const oldRaw={...prior,...rawSeo(),id,updated_at:'t0',published_at:binding.publishedAt,url:binding.publicUrl};g.posts.set(id,oldRaw);const seoGuard=makeSeoFixture({prior,desired:target,binding,kicker:proof(p),raw:oldRaw}).create();const v={locale:'en',desired:target,prior,binding,authorizedFirst:false,kicker:proof(p),seoGuard};assert.equal((await run(g,[v])).status,'VERIFIED');assert.equal(g.events.length,1);assert.deepEqual(g.events[0][1].tags[1],{id:known.id});const noop={...v,prior:target,priorKicker:proof(p),seoGuard:null};assert.equal((await run(g,[noop])).variants[0].state,'ALREADY_MATCHING');assert.equal(g.events.length,1);
});
test('no verified current tag means stale noop cannot pass',async()=>{
 const g=new Ghost(),p=prepared(),target=desired(p),id='c'.repeat(24),binding={ghostPostId:id,publishedAt:'2026-12-21T13:45:00Z',publicUrl:'https://example.invalid/'+p.projection.slug+'/'};g.posts.set(id,{...target,tags:g.resolveTags(editorialWirePayload(target,proof(p)).tags),id,updated_at:'t0',published_at:binding.publishedAt,url:binding.publicUrl});let changed=false;const r=await run(g,[{locale:'en',desired:target,prior:target,binding,authorizedFirst:false,kicker:proof(p),priorKicker:proof(p)}],{verifyFinalAssets:async()=>{if(!changed){changed=true;g.tag.description='Changed';}}});assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.equal(g.events.length,0);
});

test('real workflow set qualifier rejects partial/mixed locale before any read, retains exact previously seen identity',async()=>{
 const k=prepared('ko-KR'),e=prepared('en'),unselected=prepared('en',['Subject']);const seen=new Map();let reads=0;let current=known;const client={getEditorialKickerBySlug:async()=>{reads++;return current;}};
 await assert.rejects(()=>qualifyEditorialLocaleSet([k,unselected],new Map(),client,seen));assert.equal(reads,0);
 await assert.rejects(()=>qualifyEditorialLocaleSet([e,e],new Map(),client,seen));assert.equal(reads,0);
 await assert.rejects(()=>qualifyEditorialLocaleSet([unselected],new Map([[e.variant.variantId,e]]),client,seen));assert.equal(reads,0);
 const both=await qualifyEditorialLocaleSet([k,e],new Map(),client,seen);assert.equal(reads,2);assert.deepEqual([...both.values()].map(v=>v.kicker),[known,known]);
 current={...known,id:'b'.repeat(24)};await assert.rejects(()=>qualifyEditorialLocaleSet([k,e],new Map(),client,seen));assert.equal(reads,3);
});
test('all reviewed 18 variant contracts accept only intended 9 kicker names and exact descriptions',()=>{
 const rows=[
 ['muse-glimmer-1-5-30b-livecodebench-pilot','local-llm-benchmark-pilot','LOCAL LLM BENCHMARK · PILOT'],
 ['muse-glimmer-1-5-sol-hard-coding-deathmatch','local-llm-benchmark-hard-10','LOCAL LLM BENCHMARK · HARD 10'],
 ['local-llm-benchmark-bonus-2-rust-batch-design','local-llm-benchmark-bonus-2','LOCAL LLM BENCHMARK · BONUS 2'],
 ['local-llm-benchmark-bonus-3-java-batch-design','local-llm-benchmark-bonus-3','LOCAL LLM BENCHMARK · BONUS 3'],
 ['local-llm-benchmark-bonus-4-rust-feedback-context7','local-llm-benchmark-bonus-4','LOCAL LLM BENCHMARK · BONUS 4'],
 ['local-llm-benchmark-bonus-5-arkst-contract-feedback','local-llm-benchmark-bonus-5','LOCAL LLM BENCHMARK · BONUS 5'],
 ['local-llm-benchmark-bonus-6-arkst-tool-evidence','local-llm-benchmark-bonus-6','LOCAL LLM BENCHMARK · BONUS 6'],
 ['review-bots-adversarial-readers','ai-assisted-engineering-code-review','AI-ASSISTED ENGINEERING · CODE REVIEW'],
 ['local-llm-coding-agent-basic-operation','local-llm-practical-workflow','LOCAL LLM · PRACTICAL WORKFLOW']
 ];for(const [id,tagSuffix,description] of rows)for(const locale of ['ko-KR','en']){
  const p={variant:{variantId:id+'-'+(locale==='en'?'en':'ko'),locale},projection:{slug:id+(locale==='en'?'-en':''),tags:['Subject','#editorial-kicker-'+tagSuffix]}};
  const c=editorialKickerContract(p);assert.equal(c.description,description);assert.equal(c.name,'#editorial-kicker-'+tagSuffix);assert.equal(c.slug,'hash-editorial-kicker-'+tagSuffix);
 }
});

// Each authority fence must be the last external read before the write. A
// tag lookup itself can coincide with revocation of exact-main authority.
test('draft create authority changes during the last kicker read: no dispatch',async()=>{
 const g=new Ghost();let valid=true;const get=g.getEditorialKickerBySlug.bind(g);g.getEditorialKickerBySlug=async slug=>{const r=await get(slug);if(g.tagReads===2)valid=false;return r;};const r=await run(g,[first('en')],{assertFreshAuthority:async()=>{if(!valid)throw Error('main moved');}});assert.equal(r.status,'STOPPED');assert.equal(r.variants[0].reason,'PROTECTED_MAIN_NOT_VERIFIED');assert.equal(g.events.length,0);
});
test('draft promotion authority changes during last kicker read: no promotion',async()=>{
 const g=new Ghost();let valid=true;const get=g.getEditorialKickerBySlug.bind(g);g.getEditorialKickerBySlug=async slug=>{const r=await get(slug);if(g.tagReads===3)valid=false;return r;};const r=await run(g,[first('en')],{assertFreshAuthority:async()=>{if(!valid)throw Error('main moved');}});assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.equal(r.variants[0].reason,'PROTECTED_MAIN_NOT_VERIFIED');assert.equal(g.events.length,1);assert.equal([...g.posts.values()][0].status,'draft');
});
test('known revision authority changes during last kicker read: no dispatch',async()=>{
 const g=new Ghost(),p=prepared(),prior=desiredPublishedPayload(prepared('en',['Local LLM'])),target=desired(p),id='c'.repeat(24),binding={articleId:'local-llm-coding-agent-basic-operation',variantId:p.variant.variantId,locale:'en',ghostPostId:id,publishedAt:'2026-12-21T13:45:00Z',publicUrl:'https://example.invalid/'+p.projection.slug+'/'};const oldRaw={...prior,...rawSeo(),id,updated_at:'t0',published_at:binding.publishedAt,url:binding.publicUrl};g.posts.set(id,oldRaw);const seoGuard=makeSeoFixture({prior,desired:target,binding,kicker:proof(p),raw:oldRaw}).create();let valid=true;const get=g.getEditorialKickerBySlug.bind(g);g.getEditorialKickerBySlug=async slug=>{const r=await get(slug);if(g.tagReads===2)valid=false;return r;};const r=await run(g,[{locale:'en',desired:target,prior,binding,authorizedFirst:false,kicker:proof(p),seoGuard}],{assertFreshAuthority:async()=>{if(!valid)throw Error('main moved');}});assert.equal(r.status,'STOPPED');assert.equal(r.variants[0].reason,'PROTECTED_MAIN_NOT_VERIFIED');assert.equal(g.events.length,0);
});
