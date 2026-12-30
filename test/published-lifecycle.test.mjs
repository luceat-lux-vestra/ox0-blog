import test from 'node:test';
import assert from 'node:assert/strict';
import {desiredPublishedPayload,publishPreparedLocales} from '../src/published-lifecycle.mjs';
import {validatePublicBindings,freshMainAuthority} from '../src/published-workflow.mjs';

const c=(locale,html,slug='sample-'+locale)=>desiredPublishedPayload({
 variant:{locale},projection:{title:slug,slug,excerpt:null,tags:['Subject'],featured:false,visibility:'public'},compiledDocument:{htmlFragment:html}
});
const K=c('ko-KR','<p>한국어</p>'),E=c('en','<p>English</p>');
const ID='a'.repeat(24);
class Ghost {
  constructor(){this.posts=new Map();this.events=[];this.t=0;this.seq=0;}
  read(id){const p=this.posts.get(id);return p?structuredClone(p):null}
  addPost(post){this.posts.set(post.id,structuredClone(post))}
  getPostBySlug(slug){return [...this.posts.values()].find(x=>x.slug===slug)??null}
  async getPageBySlug(){return null}
  async getPostById(id){return this.read(id)}
  async createPost(payload){
    this.events.push(['post',payload.slug,payload.status]); const id=(++this.seq).toString(16).padStart(24,'0');
    this.addPost({...payload,id,updated_at:'v'+(++this.t)});
    return this.read(id);
  }
  async updatePost(id,payload) {
    this.events.push(['put',id,payload.updated_at,payload.status]);
    const old=this.read(id);if(old.updated_at!==payload.updated_at)throw Object.assign(new Error('stale'),{status:409});
    this.addPost({...old,...payload,updated_at:'v'+(++this.t),published_at:old.published_at??'2026-12-21T13:45:00.000Z',url:old.url??'https://example.invalid/'+old.slug+'/'});
    return this.read(id);
  }
}
const first=(locale,desired)=>({locale,desired,prior:null,binding:null,authorizedFirst:true});
const run=(client,locales,options={})=>publishPreparedLocales({client,locales,planningOnly:false,assertFreshAuthority:async()=>{},...options});
const prior={...E,lexical:c('en','<p>Previous</p>').lexical};
const publication={publicUrl:'https://example.invalid/'+prior.slug+'/',publishedAt:'2026-12-21T13:45:00.000Z'};
const known={locale:'en',desired:E,prior,binding:{ghostPostId:ID,...publication},authorizedFirst:false};
const publicPost={...prior,id:ID,updated_at:'v0',published_at:publication.publishedAt,url:publication.publicUrl};
test('both-locale first publish uses post-merge temporary drafts, exact CAS, tags no internal state',async()=>{
 const g=new Ghost(),assets=[];
 const a=await run(g,[first('ko-KR',K),first('en',E)],{prepareAssets:async()=>assets.push(g.events.length)});
 assert.equal(a.status,'VERIFIED');assert.deepEqual(assets,[0]);
 assert.deepEqual(g.events.map(x=>[x[0],x.at(-1)]),[['post','draft'],['put','published'],['post','draft'],['put','published']]);
 assert.deepEqual([...g.posts.values()].map(x=>x.tags),[['Subject','#blog-list-ko'],['Subject','#blog-list-en']]);
});
test('read-only plan and existing unowned slug are distinct',async()=>{
 const g=new Ghost(), v=first('en',E);
 assert.deepEqual(await run(g,[v],{planningOnly:true}),{status:'PLANNED',variants:[{locale:'en',operation:'first'}]});
 assert.deepEqual(g.events,[]);
 g.addPost(publicPost);await assert.rejects(()=>run(g,[v]),/COLLISION/);assert.deepEqual(g.events,[]);
});
test('existing unbound source and later first-create attempts stay fail-closed before any write',async()=>{
 const g=new Ghost();let assets=false;
 for(const v of [{...first('en',E),prior},{...first('en',E),authorizedFirst:false}]){
  await assert.rejects(()=>run(g,[v],{prepareAssets:async()=>{assets=true}}),{reason:'KNOWN_PUBLIC_BINDING_REQUIRED'});
  assert.deepEqual(g.events,[]);assert.equal(assets,false);
 }
});
test('asserts all locales before asset upload or the first create',async()=>{
 const g=new Ghost();let assets=false;
 g.addPost(publicPost);
 await assert.rejects(()=>run(g,[first('ko-KR',K),first('en',E)],{prepareAssets:async()=>{assets=true}}),/COLLISION/);
 assert.equal(assets,false);assert.deepEqual(g.events,[]);
});
test('unknown first-create result stops later locales with no retry or automatic adoption',async()=>{
 const g=new Ghost(),post=g.createPost.bind(g);
 g.createPost=async(p)=>{await post(p);throw Error('lost response')};
 assert.deepEqual(await run(g,[first('en',E),first('ko-KR',K)]),
  {status:'RECONCILIATION_REQUIRED',variants:[{locale:'en',state:'RECONCILIATION_REQUIRED',reason:'FIRST_CREATE_OUTCOME_UNKNOWN'},{locale:'ko-KR',state:'NOT_ATTEMPTED'}]});
 assert.equal(g.events.length,1); assert.equal([...g.posts.values()][0].status,'draft');
});
test('Ghost-assigned suffix holds unpublished record and does not promote',async()=>{
 const g=new Ghost(),post=g.createPost.bind(g);
 g.createPost=async(p)=>post({...p,slug:p.slug+'-2'});
 const r=await run(g,[first('en',E)]);assert.equal(r.variants[0].reason,'DRAFT_CREATE_ACK_MISMATCH_NO_PROMOTION');assert.equal(g.events.length,1);assert.equal([...g.posts.values()][0].status,'draft');
});
test('partial locale success reports both outcomes without automatic repeat',async()=>{
 const g=new Ghost(),post=g.createPost.bind(g);
 g.createPost=async(p)=>p.slug===E.slug?Promise.reject(Error('outcome unknown')):post(p);
 const r=await run(g,[first('ko-KR',K),first('en',E)]);
 assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.deepEqual(r.variants.map(v=>v.state),['PUBLISHED_FIRST','RECONCILIATION_REQUIRED']);
 assert.equal(g.posts.size,1);
});
for(const [field,invalid] of [
 ['url','not-a-url'],
 ['published_at','not-a-date'],
 ['published_at','2026-11-31T13:45:00.000Z']
]) {
 test('first publication requires valid returned '+field+' ('+invalid+') before verification',async()=>{
  const g=new Ghost(),update=g.updatePost.bind(g);
  g.updatePost=async(id,p)=>{
   const changed={...await update(id,p),[field]:invalid};
   g.addPost(changed);
   return changed;
  };
  const r=await run(g,[first('en',E),first('ko-KR',K)]);
  assert.deepEqual(r,{status:'RECONCILIATION_REQUIRED',variants:[
   {locale:'en',state:'RECONCILIATION_REQUIRED',reason:'PUBLISHED_URL_OR_DATE_INVALID'},
   {locale:'ko-KR',state:'NOT_ATTEMPTED'}
  ]});
  assert.equal(g.events.length,2);
 });
}
test('first publication also requires valid readback identity',async()=>{
 const g=new Ghost(),read=g.getPostById.bind(g);
 g.getPostById=async(id)=>{
  const p=await read(id);
  return p?.status==='published'?{...p,published_at:'not-a-date'}:p;
 };
 const r=await run(g,[first('en',E)]);
 assert.deepEqual(r,{status:'RECONCILIATION_REQUIRED',variants:[
  {locale:'en',state:'RECONCILIATION_REQUIRED',reason:'PUBLISHED_URL_OR_DATE_INVALID'}
 ]});
 assert.equal(g.events.length,2);
});
test('final reads confirm earlier successful locales after every sibling write',async()=>{
 const g=new Ghost(),update=g.updatePost.bind(g);
 g.updatePost=async(id,p)=>{
  const changed=await update(id,p);
  if(changed.slug===E.slug){
   const earlier=g.getPostBySlug(K.slug);
   g.addPost({...earlier,title:'fixture external title change',updated_at:'fixture-later'});
  }
  return changed;
 };
 const r=await run(g,[first('ko-KR',K),first('en',E)]);
 assert.deepEqual(r,{status:'RECONCILIATION_REQUIRED',variants:[
  {locale:'ko-KR',state:'RECONCILIATION_REQUIRED',reason:'FINAL_READBACK_MISMATCH'},
  {locale:'en',state:'PUBLISHED_FIRST'}
 ]});
 assert.equal(g.events.length,4);
 assert.equal(g.getPostBySlug(K.slug).title,'fixture external title change');
 assert.equal(g.getPostBySlug(E.slug).status,'published');
});
for(const [timestamp,expectedStatus,expectedEarlier] of [
 ['2026-12-21T22:45:00.000+09:00','VERIFIED',{locale:'ko-KR',state:'PUBLISHED_FIRST'}],
 ['2026-12-21T22:45:01.000+09:00','RECONCILIATION_REQUIRED',
  {locale:'ko-KR',state:'RECONCILIATION_REQUIRED',reason:'FINAL_READBACK_MISMATCH'}]
]) {
 test('final reads compare the publication instant: '+expectedStatus,async()=>{
  const g=new Ghost(),update=g.updatePost.bind(g);
  g.updatePost=async(id,p)=>{
   const changed=await update(id,p);
   if(changed.slug===E.slug){
    const earlier=g.getPostBySlug(K.slug);
    g.addPost({...earlier,published_at:timestamp});
   }
   return changed;
  };
  const r=await run(g,[first('ko-KR',K),first('en',E)]);
  assert.deepEqual(r,{status:expectedStatus,variants:[
   expectedEarlier,{locale:'en',state:'PUBLISHED_FIRST'}
  ]});
  assert.equal(g.events.length,4);
  assert.equal(g.getPostBySlug(K.slug).published_at,timestamp);
 });
}
test('final reads recheck earlier successful locales on partial failure',async()=>{
 const g=new Ghost(),post=g.createPost.bind(g);
 g.createPost=async(p)=>{
  if(p.slug===E.slug){
   const earlier=g.getPostBySlug(K.slug);
   g.addPost({...earlier,updated_at:'fixture-later'});
   throw Error('fixture interrupted operation');
  }
  return post(p);
 };
 const r=await run(g,[first('ko-KR',K),first('en',E)]);
 assert.deepEqual(r,{status:'RECONCILIATION_REQUIRED',variants:[
  {locale:'ko-KR',state:'RECONCILIATION_REQUIRED',reason:'FINAL_READBACK_MISMATCH'},
  {locale:'en',state:'RECONCILIATION_REQUIRED',reason:'FIRST_CREATE_OUTCOME_UNKNOWN'}
 ]});
 assert.equal(g.events.length,2);
 assert.equal(g.getPostBySlug(K.slug).status,'published');
});
test('final reads require confirmation of already-matching locales too',async()=>{
 const g=new Ghost(),update=g.updatePost.bind(g);
 g.addPost({...publicPost,...E});
 g.updatePost=async(id,p)=>{
  const changed=await update(id,p);
  if(changed.slug===K.slug){
   g.addPost({...g.read(ID),title:'fixture external title change',updated_at:'fixture-later'});
  }
  return changed;
 };
 const r=await run(g,[known,first('ko-KR',K)]);
 assert.deepEqual(r,{status:'RECONCILIATION_REQUIRED',variants:[
  {locale:'en',state:'RECONCILIATION_REQUIRED',reason:'FINAL_READBACK_MISMATCH'},
  {locale:'ko-KR',state:'PUBLISHED_FIRST'}
 ]});
 assert.equal(g.events.length,2);
 assert.equal(g.read(ID).title,'fixture external title change');
});
test('unavailable final readback requires reconciliation without another write',async()=>{
 const g=new Ghost(),read=g.getPostById.bind(g);let publishedReads=0;
 g.getPostById=async(id)=>{
  const p=await read(id);
  if(p?.status==='published' && ++publishedReads===2)throw Error('fixture read unavailable');
  return p;
 };
 const r=await run(g,[first('en',E)]);
 assert.deepEqual(r,{status:'RECONCILIATION_REQUIRED',variants:[
  {locale:'en',state:'RECONCILIATION_REQUIRED',reason:'FINAL_READBACK_NOT_VERIFIED'}
 ]});
 assert.equal(g.events.length,2);
 assert.equal(g.getPostBySlug(E.slug).status,'published');
});
test('known revision changes exact prior body in place and becomes no-op',async()=>{
 const g=new Ghost();g.addPost(publicPost);
 assert.equal((await run(g,[known])).variants[0].state,'PUBLISHED_REVISION');
 assert.equal((await run(g,[known])).variants[0].state,'ALREADY_MATCHING');
 assert.equal(g.events.length,1);assert.equal(g.read(ID).published_at,publication.publishedAt);assert.equal(g.read(ID).url,publicPost.url);
});
test('known revision accepts equivalent publication instant formatting across reads and acknowledgement',async()=>{
 const g=new Ghost(),read=g.getPostById.bind(g),update=g.updatePost.bind(g);
 g.addPost(publicPost);
 let reads=0;
 const equivalent='2026-12-21T22:45:00.000+09:00';
 g.getPostById=async(id)=>{
  const post=await read(id);
  if(post?.status==='published' && ++reads===2) return {...post,published_at:equivalent};
  return post;
 };
 g.updatePost=async(id,p)=>({...await update(id,p),published_at:equivalent});
 const r=await run(g,[known]);
 assert.deepEqual(r,{status:'VERIFIED',variants:[{locale:'en',state:'PUBLISHED_REVISION'}]});
 assert.equal(g.events.length,1);
 assert.equal(g.read(ID).published_at,publication.publishedAt);
 assert.equal(g.read(ID).url,publicPost.url);
});
test('manual drift, stale frozen pre-read or prior identity mismatch never overwrite',async()=>{
 const g=new Ghost();g.addPost({...publicPost,tags:['manual','#blog-list-en']});
 await assert.rejects(()=>run(g,[known]),/DRIFT/);assert.deepEqual(g.events,[]);
 g.addPost(publicPost);
 const r=await run(g,[known],{prepareAssets:async()=>{g.addPost({...publicPost,updated_at:'later'})}});
 assert.equal(r.status,'STOPPED');assert.equal(r.variants[0].state,'NOT_ATTEMPTED');
 assert.equal(r.variants[0].reason,'PRE_WRITE_VERSION_CHANGED');assert.deepEqual(g.events,[]);
});
for(const [field,changed] of [
 ['url','https://example.invalid/archive/'+prior.slug+'/'],
 ['published_at','2026-12-21T13:45:01.000Z']
]) {
 test('approved publication identity refuses drift in '+field+' before any planning or writes',async()=>{
  for(const projection of [prior,E]) {
   for(const planningOnly of [false,true]) {
    const g=new Ghost();
    const observed={...publicPost,...projection,[field]:changed};
    g.addPost(observed);
    let assetPreparations=0;
    await assert.rejects(()=>run(g,[known],{
     planningOnly,prepareAssets:async()=>{assetPreparations++}
    }),/PUBLIC_URL_OR_DATE_BASELINE_MISMATCH/);
    assert.equal(assetPreparations,0);
    assert.deepEqual(g.events,[]);
    assert.deepEqual(g.read(ID),observed);
   }
  }
 });
}
test('approved publication identity accepts equivalent ISO offset formatting',async()=>{
 const g=new Ghost();
 g.addPost({...publicPost,published_at:'2026-12-21T22:45:00.000+09:00'});
 const baseline=await run(g,[known],{planningOnly:true});
 assert.deepEqual(baseline.variants,[{locale:'en',operation:'revision'}]);
 assert.deepEqual(g.events,[]);
});
test('CAS conflict on promotion is not retried',async()=>{
 const g=new Ghost();g.updatePost=async()=>{g.events.push(['put']);throw Object.assign(Error('conflict'),{status:409});};
 const r=await run(g,[first('en',E)]);assert.equal(r.variants[0].reason,'FIRST_PROMOTION_OUTCOME_OR_CONFLICT');
 assert.equal(g.events.length,2);assert.equal([...g.posts.values()][0].status,'draft');
});
test('manual dispatch and reruns cannot first-create',async()=>{
 const g=new Ghost();await assert.rejects(()=>run(g,[{...first('en',E),authorizedFirst:false}]),/KNOWN_PUBLIC_BINDING/);
 assert.deepEqual(g.events,[]);
});
test('public registry rejects duplicate ownership, draft uuid and unknown fields',()=>{
 const e={articleId:'a',variantId:'v',locale:'en',ghostPostId:ID,...publication};
 assert.equal(validatePublicBindings({version:1,entries:[e]}).get('v').ghostPostId,ID);
 assert.throws(()=>validatePublicBindings({version:1,entries:[e,{...e,variantId:'v2'}]}),/duplicate/);
 assert.throws(()=>validatePublicBindings({version:1,entries:[{...e,ghostPostId:'draft-uuid'}]}),/invalid/);
 assert.throws(()=>validatePublicBindings({version:1,entries:[{...e,note:'do not leak'}]}),/invalid/);
 for (const invalid of [
  {publicUrl:undefined},{publishedAt:undefined},{publicUrl:'http://example.invalid/post/'},
  {publicUrl:'https://example.invalid/post/?preview=1'},{publicUrl:'https://example.invalid/'},
  {publishedAt:'2026-11-31T13:45:00.000Z'},{publishedAt:'not a date'}
 ]) assert.throws(()=>validatePublicBindings({version:1,entries:[{...e,...invalid}]}),/invalid/);
});
test('authority read is pinned to exact main and will not redirect or accept stale source',async()=>{
 const sha='a'.repeat(40),exact={ref:'refs/heads/main',object:{type:'commit',sha}};
 const make=(payload,status=200)=>freshMainAuthority({repository:'test/example',sourceSha:sha,token:'fixture',fetchImpl:async(url,opts)=>{
   assert.equal(url,'https://api.github.com/repos/test/example/git/ref/heads/main');assert.equal(opts.redirect,'error');
   return new Response(JSON.stringify(payload),{status})}});
 await make(exact)();
 for(const payload of [
  {...exact,object:{...exact.object,sha:'b'.repeat(40)}},{...exact,ref:'refs/heads/other'},
  {...exact,object:{...exact.object,type:'tag'}},{object:{sha}},null
 ])await assert.rejects(make(payload),/advanced/);
 await assert.rejects(make(exact,201),/advanced/);
 await assert.rejects(make(exact,404),/advanced/);
});

