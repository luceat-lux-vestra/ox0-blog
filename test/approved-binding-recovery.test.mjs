import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHtmlCardLexical } from '../src/lexical.mjs';
import { projectionLookupTag, projectionSnapshotHash, replaceProjectionPublisherTags } from '../src/projection-managed-state.mjs';
import { SITE, PRIOR, REPOSITORY, withHistoricalMigrationTargets } from '../src/approved-binding-migration-source.mjs';
import {loadFrozenMigrationEvidence,openFrozenBindingEngine} from './helpers/frozen-binding-migration-evidence.mjs';
import { ORIGINAL_SOURCE, INCIDENT_RUN, assertRecoveryReceipt, requireRecoveryContext, requiredRecoveryConfirmation, validateRecoverySource } from '../src/approved-binding-recovery-source.mjs';

const root=process.cwd(), hash=bytes=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
const historicalEngine=await openFrozenBindingEngine(root,'recovery');
const {createRecoveryGhostAccess,recoverPreparedBindings,diagnosticFirstDigests}=historicalEngine.engine;test.after(historicalEngine.close);
const fakeKey='fixture:0123456789abcdef0123456789abcdef';
const names=p=>p.tags.map(t=>typeof t==='string'?t:t.name);
const seoFields=['meta_title','meta_description','og_title','og_description','og_image','twitter_title','twitter_description','twitter_image'];
const oldVersion='2026-12-30T00:00:00.000Z'; // after every pinned publication instant
const modernTags=t=>[...t.prepared.projection.tags,t.locale==='ko-KR'?'#blog-list-ko':'#blog-list-en'];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const fakeDigest=id=>createHash('sha256').update('ox0-prior-inspection-v1\0'+id).digest('hex');
const relation=name=>({id:createHash('sha256').update(name).digest('hex').slice(0,24),name,slug:name.startsWith('#')?'hash-'+name.slice(1).toLowerCase().replace(/:/g,'-'):name.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''),visibility:name.startsWith('#')?'internal':'public'});
function fixtureResponse(url,body,status=200,contentType='application/json'){
 const reply=new Response(body,{status,headers:{'content-type':contentType}});
 Object.defineProperty(reply,'url',{value:String(url)});
 return reply;
}
const response=(url,value,status=200)=>fixtureResponse(url,JSON.stringify(value),status);
const clone=structuredClone;
function useFixtureTargets(real,{bodyAssets}){
 const coverBytes=Buffer.from('synthetic-public-cover-bytes-only');
 const deliveryFingerprint=hash(coverBytes);
 const targets=real.map((target,index)=>{
  const ghostPostId=(index+1).toString(16).padStart(24,'0');
  const featureImage={...target.binding.featureImage,deliveryFingerprint};
  const prepared={...target.prepared,assetPlans:bodyAssets?target.prepared.assetPlans:[]};
  return {...target,prepared,binding:{...target.binding,ghostPostId,featureImage},identityDigest:fakeDigest(ghostPostId)};
 });
 return {targets,coverBytes};
}
function oldRecord({prepared,binding,slug,classification}){
 const {projection:p}=prepared;
 const metadata={
  id:binding.ghostPostId,slug,url:binding.publicUrl,status:'published',visibility:'public',
  published_at:binding.publishedAt,updated_at:oldVersion,title:p.title,
  lexical:createHtmlCardLexical(prepared.compiledDocument.htmlFragment),custom_excerpt:p.excerpt??null,
  feature_image:binding.featureImage.publicUrl,feature_image_alt:p.featureImageAlt??null,
  featured:p.featured,canonical_url:p.canonicalUrl??null,tags:[...p.tags],
  ...Object.fromEntries(seoFields.map(key=>[key,null]))
 };
 const stale=classification==='KNOWN_STALE_PAIR';
 const sync=stale?'5'.repeat(64):projectionSnapshotHash(metadata);
 const sourceFingerprint=stale?'sha256:'+'4'.repeat(64):prepared.sourceFingerprint;
 metadata.tags=replaceProjectionPublisherTags(metadata.tags,p.identityTags,sync,{sourceFingerprint}).map(relation);
 return metadata;
}
// Separately model ACK corruption (return only) and committed-record drift
// (mutate actual, with an independent ACK copy where the scenario requires it).
function postAck(url,actual,fault){
 const ack=post=>response(url,{posts:[post]});
 const wrongField=(mode,value)=>{const copy=clone(actual);if(mode==='delete')delete copy[fault.field];else copy[fault.field]=value;return ack(copy);};
 const driftAfterAck=change=>{const copy=clone(actual);change(actual);return ack(copy);};
 const changeTagId=post=>{post.tags.at(-1).id='f'.repeat(24);return post;};
 const alternatives={
  timeout:()=>{throw Error('fixture timeout; private diagnostics not public');},
  wrongAck:()=>ack({...actual,title:'fixture drift'}),
  competingAckEnvelope:()=>response(url,{posts:[actual],errors:[{message:'fixture contradictory ACK'}]}),
  wrongTagAck:()=>ack({...actual,tags:[...actual.tags].reverse()}),
  tagIdAckDrift:()=>ack(changeTagId(clone(actual))),
  subjectIdDrift:()=>{actual.tags[0].id='f'.repeat(24);return ack(actual);},
  badLanguageRelation:()=>{actual.tags.at(-1).visibility='public';return ack(actual);},
  missingOptionalAck:()=>wrongField('delete'),
  missingOptionalReadback:()=>driftAfterAck(post=>{delete post[fault.field];}),
  wrongOptionalTypeAck:()=>wrongField('assign',7),
  wrongReadback:()=>driftAfterAck(post=>{post.tags=[...post.tags].reverse();}),
  seoDrift:()=>driftAfterAck(post=>{post.meta_title='fixture unexpected SEO';}),
  retrograde:()=>{actual.updated_at='2026-12-28T00:00:00.000Z';return ack(actual);},
  multiple:()=>response(url,{posts:[actual,actual]}),
  http206:()=>response(url,{posts:[actual]},206),
  http302:()=>response(url,{posts:[actual]},302),
  duplicateKey:()=>fixtureResponse(url,'{"posts":[],"posts":'+JSON.stringify([actual])+'}'),
  wrongUrl:()=>response(new URL(SITE+'/unexpected'),{posts:[actual]})
 };
 return fault&&Object.hasOwn(alternatives,fault.type)?alternatives[fault.type]():ack(actual);
}
function pageAbsence(url,fault){
 const notFound=(message,properties={})=>({message,...properties});
 const cases={
  untyped:[notFound('generic not found')],
  wrongType:[notFound('generic not found',{type:'InternalServerError'})],
  multiple:[notFound('generic not found',{type:'NotFoundError'}),notFound('another error',{type:'NotFoundError'})],
  conflictingType:[notFound('not found',{type:'NotFoundError',errorType:'InternalServerError'})],
  legacyTyped:[notFound('not found',{errorType:'NotFoundError'})]
 };
 if(fault==='html')return fixtureResponse(url,'<html>generic proxy not found</html>',404,'text/html');
 if(fault==='duplicate')return fixtureResponse(url,'{"errors":[],"errors":[{"type":"NotFoundError","message":"fixture not found"}]}',404);
 const errors=Object.hasOwn(cases,fault)?cases[fault]:[notFound('fixture absent',{type:'NotFoundError'})];
 return response(url,{errors},404);
}
function publicAssetFixture(targets,coverBytes,assetFault,assetReads){
 const proofs=targets.flatMap(({binding,prepared})=>[
  [binding.featureImage.publicUrl,{bytes:coverBytes,mime:'image/png'}],
  ...prepared.assetPlans.map(({url,ref})=>[url,{
   bytes:execFileSync('/usr/bin/git',['-C',root,'show',binding.priorAssetCarrier+':'+ref]),
   mime:ref.endsWith('.svg')?'image/svg+xml':'image/png'
  }])
 ]);
 const assets=new Map(proofs);
 return async(raw,options)=>{
  const url=String(raw),proof=assets.get(url);assert(proof);
  assert.equal(options.method,'GET');assert.equal(options.credentials,'omit');
  assert.equal(options.redirect,'error');assert.equal(options.headers,undefined);
  assetReads.push(url);
  const payload=assetFault&&assetFault(url)?Buffer.from('wrong-public-bytes'):proof.bytes;
  return fixtureResponse(url,payload,200,proof.mime);
 };
}
function fixture(real,{bodyAssets=false,firstFault=null,initialFault=null,lateFault=null,assetFault=null,putFault=null,aggregateFault=false,pageFault=null,sameTimestamp=true,firstDriftAt=null,lastLegacyFault=null,envelopeFault=null}={}){
 const {targets,coverBytes}=useFixtureTargets(real,{bodyAssets});
 const posts=new Map(targets.map(t=>[t.binding.ghostPostId,oldRecord(t)]));
 const firstTarget=targets[0],first=posts.get(firstTarget.binding.ghostPostId);first.tags=modernTags(firstTarget).map(relation);const firstProof=diagnosticFirstDigests(first);if(firstFault)firstFault(first,firstTarget);
 if(lastLegacyFault)lastLegacyFault(posts.get(targets[11].binding.ghostPostId),targets[11]);
 const original=clone([...posts]),bySlug=new Map(targets.map(t=>[t.slug,t]));
 const bySource=new Map(targets.map(t=>[projectionLookupTag(t.prepared.projection.identityTags),t]));
 const sourceSlug=s=>'hash-'+s.slice(1);
 const byTagSlug=new Map([...bySource.entries()].map(([s,t])=>[sourceSlug(s),t]));
 const writes=[],reads=[],assetReads=[],sourceReads=new Map(),postReads=new Map();let collision=false;
 const target=targets[1],pick=()=>posts.get(target.binding.ghostPostId);
 const fields=(p,q)=>{if(!p)return null;const out=Object.fromEntries((q.get('fields')??'').split(',').filter(k=>Object.hasOwn(p,k)).map(k=>[k,clone(p[k])]));if(q.get('include')==='tags')out.tags=clone(p.tags);return out;};
 if(initialFault)initialFault(pick(),{targets,posts,collision:()=>{collision=true;}});
 const pagination=array=>({pagination:{page:1,limit:2,pages:array.length?1:0,total:array.length,next:null,prev:null}});
 function postList(url,q,array){
  const browse=new URL(url).pathname==='/ghost/api/admin/posts/',payload={posts:array.map(p=>fields(p,q)),...(browse?{meta:pagination(array)}:{})};
  const id=q.get('filter')?.match(/^id:'([a-f0-9]{24})'/)?.[1];
  const firstRead=id===targets[0].binding.ghostPostId;
  if(envelopeFault==='firstTotalTwo'&&firstRead)payload.meta.pagination.total=2;
  if(envelopeFault==='firstMissingMeta'&&firstRead)delete payload.meta;
  if(envelopeFault==='firstNextPage'&&firstRead)payload.meta.pagination.next=2;
  if(envelopeFault==='firstWrongLimitType'&&firstRead)payload.meta.pagination.limit='2';
  if(envelopeFault==='firstCompetingErrors'&&firstRead)payload.errors=[{message:'fixture contradictory result'}];
  if(envelopeFault==='firstDetailMeta'&&!browse&&new URL(url).pathname==='/ghost/api/admin/posts/'+targets[0].binding.ghostPostId+'/')payload.meta=pagination(array);
  if(envelopeFault==='legacyBrowseTotalTwo'&&q.get('filter')?.startsWith('tag:'))payload.meta.pagination.total=2;
  if(envelopeFault==='legacyContentTotalTwo'&&id===targets[1].binding.ghostPostId&&!writes.includes(1))payload.meta.pagination.total=2;
  if(envelopeFault==='postWriteBrowseTotalTwo'&&id===targets[1].binding.ghostPostId&&writes.includes(1))payload.meta.pagination.total=2;
  return response(url,payload);
 }
 const fetchImpl=async(raw,opts)=>{
  const u=new URL(raw),resource=u.pathname.replace('/ghost/api/admin/',''),q=u.searchParams;
  assert.equal(u.origin,SITE);assert.equal(opts.redirect,'error');assert.equal(opts.headers['Accept-Version'],'v6.0');
  assert(opts.headers.Authorization.startsWith('Ghost '));
  if(opts.method==='PUT'){
   assert.equal(resource.startsWith('posts/'),true);const id=resource.split('/')[1],i=targets.findIndex(t=>t.binding.ghostPostId===id);assert(i>=1,'first record must never receive a PUT');
   assert.equal(q.toString(),'formats=lexical');const body=JSON.parse(opts.body);assert.deepEqual(Object.keys(body),['posts']);assert.equal(body.posts.length,1);
   const record=body.posts[0];assert.deepEqual(Object.keys(record).sort(),['tags','updated_at']);
   const old=posts.get(id);assert.equal(record.updated_at,old.updated_at);assert.deepEqual(record.tags,[...targets[i].prepared.projection.tags,targets[i].locale==='ko-KR'?'#blog-list-ko':'#blog-list-en']);
   writes.push(i);const actual={...old,tags:record.tags.map(name=>old.tags.find(t=>t.name===name)??relation(name)),updated_at:sameTimestamp?old.updated_at:'2026-12-30T00:00:'+String(i+1).padStart(2,'0')+'.000Z'};posts.set(id,actual);
   return postAck(u,actual,putFault?.index===i?putFault:null);
  }
  assert.equal(opts.method,'GET');assert.equal(opts.body,undefined);reads.push(resource);
  const postFor=t=>posts.get(t.binding.ghostPostId);
  const counted=(ledger,ordinal)=>{const count=(ledger.get(ordinal)??0)+1;ledger.set(ordinal,count);return count;};
  // Route handlers preserve the separate browse/detail envelope, late source
  // drift and repeat-read drift; unknown HTTP paths still fail the fixture.
  function readSourceTags(){
   const source=q.get('filter').slice(6,-1),t=bySource.get(source);assert(t);
   const ordinal=targets.indexOf(t),count=counted(sourceReads,ordinal);
   if(lateFault?.index===ordinal&&count===2)lateFault.change(postFor(t));
   const existing=[...posts.values()].some(p=>names(p).includes(source));
   const tags=existing?[{name:source,slug:sourceSlug(source)}]:[],meta=pagination(tags);
   if(envelopeFault==='legacyTagTotalTwo')meta.pagination.total=2;
   return response(u,{tags,meta});
  }
  function browsePosts(){
   const filter=q.get('filter');
   if(filter.startsWith('tag:')){
    const t=byTagSlug.get(filter.slice(4));assert(t);
    const post=postFor(t),source=projectionLookupTag(t.prepared.projection.identityTags);
    return postList(u,q,names(post).includes(source)?[post]:[]);
   }
   const match=/^id:'([0-9a-f]{24})'\+status:published\+visibility:public(?:\+tag:.*)?$/.exec(filter);
   assert(match&&posts.has(match[1]));
   const post=posts.get(match[1]),published=post.status==='published'&&post.visibility==='public';
   return postList(u,q,published?[post]:[]);
  }
  function readPostSlug(slug){const t=bySlug.get(slug);assert(t);return postList(u,q,[postFor(t)]);}
  function readPageSlug(slug){
   assert(bySlug.has(slug));assert.equal(q.get('fields'),'id,slug,status,visibility');
   const targetPage=slug===target.slug;
   if(collision&&targetPage)return response(u,{pages:[{id:'f'.repeat(24),slug,status:'published',visibility:'public'}]});
   return pageAbsence(u,targetPage?pageFault:null);
  }
  function readPostDetail(id){
   const ordinal=targets.findIndex(t=>t.binding.ghostPostId===id);assert(ordinal>=0);
   const count=counted(postReads,ordinal),post=posts.get(id);
   if(firstDriftAt&&ordinal===0&&count===firstDriftAt)post.title='fixture first drift';
   if(aggregateFault&&ordinal===1&&count===2&&writes.length===11)post.lexical+='fixture drift';
   return postList(u,q,[post]);
  }
  const routes=[
   {match:route=>route==='site/',read:()=>response(u,{site:{url:SITE}})},
   {match:route=>route==='tags/',read:readSourceTags},
   {match:route=>route==='posts/',read:browsePosts},
   {match:route=>route.startsWith('posts/slug/'),read:()=>readPostSlug(resource.split('/')[2])},
   {match:route=>route.startsWith('pages/slug/'),read:()=>readPageSlug(resource.split('/')[2])},
   {match:route=>route.startsWith('posts/'),read:()=>readPostDetail(resource.split('/')[1])}
  ];
  const route=routes.find(({match})=>match(resource));
  assert(route,'unexpected Ghost scope');
  return route.read();
 };
 const publicFetch=publicAssetFixture(targets,coverBytes,assetFault,assetReads);
 const rawTargets=targets.map(({prepared,...t})=>t);
 return {targets,original,posts,writes,reads,sourceReads,postReads,assetReads,access:createRecoveryGhostAccess({key:fakeKey,targets:rawTargets,firstProof,fetchImpl}),publicFetch};
}
function assertNoPublicLeak(report,fixture){
 const text=JSON.stringify(report);assert(!text.includes(SITE));assert(!text.includes('fixture timeout'));assert(!text.includes('updated_at'));assert(!text.includes('lexical'));assert(!text.includes('#ox0-'));assert(!text.includes('#blog-list-'));
 for(const t of fixture.targets)assert(!text.includes('"'+t.binding.ghostPostId+'"'));assert.equal(report.activationAuthorized,false);
}
function run(f,priorRoot,authority=async()=>{}){return recoverPreparedBindings({repoRoot:root,priorRoot,targets:f.targets,access:f.access,assertFreshAuthority:authority,fetchImpl:f.publicFetch});}


