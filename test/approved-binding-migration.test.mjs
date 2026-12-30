import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHtmlCardLexical } from '../src/lexical.mjs';
import { projectionLookupTag, projectionSnapshotHash, replaceProjectionPublisherTags } from '../src/projection-managed-state.mjs';
import { SITE, PRIOR, REPOSITORY, REGISTRY_SHA, SCOPE_SHA, MIGRATION_PATHS, loadMigrationEvidence, withHistoricalMigrationTargets, requireMigrationContext, requiredConfirmation, assertCleanMigrationCheckout, validateMigrationSource } from '../src/approved-binding-migration-source.mjs';
import {FROZEN_MIGRATION_SOURCE,frozenMigrationFile,loadFrozenMigrationEvidence,openFrozenBindingEngine} from './helpers/frozen-binding-migration-evidence.mjs';

const root=process.cwd(), hash=bytes=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
const historicalEngine=await openFrozenBindingEngine(root,'migration');
const {createMigrationGhostAccess,migratePreparedBindings}=historicalEngine.engine;test.after(historicalEngine.close);
const fakeKey='fixture:0123456789abcdef0123456789abcdef';
const names=p=>p.tags.map(t=>typeof t==='string'?t:t.name);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fakeDigest=id=>createHash('sha256').update('ox0-prior-inspection-v1\0'+id).digest('hex');
function response(url,value,status=200,headers={}){const r=new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json',...headers}});Object.defineProperty(r,'url',{value:String(url)});return r;}
function clone(v){return structuredClone(v);}
function useFixtureTargets(real,{bodyAssets=false}){
 const coverBytes=Buffer.from('synthetic-public-cover-bytes-only');
 const targets=real.map((t,i)=>{
  const id=(i+1).toString(16).padStart(24,'0');
  const binding={...t.binding,ghostPostId:id,featureImage:{...t.binding.featureImage,deliveryFingerprint:hash(coverBytes)}};
  return {...t,binding,identityDigest:fakeDigest(id),prepared:{...t.prepared,assetPlans:bodyAssets?t.prepared.assetPlans:[]}};
 });
 return {targets,coverBytes};
}
function oldRecord(t){
 const p=t.prepared.projection,b=t.binding;
 const post={id:b.ghostPostId,slug:t.slug,url:b.publicUrl,status:'published',visibility:'public',published_at:b.publishedAt,updated_at:'2026-12-29T00:00:00.000Z',title:p.title,lexical:createHtmlCardLexical(t.prepared.compiledDocument.htmlFragment),custom_excerpt:p.excerpt??null,feature_image:b.featureImage.publicUrl,feature_image_alt:p.featureImageAlt??null,featured:p.featured,canonical_url:p.canonicalUrl??null,tags:[...p.tags]};
 const stale=t.classification==='KNOWN_STALE_PAIR';
 post.tags=replaceProjectionPublisherTags(post.tags,p.identityTags,stale?'5'.repeat(64):projectionSnapshotHash(post),{sourceFingerprint:stale?'sha256:'+'4'.repeat(64):t.prepared.sourceFingerprint});
 return post;
}
function fixture(real,{bodyAssets=false,initialFault=null,lateFault=null,assetFault=null,putFault=null,aggregateFault=false,pageFault=null}={}){
 const {targets,coverBytes}=useFixtureTargets(real,{bodyAssets});
 const posts=new Map(targets.map(t=>[t.binding.ghostPostId,oldRecord(t)]));
 const original=clone([...posts]),bySlug=new Map(targets.map(t=>[t.slug,t]));
 const bySource=new Map(targets.map(t=>[projectionLookupTag(t.prepared.projection.identityTags),t]));
 const sourceSlug=s=>'hash-'+s.slice(1);
 const byTagSlug=new Map([...bySource.entries()].map(([s,t])=>[sourceSlug(s),t]));
 const writes=[],reads=[],assetReads=[],sourceReads=new Map(),postReads=new Map();let collision=false;
 const target=targets[0],pick=()=>posts.get(target.binding.ghostPostId);
 const fields=(p,q)=>{if(!p)return null;const out=Object.fromEntries((q.get('fields')??'').split(',').filter(k=>Object.hasOwn(p,k)).map(k=>[k,clone(p[k])]));if(q.get('include')==='tags')out.tags=clone(p.tags);return out;};
 if(initialFault)initialFault(pick(),{targets,posts,collision:()=>{collision=true;}});
 function postList(url,q,array){return response(url,{posts:array.map(p=>fields(p,q))});}
 const fetchImpl=async(raw,opts)=>{
  const u=new URL(raw),resource=u.pathname.replace('/ghost/api/admin/',''),q=u.searchParams;
  assert.equal(u.origin,SITE);assert.equal(opts.redirect,'error');assert.equal(opts.headers['Accept-Version'],'v6.0');
  assert(opts.headers.Authorization.startsWith('Ghost '));
  if(opts.method==='PUT'){
   assert.equal(resource.startsWith('posts/'),true);const id=resource.split('/')[1],i=targets.findIndex(t=>t.binding.ghostPostId===id);assert(i>=0);
   assert.equal(q.toString(),'formats=lexical');const body=JSON.parse(opts.body);assert.deepEqual(Object.keys(body),['posts']);assert.equal(body.posts.length,1);
   const record=body.posts[0];assert.deepEqual(Object.keys(record).sort(),['tags','updated_at']);
   const old=posts.get(id);assert.equal(record.updated_at,old.updated_at);assert.deepEqual(record.tags,[...targets[i].prepared.projection.tags,targets[i].locale==='ko-KR'?'#blog-list-ko':'#blog-list-en']);
   writes.push(i);const actual={...old,tags:record.tags,updated_at:'2026-12-30T00:00:'+String(i+1).padStart(2,'0')+'.000Z'};posts.set(id,actual);
   if(putFault&&i===putFault.index){
    if(putFault.type==='timeout')throw Error('fixture timeout; private diagnostics not public');
    if(putFault.type==='wrongAck')return response(u,{posts:[{...actual,title:'fixture drift'}]});
    if(putFault.type==='multiple')return response(u,{posts:[actual,actual]});
    if(putFault.type==='http206')return response(u,{posts:[actual]},206);
    if(putFault.type==='http302')return response(u,{posts:[actual]},302);
    if(putFault.type==='duplicateKey'){const r=new Response('{"posts":[],"posts":'+JSON.stringify([actual])+'}',{status:200,headers:{'content-type':'application/json'}});Object.defineProperty(r,'url',{value:String(u)});return r;}
    if(putFault.type==='wrongUrl'){const r=response(new URL(SITE+'/unexpected'),{posts:[actual]});return r;}
   }
   return response(u,{posts:[actual]});
  }
  assert.equal(opts.method,'GET');assert.equal(opts.body,undefined);reads.push(resource);
  if(resource==='site/')return response(u,{site:{url:SITE}});
  if(resource==='tags/'){
   const source=q.get('filter').slice(6,-1),t=bySource.get(source);assert(t);
   const i=targets.indexOf(t),n=(sourceReads.get(i)??0)+1;sourceReads.set(i,n);
   if(lateFault&&n===2&&i===lateFault.index)lateFault.change(posts.get(t.binding.ghostPostId));
   const existing=[...posts.values()].some(p=>names(p).includes(source));
   return response(u,{tags:existing?[{name:source,slug:sourceSlug(source)}]:[]});
  }
  if(resource==='posts/'){
   const filter=q.get('filter');
   if(filter.startsWith('tag:')){const t=byTagSlug.get(filter.slice(4));assert(t);const p=posts.get(t.binding.ghostPostId);return postList(u,q,names(p).includes(projectionLookupTag(t.prepared.projection.identityTags))?[p]:[]);}
   const id=/^id:'([0-9a-f]{24})'\+status:published\+visibility:public(?:\+tag:.*)?$/.exec(filter)?.[1];assert(id&&posts.has(id));
   const p=posts.get(id);return postList(u,q,p.status==='published'&&p.visibility==='public'?[p]:[]);
  }
  if(resource.startsWith('posts/slug/')){const slug=resource.split('/')[2],t=bySlug.get(slug);assert(t);return postList(u,q,[posts.get(t.binding.ghostPostId)]);}
  if(resource.startsWith('pages/slug/')){
   const slug=resource.split('/')[2];assert(bySlug.has(slug));assert.equal(q.get('fields'),'id,slug,status,visibility');
   if(collision&&slug===target.slug)return response(u,{pages:[{id:'f'.repeat(24),slug,status:'published',visibility:'public'}]});
   if(pageFault&&slug===target.slug){
    if(pageFault==='html'){const r=new Response('<html>generic proxy not found</html>',{status:404,headers:{'content-type':'text/html'}});Object.defineProperty(r,'url',{value:String(u)});return r;}
    if(pageFault==='untyped')return response(u,{errors:[{message:'generic not found'}]},404);
    if(pageFault==='wrongType')return response(u,{errors:[{message:'generic not found',type:'InternalServerError'}]},404);
    if(pageFault==='duplicate'){const r=new Response('{"errors":[],"errors":[{"type":"NotFoundError","message":"fixture not found"}]}',{status:404,headers:{'content-type':'application/json'}});Object.defineProperty(r,'url',{value:String(u)});return r;}
    if(pageFault==='multiple')return response(u,{errors:[{message:'generic not found',type:'NotFoundError'},{message:'another error',type:'NotFoundError'}]},404);
    if(pageFault==='conflictingType')return response(u,{errors:[{message:'not found',type:'NotFoundError',errorType:'InternalServerError'}]},404);
    if(pageFault==='legacyTyped')return response(u,{errors:[{message:'not found',errorType:'NotFoundError'}]},404);
   }
   return response(u,{errors:[{message:'fixture absent',type:'NotFoundError'}]},404);
  }
  if(resource.startsWith('posts/')){
   const id=resource.split('/')[1],i=targets.findIndex(t=>t.binding.ghostPostId===id);assert(i>=0);const n=(postReads.get(i)??0)+1;postReads.set(i,n);
   if(aggregateFault&&i===0&&n===2&&writes.length===12){const p=posts.get(id);p.lexical+='fixture drift';p.updated_at='2026-12-31T00:00:00.000Z';}
   return postList(u,q,[posts.get(id)]);
  }
  assert.fail('unexpected Ghost scope');
 };
 const assetMap=new Map();
 for(const t of targets){assetMap.set(t.binding.featureImage.publicUrl,{bytes:coverBytes,mime:'image/png'});for(const a of t.prepared.assetPlans){
  const bytes=execFileSync('/usr/bin/git',['-C',root,'show',t.binding.priorAssetCarrier+':'+a.ref]);assetMap.set(a.url,{bytes,mime:a.ref.endsWith('.svg')?'image/svg+xml':'image/png'});
 }}
 const publicFetch=async(raw,opts)=>{
  const u=String(raw),proof=assetMap.get(u);assert(proof);assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.headers,undefined);
  assetReads.push(u);const bad=assetFault&&assetFault(u),r=new Response(bad?Buffer.from('wrong-public-bytes'):proof.bytes,{status:200,headers:{'content-type':proof.mime}});Object.defineProperty(r,'url',{value:u});return r;
 };
 return {targets,original,posts,writes,reads,sourceReads,postReads,assetReads,access:createMigrationGhostAccess({key:fakeKey,targets,fetchImpl}),publicFetch};
}
function assertNoPublicLeak(report,fixture){
 const text=JSON.stringify(report);assert(!text.includes(SITE));assert(!text.includes('fixture timeout'));assert(!text.includes('updated_at'));assert(!text.includes('lexical'));assert(!text.includes('#ox0-'));assert(!text.includes('#blog-list-'));
 for(const t of fixture.targets)assert(!text.includes('"'+t.binding.ghostPostId+'"'));assert.equal(report.activationAuthorized,false);
}
function run(f,priorRoot,authority=async()=>{}){return migratePreparedBindings({repoRoot:root,priorRoot,targets:f.targets,access:f.access,assertFreshAuthority:authority,fetchImpl:f.publicFetch});}