test('authority failure before the first locale write is not a reconciliation event',async()=>{
 const g=new Ghost();let reads=0;
 const r=await run(g,[first('en',E),first('ko-KR',K)],{assertFreshAuthority:async()=>{
   if(++reads===2)throw Error('protected main changed before create');
 }});
 assert.deepEqual(r,{status:'STOPPED',variants:[
  {locale:'en',state:'NOT_ATTEMPTED',reason:'PROTECTED_MAIN_NOT_VERIFIED'},
  {locale:'ko-KR',state:'NOT_ATTEMPTED'}
 ]});
 assert.deepEqual(g.events,[]);
});
test('authority failure after create leaves the first draft for reconciliation, never promotion',async()=>{
 const g=new Ghost();let reads=0;
 const r=await run(g,[first('en',E),first('ko-KR',K)],{assertFreshAuthority:async()=>{
   if(++reads===3)throw Error('protected main changed after create');
 }});
 assert.deepEqual(r,{status:'RECONCILIATION_REQUIRED',variants:[
  {locale:'en',state:'RECONCILIATION_REQUIRED',reason:'PROTECTED_MAIN_NOT_VERIFIED'},
  {locale:'ko-KR',state:'NOT_ATTEMPTED'}
 ]});
 assert.deepEqual(g.events,[['post',E.slug,'draft']]);
 assert.equal([...g.posts.values()][0].status,'draft');
});
test('a verified locale stays published if the next locale loses authority before writing',async()=>{
 const g=new Ghost();let reads=0;
 const r=await run(g,[first('en',E),first('ko-KR',K)],{assertFreshAuthority:async()=>{
   if(++reads===4)throw Error('protected main changed before second locale');
 }});
 assert.deepEqual(r,{status:'STOPPED',variants:[
  {locale:'en',state:'PUBLISHED_FIRST'},
  {locale:'ko-KR',state:'NOT_ATTEMPTED',reason:'PROTECTED_MAIN_NOT_VERIFIED'}
 ]});
 assert.equal(g.events.length,2);
 assert.equal([...g.posts.values()][0].status,'published');
});