test('pending source cannot authorize execution, final pins require exact context only',async()=>{
 const evidence=JSON.parse(await readFile(path.join(root,'scripts/approved-binding-recovery-evidence.json'),'utf8'));
 assert.throws(()=>requireRecoveryContext({},{}),/NOT_APPROVED/);
 // A fake arbitrary source must never pass the actual source validator.
 await assert.rejects(()=>validateRecoverySource({repoRoot:root,sourceSha:'a'.repeat(40)}));
 if(evidence.status==='PENDING_AUTHENTICATED_DIAGNOSTIC'){
  assert.throws(()=>requiredRecoveryConfirmation('a'.repeat(40)),/NOT_APPROVED/);
  assert.throws(()=>assertRecoveryReceipt(evidence,{diagnosticSource:'a'.repeat(40),firstIdentityDigest:'b'.repeat(64)}),/NOT_APPROVED/);
 }else{
  const sha='a'.repeat(40),confirmation=requiredRecoveryConfirmation(sha);
  const env={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:REPOSITORY,GITHUB_RUN_NUMBER:'1',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:sha,OX0_RECOVERY_SOURCE_SHA:sha,OX0_RECOVERY_CONFIRMATION:confirmation};
  const inputs={source_sha:sha,confirmation};assert.equal(requireRecoveryContext(env,{inputs}),sha);
  for(const changed of [{GITHUB_REF:'refs/heads/other'},{GITHUB_RUN_NUMBER:'2'},{GITHUB_RUN_NUMBER:undefined},{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_RUN_ATTEMPT:undefined},{GITHUB_EVENT_NAME:'push'},{OX0_RECOVERY_CONFIRMATION:'wrong'}])assert.throws(()=>requireRecoveryContext({...env,...changed},{inputs}),/NOT_APPROVED/);
  assert.throws(()=>requireRecoveryContext(env,{inputs:{...inputs,post_id:'fixture'}}),/NOT_APPROVED/);
 }
});