test('exact owner confirmation is bound to first protected-main dispatch, source/prior/registry/scope',()=>{
 const sha='a'.repeat(40),confirm=requiredConfirmation(sha),env={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:REPOSITORY,GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:sha,OX0_MIGRATION_SOURCE_SHA:sha,OX0_MIGRATION_CONFIRMATION:confirm};
 const input={inputs:{source_sha:sha,confirmation:confirm}};assert.equal(requireMigrationContext(env,input),sha);assert(confirm.includes(PRIOR)&&confirm.includes(REGISTRY_SHA)&&confirm.includes(SCOPE_SHA));
 for(const changed of [{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_REF:'refs/heads/other'},{GITHUB_REPOSITORY:'other/project'},{GITHUB_EVENT_NAME:'push'},{GITHUB_SHA:'0'.repeat(40)},{OX0_MIGRATION_SOURCE_SHA:'b'.repeat(40)},{OX0_MIGRATION_CONFIRMATION:'wrong'}])assert.throws(()=>requireMigrationContext({...env,...changed},input),/NOT_APPROVED/);
 for(const inputs of [{source_sha:sha,confirmation:'wrong'},{...input.inputs,post_id:'fixture'},{source_sha:'b'.repeat(40),confirmation:confirm}])assert.throws(()=>requireMigrationContext(env,{inputs}),/NOT_APPROVED/);
});


