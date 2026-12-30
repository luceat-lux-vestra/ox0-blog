import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {setTimeout as delay} from 'node:timers/promises';
import {GhostAdminClient} from '../src/ghost-client.mjs';
import {runApprovedGuideRecovery} from '../src/approved-guide-recovery.mjs';
import {GUIDE_RECOVERY_PATHS} from '../src/approved-guide-recovery-source.mjs';
import {deriveEffectiveSeo} from '../src/editorial-seo-plan.mjs';
import {htmlFromSingleCardLexical} from '../src/lexical.mjs';
const original=path.join(path.dirname(fileURLToPath(import.meta.url)),'..'),scope=JSON.parse(await readFile(path.join(original,'guide-recovery-evidence.json'),'utf8'));
const SITE='https://blog.ox0.uk',REPO='luceat-lux-vestra/ox0-blog',base=scope.incident.sourceSha;
const cover=await readFile(path.join(original,'test/fixtures/guide-recovery-cover-37.png'));
const git=(root,...args)=>execFileSync('git',['-c','core.hooksPath=/dev/null','-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
async function sourceFixture(){
 const tmp=await mkdtemp(path.join(tmpdir(),'guide-recovery-source-')),root=path.join(tmp,'repo');
 try{git(tmp,'clone','--shared','--no-checkout',original,root);git(root,'remote','remove','origin');git(root,'checkout','--detach',base);
  // Copy only the reviewed paths, never unrelated changes from future HEAD.
  git(root,'checkout',git(original,'rev-parse','HEAD'),'--',...GUIDE_RECOVERY_PATHS);
  git(root,'commit','-qm','Exact recovery source overlay fixture');return {root,sourceSha:git(root,'rev-parse','HEAD'),close:()=>rm(tmp,{recursive:true,force:true})};
 }catch(error){await rm(tmp,{recursive:true,force:true});throw error;}
}
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const nullSeo=Object.fromEntries(['meta_title','meta_description','og_title','og_description','og_image','twitter_title','twitter_description','twitter_image','canonical_url'].map(k=>[k,null]));
function response(url,data,status=200,type='application/json'){
 const r=new Response(type==='application/json'?JSON.stringify(data):data,{status,headers:{'content-type':type}});Object.defineProperty(r,'url',{value:String(url)});return r;
}
function rendered(p){
 const e=deriveEffectiveSeo(p),k=p.tags.find(t=>t.name.startsWith('#editorial-kicker-')),classes=p.tags.filter(t=>t.visibility==='internal').map(t=>'tag-'+t.slug).join(' '),meta=(a,b,v)=>`<meta ${a}="${b}" content="${esc(v)}">`;
 return `<!doctype html><html><head><title>${esc(e.documentTitle)}</title><link rel="canonical" href="${p.url}">${meta('name','description',e.metaDescription)}${meta('property','og:title',e.ogTitle)}${meta('property','og:description',e.ogDescription)}${meta('property','og:image',p.feature_image)}${meta('property','og:url',p.url)}${meta('name','twitter:title',e.twitterTitle)}${meta('name','twitter:description',e.twitterDescription)}${meta('name','twitter:image',p.feature_image)}${meta('name','twitter:url',p.url)}${meta('property','article:published_time',p.published_at)}${meta('property','article:modified_time',p.updated_at)}${p.tags.filter(t=>t.visibility==='public').map(t=>meta('property','article:tag',t.name)).join('')}<script type="application/ld+json">${JSON.stringify({'@type':'Article',headline:e.documentTitle,description:p.custom_excerpt,url:p.url,datePublished:p.published_at,dateModified:p.updated_at,image:{url:p.feature_image}}).replaceAll('<','\\u003c')}</script></head><body class="${classes}"><article class="gh-article ${classes}"><header class="gh-article-header"><p class="ox0-editorial-kicker">${esc(k.description)}</p><h1 class="gh-article-title">${esc(p.title)}</h1><p class="gh-article-excerpt">${esc(p.custom_excerpt)}</p></header><section class="gh-content"><!--kg-card-begin: html-->${htmlFromSingleCardLexical(p.lexical)}<!--kg-card-end: html--></section></article></body></html>`;
}
function mock(f,{collision=false,missingTag=false,badCover=false,badDraft=false,lateCover=false,tagDelay=0,timeoutMs=30000,faultAtRustRead=0,abortWrite=false,clockJump=null}={}){
 const tags=new Map(scope.tagContracts.map((t,i)=>[t.slug,{description:null,...t,id:(i+1).toString(16).padStart(24,'0')}])) ,posts=new Map(),writes=[],publicReads=[];let version=0,coverReads=0,rustReads=0;
 const missing=(url,kind)=>response(url,{errors:[{type:'NotFoundError',message:kind+' not found'}]},404);
 const methodFor=(_raw)=>{};
 const delegate=async(raw,opts)=>{
  const u=new URL(raw),resource=u.pathname.slice('/ghost/api/admin/'.length);assert.equal(u.origin,SITE);assert.equal(opts.redirect,'error');
  opts.signal.throwIfAborted();
  if(opts.method==='GET'){
   if(resource==='site/')return response(u.href,{site:{url:SITE}});
   if(resource.startsWith('tags/slug/')){const t=tags.get(resource.split('/')[2]);if(tagDelay)await delay(tagDelay,undefined,{signal:opts.signal});if(t?.name==='Rust'){rustReads++;if(clockJump&&rustReads>1)clockJump();if(rustReads===faultAtRustRead||missingTag)return missing(u.href,'tag');}return t?response(u.href,{tags:[t]}):missing(u.href,'tag');}
   if(/^(?:posts|pages)\/slug\//.test(resource)){const kind=resource.split('/')[0],slug=resource.split('/')[2];assert.equal(u.searchParams.get('fields'),'id,slug,status,visibility,url,published_at,updated_at');if(collision&&kind==='pages'&&slug===scope.targets[1].slug)return response(u.href,{pages:[{id:'f'.repeat(24),slug,status:'draft'}]});const p=kind==='posts'?[...posts.values()].find(x=>x.slug===slug):null;return p?response(u.href,{posts:[Object.fromEntries(u.searchParams.get('fields').split(',').map(k=>[k,p[k]]))]}):missing(u.href,kind);}
   const p=posts.get(resource.split('/')[1]);assert(p,'unrelated post read refused');return response(u.href,{posts:[p]});
  }
  if(clockJump){const claims=JSON.parse(Buffer.from(opts.headers.Authorization.split('.')[1],'base64url'));assert(claims.exp>Math.floor(Date.now()/1000),'dispatch JWT has expired during guards');}
  assert(['POST','PUT'].includes(opts.method));assert(resource==='posts/'||/^posts\/[a-f0-9]{24}\/$/.test(resource),'no tag/image/other write');
  const payload=JSON.parse(opts.body).posts[0];writes.push({method:opts.method,resource,payload:structuredClone(payload)});if(abortWrite)await delay(timeoutMs*3,undefined,{signal:opts.signal});const stamp=()=>`2026-12-30T14:00:${String(++version).padStart(2,'0')}.000Z`;
  if(opts.method==='POST'){
   assert.equal(payload.status,'draft');assert.equal(payload.feature_image,scope.cover.publicUrl);assert(payload.tags.every(t=>Object.keys(t).length===1&&t.id));const rel=payload.tags.map(t=>[...tags.values()].find(tag=>tag.id===t.id));assert(rel.every(Boolean));
   const id=(100+writes.length).toString(16).padStart(24,'0'),p={...payload,...nullSeo,id,tags:rel,updated_at:stamp(),published_at:null,url:SITE+'/'+payload.slug+'/'};
   if(badDraft)p.title='Unexpected title';posts.set(id,p);return response(u.href,{posts:[p]},201);
  }
  const id=resource.split('/')[1],p=posts.get(id);assert(p&&p.status==='draft');assert.deepEqual(payload,{status:'published',updated_at:p.updated_at});Object.assign(p,{status:'published',updated_at:stamp(),published_at:'2026-12-30T14:00:00.000Z'});return response(u.href,{posts:[p]});
 };
 const fetchImpl=async(raw,opts)=>{
  const url=String(raw);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');if(url===scope.cover.publicUrl){coverReads++;if(badCover||lateCover&&writes.length===4)return response(url,Buffer.from('wrong'),200,'image/png');return response(url,cover,200,'image/png');}
  const p=[...posts.values()].find(x=>x.url===url&&x.status==='published');assert(p,'no unreviewed public read');publicReads.push(url);return response(url,rendered(p),200,'text/html');
 };
 const client=new GhostAdminClient({url:SITE,key:'fixture:0123456789abcdef0123456789abcdef',timeoutMs,fetchImpl:delegate});
 return {writes,posts,publicReads,getCoverReads:()=>coverReads,opts:{repoRoot:f.root,sourceSha:f.sourceSha,repository:REPO,client,hostRuntime:{assetPublisher:{planAsset:async()=>{throw Error('no storage allowed');}}},assertFreshAuthority:async()=>{},fetchImpl}};
}
test('exact merged Guide recovery reuses the actual delivered image, sends only two draft/promotion pairs',async t=>{
 const f=await sourceFixture();try{
  await t.test('exact two successful first publishes and same verified cover receipt',async()=>{const m=mock(f),r=await runApprovedGuideRecovery(m.opts);assert.equal(r.status,'PUBLICATION_VERIFIED_LOCALE_PAIR_REFRESH_PENDING');assert.equal(r.existingTouched,0);assert.equal(r.uploads,0);assert.equal(r.attempted,4);assert.equal(m.posts.size,2);assert.equal(m.writes.length,4);assert.deepEqual(m.writes.map(w=>w.method),['POST','PUT','POST','PUT']);assert(r.results.every(v=>v.state==='PUBLISHED_FIRST'&&v.featureImage.deliveryFingerprint===scope.cover.deliveryFingerprint));assert.equal(m.publicReads.length,4);});
  for(const option of ['collision','missingTag','badCover'])await t.test(option+' stops both before mutations',async()=>{const m=mock(f,{[option]:true});const r=await runApprovedGuideRecovery(m.opts);assert.equal(r.status,'STOPPED');assert.equal(m.writes.length,0);});
  await t.test('delayed successful tag guards do not consume either write timeout',async()=>{
   const m=mock(f,{tagDelay:90,timeoutMs:400}),r=await runApprovedGuideRecovery(m.opts);
   assert.equal(r.status,'PUBLICATION_VERIFIED_LOCALE_PAIR_REFRESH_PENDING');assert.equal(r.attempted,4);assert.equal(m.writes.length,4);
  });
  await t.test('guard clock advance cannot expire the actual write authorization',async()=>{
   const now=Date.now;let offset=0;Date.now=()=>now()+offset;
   try{
    const m=mock(f,{clockJump:()=>{offset+=301000;}}),r=await runApprovedGuideRecovery(m.opts);
    assert.equal(r.status,'PUBLICATION_VERIFIED_LOCALE_PAIR_REFRESH_PENDING');assert.equal(r.attempted,4);assert.equal(m.writes.length,4);
   }finally{Date.now=now;}
  });
  await t.test('late missing tag before first draft dispatch is definitely not attempted',async()=>{
   const m=mock(f,{faultAtRustRead:2}),r=await runApprovedGuideRecovery(m.opts);
   assert.equal(r.status,'STOPPED');assert.equal(r.attempted,0);assert.equal(m.writes.length,0);assert.deepEqual(r.results.map(v=>v.state),['NOT_ATTEMPTED','NOT_ATTEMPTED']);
  });
  await t.test('late missing tag before first promotion preserves draft reconciliation',async()=>{
   const m=mock(f,{faultAtRustRead:3}),r=await runApprovedGuideRecovery(m.opts);
   assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.equal(r.attempted,1);assert.equal(m.writes.length,1);assert.deepEqual(r.results.map(v=>v.state),['RECONCILIATION_REQUIRED','NOT_ATTEMPTED']);
  });
  await t.test('late missing tag before sibling draft preserves prior success and sibling not attempted',async()=>{
   const m=mock(f,{faultAtRustRead:5}),r=await runApprovedGuideRecovery(m.opts);
   assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.equal(r.attempted,2);assert.equal(m.writes.length,2);assert.deepEqual(r.results.map(v=>v.state),['PUBLISHED_FIRST','NOT_ATTEMPTED']);
  });
  await t.test('write transport timeout remains bounded and uncertain after dispatch',async()=>{
   const m=mock(f,{timeoutMs:400,abortWrite:true}),r=await runApprovedGuideRecovery(m.opts);
   assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.equal(r.attempted,1);assert.equal(m.writes.length,1);assert.deepEqual(r.results.map(v=>v.state),['RECONCILIATION_REQUIRED','NOT_ATTEMPTED']);
  });
  await t.test('changed draft acknowledgement cannot promote or create sibling',async()=>{const m=mock(f,{badDraft:true}),r=await runApprovedGuideRecovery(m.opts);assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.equal(m.writes.length,1);assert.equal(r.results[1].state,'NOT_ATTEMPTED');});
  await t.test('late delivery drift after both promotes never claims full success or adds writes',async()=>{const m=mock(f,{lateCover:true}),r=await runApprovedGuideRecovery(m.opts);assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.equal(m.writes.length,4);assert(r.results.every(v=>!Object.hasOwn(v,'featureImage')));});
 }finally{await f.close();}
});