test('one-time recovery first shell rejects later run numbers and attempts before credentials',()=>{
 const workflow=path.join(root,'.github/workflows/article-binding-recovery.yml'),sha='a'.repeat(40);
 const label='Confirm exact one-time recovery scope before checkout';
 const script=execFileSync('/usr/bin/ruby',['-ryaml','-e','w=YAML.safe_load(File.read(ARGV[0]));print(w["jobs"]["recover"]["steps"].find{|s|s["name"]==ARGV[1]}["run"])',workflow,label],{encoding:'utf8'});
 const fixed={PATH:'/usr/bin:/bin',GITHUB_REPOSITORY:REPOSITORY,GITHUB_REF:'refs/heads/main',GITHUB_SHA:sha,OX0_RECOVERY_SOURCE_SHA:sha,OX0_RECOVERY_CONFIRMATION:requiredRecoveryConfirmation(sha)};
 for(const [number,attempt,expected] of [['1','1',true],['2','1',false],[undefined,'1',false],['','1',false],['1','2',false],['1',undefined,false],['1','',false]]){
  const env={...fixed,...(number===undefined?{}:{GITHUB_RUN_NUMBER:number}),...(attempt===undefined?{}:{GITHUB_RUN_ATTEMPT:attempt})};
  const result=spawnSync('/bin/bash',['-e','-c',script],{env,encoding:'utf8'});
  assert.equal(result.status===0,expected,`workflow run=${number} attempt=${attempt}`);
 }
});