test('both exact migration shell main gates reject failed transport, partial/redirect and wrong ref/type before credentials',async()=>{
 const scratch=await mkdtemp(path.join(tmpdir(),'ox0-migration-main-shell-')),sha='a'.repeat(40);
 try{
  const workflow=path.join(root,'.github/workflows/article-binding-migration.yml');
  await writeFile(path.join(scratch,'curl'),'#!/bin/sh\nprintf "%s\\n%s" "$FIXTURE_BODY" "$FIXTURE_HTTP"\nexit "$FIXTURE_EXIT"\n',{mode:0o700});
  await writeFile(path.join(scratch,'git'),'#!/bin/sh\nprintf "%s\\n" "$OX0_MIGRATION_SOURCE_SHA"\n',{mode:0o700});
  const exact={ref:'refs/heads/main',object:{type:'commit',sha}};
  for(const label of ['Verify exact current main before checkout','Reverify exact current main immediately before migration']){
   const script=execFileSync('/usr/bin/ruby',['-ryaml','-e','w=YAML.safe_load(File.read(ARGV[0]));print(w["jobs"]["migrate"]["steps"].find{|s|s["name"]==ARGV[1]}["run"])',workflow,label],{encoding:'utf8'});
   for(const [body,http,code,expected] of [[exact,'200','0',true],[exact,'206','0',false],[exact,'302','0',false],[exact,'200','22',false],[exact,'200','18',false],[{...exact,ref:'refs/heads/other'},'200','0',false],[{...exact,object:{type:'tag',sha}},'200','0',false],[{...exact,object:{type:'commit',sha:'b'.repeat(40)}},'200','0',false],[null,'200','0',false]]){
    const res=spawnSync('/bin/bash',['-e','-c',script],{env:{PATH:scratch+':/usr/bin:/bin',GITHUB_TOKEN:'fixture-only',GITHUB_REPOSITORY:REPOSITORY,OX0_MIGRATION_SOURCE_SHA:sha,FIXTURE_BODY:JSON.stringify(body),FIXTURE_HTTP:http,FIXTURE_EXIT:code},encoding:'utf8'});
    assert.equal(res.status===0,expected,`${label}: fixture HTTP ${http} exit ${code}`);
   }
  }
 }finally{await rm(scratch,{recursive:true,force:true});}
});