test('locale asset readback stops later writes, including an already-matching first locale', async () => {
 for (const alreadyMatching of [false,true]) {
  const g=new Ghost();
  g.addPost(alreadyMatching?{...publicPost,...E}:publicPost);
  const checks=[];
  const result=await run(g,[known,first('ko-KR',K)],{
   verifyFinalAssets:async index=>{
    checks.push([index,g.events.length]);
    if(index===0)throw Error('fixture cover no longer available');
   }
  });
  assert.deepEqual(g.events.map(e=>e[0]),alreadyMatching?[]:['put']);
  assert.equal(g.getPostBySlug(K.slug),null);
  assert.deepEqual(checks,[[0,alreadyMatching?0:1]]);
  assert.deepEqual(result,{status:'RECONCILIATION_REQUIRED',variants:[
   {locale:'en',state:'RECONCILIATION_REQUIRED',reason:'FINAL_ASSET_READBACK_NOT_VERIFIED'},
   {locale:'ko-KR',state:'NOT_ATTEMPTED'}
  ]});
 }
});

test('locale asset readback precedes each sibling write and is repeated for post-sibling drift',async()=>{
 const g=new Ghost(),checks=[];
 const result=await run(g,[first('en',E),first('ko-KR',K)],{verifyFinalAssets:async index=>{
  checks.push([index,g.events.length]);
  if(index===0&&g.events.length===4)throw Error('fixture first cover drifted after sibling publication');
 }});
 assert.deepEqual(checks,[[0,2],[1,4],[0,4],[1,4]]);
 assert.deepEqual(result,{status:'RECONCILIATION_REQUIRED',variants:[
  {locale:'en',state:'RECONCILIATION_REQUIRED',reason:'FINAL_ASSET_READBACK_NOT_VERIFIED'},
  {locale:'ko-KR',state:'PUBLISHED_FIRST'}
 ]});
 assert.equal(g.events.length,4);
});