test('recovery shell exact-current-main gates reject transport and scope errors',async()=>{
 const scratch=await mkdtemp(path.join(tmpdir(),'ox0-recovery-main-shell-')),sha='a'.repeat(40),workflow=path.join(root,'.github/workflows/article-binding-recovery.yml');
 try{
  await writeFile(path.join(scratch,'curl'),'#!/bin/sh\nprintf "%s\\n%s" "$FIXTURE_BODY" "$FIXTURE_HTTP"\nexit "$FIXTURE_EXIT"\n',{mode:0o700});
  await writeFile(path.join(scratch,'git'),'#!/bin/sh\nprintf "%s\\n" "$OX0_RECOVERY_SOURCE_SHA"\n',{mode:0o700});
  const exact={ref:'refs/heads/main',object:{type:'commit',sha}};
  for(const label of ['Verify exact current main before checkout','Reverify exact current main immediately before recovery']){
   const script=execFileSync('/usr/bin/ruby',['-ryaml','-e','w=YAML.safe_load(File.read(ARGV[0]));print(w["jobs"]["recover"]["steps"].find{|s|s["name"]==ARGV[1]}["run"])',workflow,label],{encoding:'utf8'});
   for(const [body,http,code,expected] of [[exact,'200','0',true],[exact,'206','0',false],[exact,'302','0',false],[exact,'200','22',false],[{...exact,ref:'refs/heads/other'},'200','0',false],[{...exact,object:{type:'tag',sha}},'200','0',false],[{...exact,object:{type:'commit',sha:'b'.repeat(40)}},'200','0',false]]){
    const result=spawnSync('/bin/bash',['-e','-c',script],{env:{PATH:scratch+':/usr/bin:/bin',GITHUB_TOKEN:'fixture-only',GITHUB_REPOSITORY:REPOSITORY,OX0_RECOVERY_SOURCE_SHA:sha,FIXTURE_BODY:JSON.stringify(body),FIXTURE_HTTP:http,FIXTURE_EXIT:code},encoding:'utf8'});
    assert.equal(result.status===0,expected,label+' fixture '+http+' '+code);
   }
  }
 }finally{await rm(scratch,{recursive:true,force:true});}
});