test('local checkout guard rejects dirty, untracked, tag and wrong source without external authority',async()=>{
 const scratch=await mkdtemp(path.join(tmpdir(),'ox0-migration-checkout-')),repo=path.join(scratch,'repo');
 const base='6bcc751d64431df54a685c5ec7bcd76b07ce23ef';
 const git=(cwd,...args)=>execFileSync('/usr/bin/git',['-c','core.hooksPath=/dev/null','-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-C',cwd,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 try{
  git(scratch,'clone','--shared','--no-checkout',root,repo);git(repo,'remote','remove','origin');git(repo,'checkout','--detach',base);
  assert.doesNotThrow(()=>assertCleanMigrationCheckout(repo,base));
  await writeFile(path.join(repo,'fixture-untracked'),'fixture');assert.throws(()=>assertCleanMigrationCheckout(repo,base),/SOURCE_NOT_APPROVED/);await rm(path.join(repo,'fixture-untracked'));
  await writeFile(path.join(repo,'README.md'),'fixture change');assert.throws(()=>assertCleanMigrationCheckout(repo,base),/SOURCE_NOT_APPROVED/);git(repo,'restore','README.md');
  git(repo,'-c','tag.gpgSign=false','tag','-a','-m','fixture','fixture-tag',base);const tag=git(repo,'rev-parse','fixture-tag');assert.throws(()=>assertCleanMigrationCheckout(repo,tag),/SOURCE_NOT_APPROVED/);
  assert.throws(()=>assertCleanMigrationCheckout(repo,PRIOR),/SOURCE_NOT_APPROVED/);assert.doesNotThrow(()=>assertCleanMigrationCheckout(repo,base));
 }finally{await rm(scratch,{recursive:true,force:true});}
});

test('Page checkout supplies full history for mandatory migration tests without persisted credentials',async()=>{
 const workflow=path.join(root,'.github/workflows/page-ghost.yml');
 const checkout=JSON.parse(execFileSync('/usr/bin/ruby',['-ryaml','-rjson','-e','w=YAML.safe_load(File.read(ARGV[0]));print(JSON.generate(w["jobs"]["page"]["steps"].find{|s|s["name"]=="Check out exact authorized source"}["with"]))',workflow],{encoding:'utf8'}));
 assert.equal(checkout['fetch-depth'],0);assert.equal(checkout['persist-credentials'],false);
 assert.equal(checkout.ref,'$'+'{{ inputs.source_sha }}');
});

test('exact integrated single-parent source passes, later edit of approved path or merge is rejected',async()=>{
 const scratch=await mkdtemp(path.join(tmpdir(),'ox0-migration-integrated-')),repo=path.join(scratch,'repo');
 const base='17026024888c017f888665c76deccb0fea746ec3';
 const git=(cwd,...args)=>execFileSync('/usr/bin/git',['-c','core.hooksPath=/dev/null','-c','commit.gpgSign=false','-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-C',cwd,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 try{
  git(scratch,'clone','--shared','--no-checkout',root,repo);git(repo,'remote','remove','origin');
  // A future PR may already include unrelated Article changes. Construct
  // the controlled integration fixture from the reviewed navigation tree,
  // not the entire current HEAD, and overlay only the approved file blobs.
  git(repo,'checkout','--detach',FROZEN_MIGRATION_SOURCE);
  const unrelated='posts/fixture-unrelated-future-migration-test/article.json';
  await mkdir(path.dirname(path.join(repo,unrelated)),{recursive:true});
  await writeFile(path.join(repo,unrelated),JSON.stringify({fixture:'unrelated future Article'}));
  git(repo,'add',unrelated);git(repo,'commit','-m','synthetic unrelated future Article');
  const future=git(repo,'rev-parse','HEAD'),futureTree=git(repo,'rev-parse','HEAD^{tree}');
  const wrong=git(repo,'commit-tree',futureTree,'-p',base,'-m','synthetic wrong full future tree');
  git(repo,'checkout','--detach',wrong);
  await assert.rejects(()=>validateMigrationSource({repoRoot:repo,sourceSha:wrong}),/SOURCE_NOT_APPROVED/);
  git(repo,'checkout','--detach',base);
  git(repo,'checkout',future,'--',...MIGRATION_PATHS);
  const tree=git(repo,'write-tree');
  assert.equal(git(repo,'ls-tree',tree,'--',unrelated),'');
  const integrated=git(repo,'commit-tree',tree,'-p',base,'-m','synthetic reviewed squash');
  git(repo,'checkout','--detach',integrated);
  assert.equal((await validateMigrationSource({repoRoot:repo,sourceSha:integrated})).targets.length,12);
  const allowed='docs/approved-binding-migration.md',doc=path.join(repo,allowed),original=await readFile(doc,'utf8');
  await writeFile(doc,original+'\nInert later fixture.\n');git(repo,'add',allowed);git(repo,'commit','-m','later same allowed path');
  const later=git(repo,'rev-parse','HEAD');
  await assert.rejects(()=>validateMigrationSource({repoRoot:repo,sourceSha:later}),/SOURCE_NOT_APPROVED/);
  const merge=git(repo,'commit-tree',tree,'-p',base,'-p',later,'-m','synthetic multiple parent');
  git(repo,'checkout','--detach',merge);await assert.rejects(()=>validateMigrationSource({repoRoot:repo,sourceSha:merge}),/SOURCE_NOT_APPROVED/);
 }finally{await rm(scratch,{recursive:true,force:true});}
});

test('registry and fresh scope hashes fail closed for duplicate, missing, foreign or altered authority',async()=>{
 const scratch=await mkdtemp(path.join(tmpdir(),'ox0-migration-pinned-input-'));
 try{
  await mkdir(path.join(scratch,'scripts'));const registry=frozenMigrationFile(root,'published-bindings.json'),scope=frozenMigrationFile(root,'scripts/approved-binding-migration-evidence.json'),priorEvidence=frozenMigrationFile(root,'scripts/approved-prior-inspection-evidence.json');
  await writeFile(path.join(scratch,'scripts/approved-binding-migration-evidence.json'),scope);await writeFile(path.join(scratch,'scripts/approved-prior-inspection-evidence.json'),priorEvidence);
  for(const mutate of [r=>r.entries.pop(),r=>r.entries.push(r.entries[0]),r=>{r.entries[0].ghostPostId='f'.repeat(24);},r=>{r.entries[0].articleId='other';}]){
   const r=JSON.parse(registry);mutate(r);await writeFile(path.join(scratch,'published-bindings.json'),JSON.stringify(r));await assert.rejects(()=>loadMigrationEvidence(scratch),/SOURCE_NOT_APPROVED/);
  }
  await writeFile(path.join(scratch,'published-bindings.json'),registry);const q=JSON.parse(scope);q.targets[0].identityDigest='0'.repeat(64);await writeFile(path.join(scratch,'scripts/approved-binding-migration-evidence.json'),JSON.stringify(q));await assert.rejects(()=>loadMigrationEvidence(scratch),/SOURCE_NOT_APPROVED/);
 }finally{await rm(scratch,{recursive:true,force:true});}
});
function fixtureStateDigest(p){
 const value={id:p.id,url:p.url,slug:p.slug,status:p.status,visibility:p.visibility,publishedAt:p.published_at,version:p.updated_at,tags:names(p),title:p.title,lexical:p.lexical,custom_excerpt:p.custom_excerpt??null,feature_image:p.feature_image??null,feature_image_alt:p.feature_image_alt??null,featured:p.featured,canonical_url:p.canonical_url??null};
 return createHash('sha256').update('ox0-binding-migration-private-state-v1\0'+JSON.stringify(value)).digest('hex');
}
async function sealFixture(f){
 const records=[];for(const t of f.targets){const old=(await f.access.readLegacy(t)).content;
  const desired={title:old.title,slug:old.slug,lexical:old.lexical,custom_excerpt:old.custom_excerpt,feature_image:old.feature_image,feature_image_alt:old.feature_image_alt,featured:old.featured,visibility:old.visibility,status:old.status,canonical_url:old.canonical_url,tags:[...t.prepared.projection.tags,t.locale==='ko-KR'?'#blog-list-ko':'#blog-list-en']};
  records.push({t,old,desired,digest:fixtureStateDigest(old)});
 }f.access.sealPreflight(records);return records;
}

test('hash-pinned real registry/historical source, then exact mock Ghost HTTP migration',async t=>{
 const evidence=await loadFrozenMigrationEvidence(root);assert.equal(evidence.targets.length,12);assert.equal(evidence.assets.size,15);
 assert.equal(evidence.targets.filter(x=>x.classification==='EXACT_LEGACY').length,8);assert.equal(evidence.targets.filter(x=>x.classification==='KNOWN_STALE_PAIR').length,4);
 // Test the actual historical preparation, not a reconstructed new/current body.
 await withHistoricalMigrationTargets({repoRoot:root,evidence,client:{getPublicationSiteOrigin:async()=>SITE}},async({priorRoot,targets:real})=>{
  assert.equal(real.length,12);assert(real.every(t=>t.prepared.assetPlans.length>0));
  await t.test('all twelve exact historical records verified with actual body hashes and tag-only CAS PUTs',async()=>{
   const f=fixture(real,{bodyAssets:true});const r=await run(f,priorRoot);assertNoPublicLeak(r,f);assert.equal(r.status,'VERIFIED');assert.deepEqual(f.writes,[0,1,2,3,4,5,6,7,8,9,10,11]);assert.equal(r.counts.verified,12);assert(f.assetReads.some(u=>u.startsWith('https://raw.githubusercontent.com/')));
   for(const [id,old] of f.original){const now=f.posts.get(id),{tags,updated_at,...other}=now,{tags:prevTags,updated_at:prevUpdated,...before}=old;assert(same(other,before));assert(!tags.some(x=>x.startsWith('#ox0-')));assert(tags.at(-1)==='#blog-list-ko'||tags.at(-1)==='#blog-list-en');assert.notEqual(updated_at,prevUpdated);}
  });
  for(const [label,change] of [
   ['wrong original date',p=>{p.published_at='2025-01-01T00:00:00.000Z';}],['private post',p=>{p.visibility='members';}],['unpublished post',p=>{p.status='draft';}],['wrong URI',p=>{p.url=SITE+'/different/';}],['wrong bound identity',p=>{p.id='e'.repeat(24);}],
   ['unknown old tag',p=>{p.tags.push('#ox0-unexpected');}],['duplicate old tag',p=>{p.tags.push(p.tags.at(-1));}],['old tag order changed',p=>{[p.tags[0],p.tags[1]]=[p.tags[1],p.tags[0]];}],['mixed migrated language tag',p=>{p.tags.push('#blog-list-ko');}],['already migrated',p=>{p.tags=p.tags.filter(x=>!x.startsWith('#ox0-'));p.tags.push('#blog-list-ko');}],
   ['page collision',(_p,c)=>c.collision()],['only one stale evidence value',(p,c)=>{const a=c.targets[2];c.posts.get(a.binding.ghostPostId).tags=c.posts.get(a.binding.ghostPostId).tags.map(x=>x.startsWith('#ox0-revision-')?'#ox0-revision-'+a.prepared.sourceFingerprint.slice(7):x);}],
   ['unapproved stale non-B2/B3 pattern',p=>{p.tags=p.tags.map(x=>x.startsWith('#ox0-revision-')?'#ox0-revision-'+'7'.repeat(64):x.startsWith('#ox0-sync:')?'#ox0-sync:'+'8'.repeat(64):x);}],
   ...['title','lexical','custom_excerpt','feature_image','feature_image_alt','canonical_url'].map(k=>[k+' drift',p=>{p[k]='fixture changed';}]),['featured drift',p=>{p.featured=!p.featured;}],['slug drift',p=>{p.slug='different';}]
  ])await t.test('global preflight refuses '+label,async()=>{const f=fixture(real,{initialFault:change});const r=await run(f,priorRoot);assertNoPublicLeak(r,f);assert.equal(r.status,'STOPPED');assert.equal(f.writes.length,0);});
  for(const pageFault of ['html','untyped','wrongType','duplicate','multiple','conflictingType'])await t.test('page absence rejects '+pageFault+' 404 before any PUT',async()=>{const f=fixture(real,{pageFault});const r=await run(f,priorRoot);assertNoPublicLeak(r,f);assert.equal(r.status,'STOPPED');assert.equal(f.writes.length,0);});
  await t.test('documented Ghost errorType NotFoundError is recognized as exact page absence',async()=>{const f=fixture(real,{pageFault:'legacyTyped'});assert.equal((await run(f,priorRoot)).status,'VERIFIED');assert.equal(f.writes.length,12);});
  await t.test('cover delivery mismatch blocks all writes',async()=>{const f=fixture(real,{assetFault:u=>u.startsWith(SITE)});assert.equal((await run(f,priorRoot)).status,'STOPPED');assert.equal(f.writes.length,0);});
  await t.test('historical Raw body bytes mismatch blocks all writes',async()=>{const f=fixture(real,{bodyAssets:true,assetFault:u=>u.startsWith('https://raw.githubusercontent.com/')});assert.equal((await run(f,priorRoot)).status,'STOPPED');assert.equal(f.writes.length,0);});
  for(const [label,change] of [['changed CAS version',p=>{p.updated_at='2026-12-29T00:00:01.000Z';}],['same-version content drift',p=>{p.title='fixture changed';}],['same-version old tags drift',p=>{p.tags.push('unreviewed subject');}]])await t.test('next target '+label+' stops after confirmed prefix',async()=>{
   const f=fixture(real,{lateFault:{index:1,change}});const r=await run(f,priorRoot);assertNoPublicLeak(r,f);assert.equal(r.status,'STOPPED');assert.deepEqual(f.writes,[0]);assert.equal(r.results[0].state,'VERIFIED');assert.equal(r.results[1].state,'NOT_ATTEMPTED');assert(r.results.slice(2).every(x=>x.state==='NOT_ATTEMPTED'));
  });
  await t.test('main advances before first PUT',async()=>{const f=fixture(real);let count=0;const r=await run(f,priorRoot,async()=>{if(++count===2)throw Error('fixture stale main');});assertNoPublicLeak(r,f);assert.equal(r.status,'STOPPED');assert.equal(f.writes.length,0);});
  for(const type of ['timeout','wrongAck','multiple','http206','http302','duplicateKey','wrongUrl'])await t.test('sent second PUT with '+type+' remains reconciliation-required, no sibling',async()=>{
   const f=fixture(real,{putFault:{index:1,type}});const r=await run(f,priorRoot);assertNoPublicLeak(r,f);assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.deepEqual(f.writes,[0,1]);assert.equal(r.results[0].state,'VERIFIED');assert.equal(r.results[1].state,'RECONCILIATION_REQUIRED');assert(r.results.slice(2).every(x=>x.state==='NOT_ATTEMPTED'));
  });
  await t.test('later aggregate detects earlier record drift without more writes',async()=>{const f=fixture(real,{aggregateFault:true});const r=await run(f,priorRoot);assertNoPublicLeak(r,f);assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.equal(f.writes.length,12);assert.equal(r.results[0].state,'RECONCILIATION_REQUIRED');});
  await t.test('sealed transport refuses wrong ID, ordinal, version or target tags and cannot replay before readback',async()=>{
   const f=fixture(real);const records=await sealFixture(f),first=records[0],second=records[1];
   await assert.rejects(()=>f.access.update(first.t,first.old,first.desired,()=>assert.fail('unfresh dispatch')));
   await f.access.readLegacy(first.t);const mark=()=>assert.fail('invalid dispatch');
   await assert.rejects(()=>f.access.update({...first.t,binding:{...first.t.binding,ghostPostId:'e'.repeat(24)}},first.old,first.desired,mark));
   await assert.rejects(()=>f.access.update(second.t,second.old,second.desired,mark));
   await assert.rejects(()=>f.access.update(first.t,{...first.old,updated_at:'2026-12-29T00:00:01.000Z'},first.desired,mark));
   await assert.rejects(()=>f.access.update(first.t,first.old,{...first.desired,tags:['#blog-list-en']},mark));
   assert.equal(f.writes.length,0);let attempted=0;
   await f.access.update(first.t,first.old,first.desired,()=>{attempted++;});assert.equal(attempted,1);assert.deepEqual(f.writes,[0]);
   assert.throws(()=>f.access.complete(first.t));
   await assert.rejects(()=>f.access.update(first.t,first.old,first.desired,mark));
   await assert.rejects(()=>f.access.readLegacy(second.t));
   await f.access.readMigrated(first.t);f.access.complete(first.t);
   await assert.rejects(()=>f.access.update(first.t,first.old,first.desired,mark));assert.deepEqual(f.writes,[0]);
  });
  await t.test('unsealed transport cannot mutate',async()=>{const f=fixture(real),first=f.targets[0];await assert.rejects(()=>f.access.update(first,f.posts.get(first.binding.ghostPostId),{tags:[...first.prepared.projection.tags,'#blog-list-ko']},()=>assert.fail('must not dispatch')));assert.equal(f.writes.length,0);});
 });
});