test('separate authenticated receipt requires exact modern first identity and every fixed proof',()=>{
 const diagnosticSource='a'.repeat(40),firstIdentityDigest='b'.repeat(64),versionDigest='c'.repeat(64),tagRelationsDigest='1'.repeat(64),seoSnapshotDigest='2'.repeat(64),immutableFieldsDigest='3'.repeat(64);
 const receipt={version:1,status:'AUTHENTICATED_FIRST_MODERN_VERIFIED',incidentRun:INCIDENT_RUN,originalMigrationSource:ORIGINAL_SOURCE,diagnosticSource,diagnosticTree:'d'.repeat(40),diagnosticRun:1234,diagnosticScopeSha256:'e'.repeat(64),diagnosticReportSha256:'f'.repeat(64),first:{classification:'MODERN_EXACT',identityDigest:firstIdentityDigest,versionDigest,tagRelationsDigest,seoSnapshotDigest,immutableFieldsDigest,exactModernTagOrder:true,immutableFieldsExact:true,publicAssetDeliveryVerified:true,boundPublicIdentity:true,publishedDateMatches:true,exactMetadataVersionStable:true,seoExact:true}};
 assert.deepEqual(assertRecoveryReceipt(receipt,{diagnosticSource,firstIdentityDigest}),{versionDigest,tagRelationsDigest,seoSnapshotDigest,immutableFieldsDigest});
 for(const mutate of [r=>r.first.classification='LEGACY_EXACT',r=>r.first.identityDigest='9'.repeat(64),r=>r.first.versionDigest='0'.repeat(64),r=>r.first.tagRelationsDigest='0'.repeat(64),r=>r.first.seoSnapshotDigest='0'.repeat(64),r=>r.first.immutableFieldsDigest='0'.repeat(64),r=>r.first.exactModernTagOrder=false,r=>r.first.immutableFieldsExact=false,r=>r.first.publicAssetDeliveryVerified=false,r=>r.first.boundPublicIdentity=false,r=>r.first.publishedDateMatches=false,r=>r.first.exactMetadataVersionStable=false,r=>r.first.seoExact=false,r=>r.diagnosticRun=INCIDENT_RUN,r=>r.diagnosticSource='9'.repeat(40),r=>r.incidentRun=123,r=>r.first.extra='unsafe']){const q=clone(receipt);mutate(q);assert.throws(()=>assertRecoveryReceipt(q,{diagnosticSource,firstIdentityDigest}),/NOT_APPROVED/);}
});

test('diagnostic shared domain digest serialization is exact and raw null/empty/relations distinguish states',()=>{
 const p={id:'a'.repeat(24),slug:'fixture',url:SITE+'/fixture/',status:'published',visibility:'public',published_at:'2026-12-25T00:00:00.000Z',updated_at:oldVersion,title:'Fixture',lexical:'{"root":{}}',custom_excerpt:null,feature_image:SITE+'/fixture.png',feature_image_alt:null,featured:false,canonical_url:null,tags:[relation('fixture'),relation('#blog-list-ko')]};
 for(const k of seoFields)p[k]=null;
 const sha=s=>createHash('sha256').update(s).digest('hex'),actual=diagnosticFirstDigests(p);
 assert.deepEqual(actual,{
  versionDigest:sha('ox0-post-diagnostic-version-v1\0'+p.updated_at),
  tagRelationsDigest:sha('ox0-post-diagnostic-tag-relations-v1\0'+JSON.stringify(p.tags.map(t=>({id:t.id,name:t.name,slug:t.slug,visibility:t.visibility})))),
  seoSnapshotDigest:sha('ox0-post-diagnostic-seo-v1\0'+JSON.stringify({meta_title:null,meta_description:null,og_title:null,og_description:null,og_image:null,twitter_title:null,twitter_description:null,twitter_image:null,canonical_url:null})),
  immutableFieldsDigest:sha('ox0-post-diagnostic-immutable-v1\0'+JSON.stringify({id:p.id,slug:p.slug,url:p.url,status:p.status,visibility:p.visibility,published_at:p.published_at,title:p.title,lexicalSha256:sha(p.lexical),custom_excerpt:p.custom_excerpt,feature_image:p.feature_image,feature_image_alt:p.feature_image_alt,featured:p.featured,canonical_url:p.canonical_url}))
 });
 const rel=clone(p);rel.tags[1].id='f'.repeat(24);assert.notEqual(diagnosticFirstDigests(rel).tagRelationsDigest,actual.tagRelationsDigest);
 const seo=clone(p);seo.meta_title='';assert.notEqual(diagnosticFirstDigests(seo).seoSnapshotDigest,actual.seoSnapshotDigest);
 const raw=clone(p);raw.custom_excerpt='';assert.notEqual(diagnosticFirstDigests(raw).immutableFieldsDigest,actual.immutableFieldsDigest);
});
test('actual historical remaining-eleven recovery HTTP fixture; first is permanently read-only',async t=>{
 const evidence=await loadFrozenMigrationEvidence(root);assert.equal(evidence.targets.length,12);
 await withHistoricalMigrationTargets({repoRoot:root,evidence,client:{getPublicationSiteOrigin:async()=>SITE}},async({priorRoot,targets:real})=>{
  for(const sameTimestamp of [true,false])await t.test('all twelve exact with only eleven '+(sameTimestamp?'same-version':'advanced-version')+' tag-only PUTs',async()=>{
   const f=fixture(real,{bodyAssets:true,sameTimestamp}),r=await run(f,priorRoot);assertNoPublicLeak(r,f);
   assert.equal(r.status,'VERIFIED');assert.deepEqual(r.counts,{total:12,readOnlyVerified:1,writeVerified:11,reconciliation:0,notAttempted:0});assert.deepEqual(f.writes,[1,2,3,4,5,6,7,8,9,10,11]);
   assert.deepEqual(f.posts.get(f.targets[0].binding.ghostPostId),f.original[0][1]);
   for(const [i,[id,old]] of f.original.entries())if(i>0){const current=f.posts.get(id),{tags,updated_at,...a}=current,{tags:oldTags,updated_at:oldVersion,...b}=old;assert.deepEqual(a,b);assert.deepEqual(tags.map(t=>t.name),modernTags(f.targets[i]));assert.deepEqual(tags.filter(t=>t.visibility==='public'),oldTags.filter(t=>t.visibility==='public'));assert.equal(updated_at===oldVersion,sameTimestamp);}
  });
  for(const [label,change] of [
   ['legacy instead of confirmed modern',(p,t)=>{p.tags=oldRecord(t).tags;}],
   ['wrong modern order',p=>{p.tags.reverse();}],['extra internal tag',p=>{p.tags.push(relation('#ox0-unexpected'));}],
   ['changed diagnostic version',p=>{p.updated_at='2026-12-29T00:00:01.000Z';}],
   ['wrong title',p=>{p.title='fixture changed';}],['wrong lexical',p=>{p.lexical+='fixture drift';}],['wrong date',p=>{p.published_at='2020-01-01T00:00:00Z';}],['unexpected explicit SEO',p=>{p.meta_title='fixture unexpected';}],
   ['publicly visible locale relation',p=>{p.tags.at(-1).visibility='public';}],
   ['wrong modern locale slug',p=>{p.tags.at(-1).slug='hash-blog-list-en';}],
   ['duplicate relation ID',p=>{p.tags.at(-1).id=p.tags[0].id;}],
   ['same-name changed relation ID',p=>{p.tags.at(-1).id='e'.repeat(24);}],
   ['SEO null/empty digest drift',p=>{p.meta_title='';}],
   ['pre-publication version',p=>{p.updated_at='2000-01-01T00:00:00.000Z';}]
  ])await t.test('first '+label+' blocks all remaining writes',async()=>{const f=fixture(real,{firstFault:change});const r=await run(f,priorRoot);assert.equal(r.status,'STOPPED');assert.equal(f.writes.length,0);assert.equal(r.counts.writeVerified,0);});
  for(const [label,change] of [['already modern',(p,t)=>{p.tags=modernTags(t).map(relation);}],['non-tag drift',p=>{p.title='fixture changed';}],['legacy tags changed',p=>{p.tags.push(relation('fixture extra'));}],['version before publication',p=>{p.updated_at='2000-01-01T00:00:00.000Z';}]])await t.test('last legacy '+label+' blocks complete preflight',async()=>{const f=fixture(real,{lastLegacyFault:change});const r=await run(f,priorRoot);assert.equal(r.status,'STOPPED');assert.equal(f.writes.length,0);});
  await t.test('first changes during recovery, completed prefix cannot authorize next sibling',async()=>{const f=fixture(real,{firstDriftAt:3}),r=await run(f,priorRoot);assert.deepEqual(f.writes,[1]);assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.equal(r.results[0].state,'RECONCILIATION_REQUIRED');assert.equal(r.results[1].state,'VERIFIED');assert.equal(r.results[2].state,'NOT_ATTEMPTED');});
  await t.test('same-name legacy relation ID changes at fresh read, no PUT',async()=>{const f=fixture(real,{lateFault:{index:1,change:p=>{p.tags[0].id='e'.repeat(24);}}}),r=await run(f,priorRoot);assert.equal(r.status,'STOPPED');assert.equal(f.writes.length,0);});
  await t.test('late legacy same-version tag drift stops after confirmed first remaining mutation',async()=>{const f=fixture(real,{lateFault:{index:2,change:p=>{p.tags.push(relation('fixture drift'));}}}),r=await run(f,priorRoot);assert.deepEqual(f.writes,[1]);assert.equal(r.status,'STOPPED');assert.equal(r.counts.readOnlyVerified,1);assert.equal(r.counts.writeVerified,1);});
  for(const type of ['timeout','wrongAck','wrongTagAck','wrongReadback','seoDrift','tagIdAckDrift','subjectIdDrift','badLanguageRelation','retrograde','http206','http302','duplicateKey','wrongUrl','multiple'])await t.test('ambiguous first remaining PUT '+type+' blocks later siblings',async()=>{const f=fixture(real,{putFault:{index:1,type}}),r=await run(f,priorRoot);assert.deepEqual(f.writes,[1]);assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.equal(r.results[1].state,'RECONCILIATION_REQUIRED');assert.equal(r.counts.readOnlyVerified,1);assert(r.results.slice(2).every(x=>x.state==='NOT_ATTEMPTED'));});
  // Actual RED on the earlier held candidate: canonical_url omitted as
  // null passed all eleven writes. Enforce own typed values across first,
  // full legacy preflight/recheck, ACK and independent post-write readback.
  for(const field of ['canonical_url','custom_excerpt','feature_image','feature_image_alt','meta_title']){
   for(const [stage,options,maxWrites] of [
    ['first',{firstFault:p=>{delete p[field];}},0],
    ['last legacy',{lastLegacyFault:p=>{delete p[field];}},0],
    ['late legacy',{lateFault:{index:1,change:p=>{delete p[field];}}},0],
    ['ACK',{putFault:{index:1,type:'missingOptionalAck',field}},1],
    ['readback',{putFault:{index:1,type:'missingOptionalReadback',field}},1],
    ['wrong type ACK',{putFault:{index:1,type:'wrongOptionalTypeAck',field}},1]
   ])await t.test('raw '+field+' '+stage+' completeness refuses incomplete state',async()=>{const f=fixture(real,options),r=await run(f,priorRoot);assert.notEqual(r.status,'VERIFIED');assert(f.writes.length<=maxWrites);assert(!f.writes.includes(0));});
  }
  for(const envelopeFault of ['firstTotalTwo','firstMissingMeta','firstNextPage','firstWrongLimitType','firstCompetingErrors','firstDetailMeta','legacyBrowseTotalTwo','legacyTagTotalTwo','legacyContentTotalTwo'])await t.test('contradictory '+envelopeFault+' exact envelope stops before writes',async()=>{
   const f=fixture(real,{envelopeFault}),r=await run(f,priorRoot);assert.equal(r.status,'STOPPED');assert.equal(f.writes.length,0);
  });
  await t.test('contradictory post-ACK browse pagination stops after first remaining PUT',async()=>{
   const f=fixture(real,{envelopeFault:'postWriteBrowseTotalTwo'}),r=await run(f,priorRoot);assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.deepEqual(f.writes,[1]);assert.equal(r.results[1].state,'RECONCILIATION_REQUIRED');
  });
  await t.test('competing ACK envelope prevents any later write',async()=>{
   const f=fixture(real,{putFault:{index:1,type:'competingAckEnvelope'}}),r=await run(f,priorRoot);assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.deepEqual(f.writes,[1]);
  });
  await t.test('first cannot acquire write authority even with forged ordinal',async()=>{
   const f=fixture(real),first=f.targets[0],old=f.posts.get(first.binding.ghostPostId),desired={...old,tags:modernTags(first)};
   for(const t of [first,{...first,ordinal:2}])await assert.rejects(()=>f.access.update(t,old,desired,()=>assert.fail('first capability consumed')),/NOT_APPROVED/);
   assert.equal(f.writes.length,0);const r=await run(f,priorRoot);assert.equal(r.status,'VERIFIED');assert(!f.writes.includes(0));
  });
  await t.test('public asset mismatch prevents first or remaining preflight',async()=>{const f=fixture(real,{assetFault:()=>true}),r=await run(f,priorRoot);assert.equal(r.status,'STOPPED');assert.equal(f.writes.length,0);});
  await t.test('main advances before first remaining write, no PUT',async()=>{const f=fixture(real);let calls=0;const r=await run(f,priorRoot,async()=>{if(++calls>=2)throw Error('fixture stale main');});assert.equal(r.status,'RECONCILIATION_REQUIRED');assert.equal(f.writes.length,0);});
 });
});
