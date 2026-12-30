import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {projectionIdentityTags} from '../src/projection-identity.mjs';
import {GhostAdminClient} from '../src/ghost-client.mjs';
import {projectionLookupTag,projectionSnapshotHash,replaceProjectionPublisherTags,SYNC_TAG_PREFIX,REVISION_TAG_PREFIX} from '../src/projection-managed-state.mjs';
import {createHtmlCardLexical} from '../src/lexical.mjs';
import {requireInspectionContext,ghostGetOnly,createApprovedInspectionReader,inspectPreparedPrior,PRIOR,SITE} from '../src/approved-prior-inspection.mjs';

const root=process.cwd();
const evidence=JSON.parse(await readFile(path.join(root,'scripts/approved-prior-inspection-evidence.json'),'utf8'));
test('approved inspection workflow context and GET-only transport refuse broader routes/methods',async()=>{
 const env={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:'luceat-lux-vestra/ox0-blog',GITHUB_SHA:PRIOR,OX0_ARTICLE_SOURCE_SHA:PRIOR};
 const event={inputs:{source_sha:PRIOR,operation:'inspect-prior',manifest_path:'approved-prior-inventory',publish_confirmation:''}};
 assert.equal(requireInspectionContext(env,event),PRIOR);
 for(const bad of [{...env,GITHUB_REF:'refs/heads/test'},{...env,OX0_ARTICLE_SOURCE_SHA:'bad'},{...env,GITHUB_REPOSITORY:'other/repo'}])assert.throws(()=>requireInspectionContext(bad,event),/NOT_APPROVED/);
 assert.throws(()=>requireInspectionContext(env,{inputs:{...event.inputs,operation:'publish'}}));
 assert.throws(()=>requireInspectionContext(env,{inputs:{...event.inputs,previous_source_sha:PRIOR}}));
 const base=SITE+'/ghost/api/admin/',opts={method:'GET'};
 let calls=0;const transport=ghostGetOnly(async(url,options)=>{calls++;assert.equal(options.redirect,'error');return Response.json({})});
 await transport(base+'site/',opts);
 for(const [url,requestOptions] of [[base+'site/',{method:'POST'}],['https://other.example/ghost/api/admin/site/',opts],
  [base+'users/',opts],[base+'posts/?limit=all',opts],[base+'site/',{method:'GET',body:'data'}],
  [base+'tags/?filter='+encodeURIComponent("name:'#ox0-source-"+'a'.repeat(64)+"'")+'&limit=2',opts],
  [base+'posts/?filter=tag:hash-ox0-source-unrelated&limit=2&formats=lexical&include=tags',opts],
  [base+'posts/'+('f'.repeat(24))+'/?formats=lexical&include=tags',opts],
  [base+'posts/slug/unrelated/?formats=lexical&include=tags',opts],
  [base+'posts/slug/'+evidence.covers[0].slug+'/?formats=lexical&include=tags',opts]])await assert.rejects(()=>transport(url,requestOptions),/READ_ONLY/);
 assert.equal(calls,1);
});

test('metadata-only transport grants exact public content read, denying draft/ambiguous/drift/replay and broader requests',async()=>{
 const articleId='local-llm-benchmark-bonus-6-arkst-tool-evidence',slug=articleId,id='1'.repeat(24),tagSlug='hash-ox0-source-fixture';
 const identityTags=projectionIdentityTags({articleId,variantId:articleId+'-ko',locale:'ko-KR'});
 const sourceTag=projectionLookupTag(identityTags);
 const base=SITE+'/ghost/api/admin/',opts={method:'GET'};
 const metaFields='id,slug,status,visibility,url,published_at,updated_at';
 const contentFields=metaFields+',title,lexical,custom_excerpt,feature_image,feature_image_alt,featured,canonical_url';
 const url=(resource,params)=>base+resource+'?'+new URLSearchParams(params);
 const tagUrl=url('tags/',{filter:"name:'"+sourceTag+"'",limit:'2',fields:'name,slug'});
 const listUrl=url('posts/',{filter:'tag:'+tagSlug,limit:'2',fields:metaFields,include:'tags'});
 const slugUrl=url('posts/slug/'+slug+'/',{fields:metaFields,include:'tags'});
 const filter="id:'"+id+"'+status:published+visibility:public+tag:"+tagSlug;
 const contentUrl=url('posts/',{filter,limit:'2',fields:contentFields,formats:'lexical',include:'tags'});
 const unconstrainedUrl=url('posts/'+id+'/',{formats:'lexical',include:'tags'});
 const metadata={id,slug,url:SITE+'/'+slug+'/',status:'published',visibility:'public',
  tags:identityTags,published_at:'2026-12-29T12:00:00Z',updated_at:'2026-12-29T12:00:00Z'};
 const post={...metadata,lexical:'{"root":{}}'};
 const tag={name:sourceTag,slug:tagSlug};let calls=0,contentCalls=0;
 let tagPayload=[tag],listPayload=[metadata],slugPayload=[metadata],contentPayload=[post];
 const transport=ghostGetOnly(async(raw,options)=>{
  calls++;assert.equal(options.redirect,'error');const request=new URL(raw).href;
  if(request===tagUrl)return Response.json({tags:tagPayload});
  if(request===listUrl)return Response.json({posts:listPayload});
  if(request===slugUrl)return Response.json({posts:slugPayload});
  if(request===contentUrl){contentCalls++;return Response.json({posts:contentPayload})}
  assert.fail('unexpected underlying transport read');
 });
 const denied=async request=>{const before=calls;await assert.rejects(()=>transport(request,opts),/READ_ONLY/);assert.equal(calls,before)};
 await denied(listUrl);await denied(slugUrl);await denied(contentUrl);await denied(unconstrainedUrl);
 await transport(tagUrl,opts);await denied(slugUrl);await denied(contentUrl);
 await transport(listUrl,opts);await denied(listUrl);await denied(contentUrl);
 await transport(slugUrl,opts);await denied(slugUrl);await denied(unconstrainedUrl);
 await denied(url('posts/',{filter:"id:'"+id+"'+status:draft+visibility:public+tag:"+tagSlug,limit:'2',fields:contentFields,formats:'lexical',include:'tags'}));
 await denied(url('posts/',{filter:"id:'"+'f'.repeat(24)+"'+status:published+visibility:public+tag:"+tagSlug,limit:'2',fields:contentFields,formats:'lexical',include:'tags'}));
 await transport(contentUrl,opts);await denied(contentUrl);assert.equal(calls,4);assert.equal(contentCalls,1);
 // Duplicate/unrelated source tag responses cannot authorize a list.
 for(const tags of [[tag,tag],[{...tag,name:'#ox0-source-'+'f'.repeat(64)}]]){
  tagPayload=tags;await transport(tagUrl,opts);await denied(listUrl);
 }
 tagPayload=[tag];
 // Ambiguous, draft, private, wrong-identity or ignored fields parameter
 // never authorize a content read (even if a malicious response included body).
 for(const posts of [[metadata,metadata],[{...metadata,status:'draft'}],[{...metadata,visibility:'members'}],[{...metadata,tags:['#ox0-source-'+'f'.repeat(64)]}],[post]]){
  listPayload=posts;await transport(tagUrl,opts);await transport(listUrl,opts);await denied(slugUrl);await denied(contentUrl);
 }
 listPayload=[metadata];slugPayload=[{...metadata,updated_at:'2026-12-29T12:01:00Z'}];
 await transport(tagUrl,opts);await transport(listUrl,opts);await transport(slugUrl,opts);await denied(contentUrl);
 // A fresh source scan invalidates a previously selected content read.
 slugPayload=[metadata];await transport(tagUrl,opts);await transport(listUrl,opts);await transport(slugUrl,opts);
 tagPayload=[];await transport(tagUrl,opts);await denied(contentUrl);
 assert.equal(contentCalls,1);
 // The actual client facade emits exactly the metadata-only pair, then a
 // server-filtered authorized public content query, and rejects response drift.
 tagPayload=[tag];const api=createApprovedInspectionReader(new GhostAdminClient({url:SITE,key:'fixture:aa',fetchImpl:transport}));
 assert.deepEqual(await api.getPostsBySourceTag(sourceTag),[metadata]);
 assert.deepEqual(await api.getPostBySlug(slug),metadata);
 contentPayload=[];assert.equal(await api.getPostById(id),null); // now private, server filter returns none
 assert.equal(contentCalls,2);
 assert.deepEqual(await api.getPostsBySourceTag(sourceTag),[metadata]);await api.getPostBySlug(slug);
 contentPayload=[{...post,status:'draft'}];await assert.rejects(()=>api.getPostById(id),/READ_ONLY/);
 assert.equal(contentCalls,3);
 assert.deepEqual(await api.getPostsBySourceTag(sourceTag),[metadata]);await api.getPostBySlug(slug);
 contentPayload=[post];assert.deepEqual(await api.getPostById(id),post);assert.equal(contentCalls,4);
});

test('inspection reports independent sync and source revision evidence without ever accepting malformed managed tags',async()=>{
 const articleId='local-llm-benchmark-bonus-6-arkst-tool-evidence',locale='ko-KR',slug=articleId;
 const identityTags=projectionIdentityTags({articleId,variantId:articleId+'-ko',locale});
 const sourceFingerprint='sha256:'+'a'.repeat(64),htmlFragment='<p>Exact fixture</p>';
 const projection={title:'Exact fixture',slug,excerpt:'Fixture',tags:['Benchmark'],featureImageAlt:'Fixture cover',featured:false,visibility:'public',canonicalUrl:null,identityTags};
 const prepared={variant:{locale},projection,compiledDocument:{htmlFragment},sourceFingerprint};
 const cover={publicImageUrl:SITE+'/content/images/fixture.png',publicPublishedAt:'2026-12-29T12:00:00Z'};
 const post={id:'1'.repeat(24),slug,url:SITE+'/'+slug+'/',status:'published',visibility:'public',published_at:cover.publicPublishedAt,updated_at:cover.publicPublishedAt,
  title:projection.title,lexical:createHtmlCardLexical(htmlFragment),custom_excerpt:projection.excerpt,feature_image:cover.publicImageUrl,
  feature_image_alt:projection.featureImageAlt,featured:false,canonical_url:null,tags:projection.tags};
 post.tags=replaceProjectionPublisherTags(post.tags,identityTags,projectionSnapshotHash({...post,tags:[...post.tags,...identityTags]}),{sourceFingerprint});
 const withTag=(prefix,value)=>post.tags.map(tag=>tag.startsWith(prefix)?prefix+value:tag);
 const run=async tags=>{
  const actual={...post,tags};
  const metadata=Object.fromEntries(['id','slug','status','visibility','url','published_at','updated_at','tags'].map(k=>[k,actual[k]]));
  const client={async getPublicationSiteOrigin(){return SITE},async getPostsBySourceTag(){return [metadata]},async getPostBySlug(){return metadata},async getPostById(){return actual}};
  return inspectPreparedPrior({prepared,cover,client});
 };
 const detect=async(tags,sync,revision,managedState)=>{
  const result=await run(tags);
  assert.equal(result.status,'DRIFT_DETECTED');
  assert.equal(result.storedSyncHashMatches,sync);
  assert.equal(result.sourceRevisionMatches,revision);
  assert.equal(result.managedState,managedState);
  assert.equal(result.activationAuthorized,false);
  assert(Object.values(result.fieldEquality).every(Boolean));
 };
 const exact=await run(post.tags);
 assert.equal(exact.status,'MATCH');assert(exact.storedSyncHashMatches&&exact.sourceRevisionMatches);
 for(const tags of [withTag(SYNC_TAG_PREFIX,'bad'),[...post.tags,SYNC_TAG_PREFIX+'b'.repeat(64)]])
  await detect(tags,false,true,'LEGACY_MANAGED_MISMATCH');
 for(const tags of [withTag(REVISION_TAG_PREFIX,'bad'),[...post.tags,REVISION_TAG_PREFIX+'b'.repeat(64)]])
  await detect(tags,true,false,'LEGACY_MANAGED_MISMATCH');
 await detect(withTag(SYNC_TAG_PREFIX,'b'.repeat(64)),false,true,'LEGACY_MANAGED_MISMATCH');
 await detect(withTag(REVISION_TAG_PREFIX,'b'.repeat(64)),true,false,'LEGACY_MANAGED_STALE_SOURCE');
 const bothBad=withTag(SYNC_TAG_PREFIX,'bad').map(tag=>tag.startsWith(REVISION_TAG_PREFIX)?REVISION_TAG_PREFIX+'bad':tag);
 await detect(bothBad,false,false,'LEGACY_MANAGED_MISMATCH');
});

test('four-variant repair planning rejects private, changed, malformed and reordered evidence without writes',async()=>{
 const articleId='local-llm-benchmark-bonus-2-rust-batch-design',locale='ko-KR',slug=articleId;
 const identityTags=projectionIdentityTags({articleId,variantId:articleId+'-ko',locale});
 const sourceFingerprint='sha256:'+'a'.repeat(64),htmlFragment='<p>Exact fixture</p>';
 const projection={title:'Exact fixture',slug,excerpt:'Fixture',tags:['Benchmark','Rust'],featureImageAlt:'Fixture cover',featured:false,visibility:'public',canonicalUrl:null,identityTags};
 const prepared={variant:{locale},projection,compiledDocument:{htmlFragment},sourceFingerprint};
 const cover={publicImageUrl:SITE+'/content/images/fixture.png',publicPublishedAt:'2026-12-29T12:00:00Z'};
 const original={id:'1'.repeat(24),slug,url:SITE+'/'+slug+'/',status:'published',visibility:'public',published_at:cover.publicPublishedAt,updated_at:cover.publicPublishedAt,
  title:projection.title,lexical:createHtmlCardLexical(htmlFragment),custom_excerpt:projection.excerpt,feature_image:cover.publicImageUrl,
  feature_image_alt:projection.featureImageAlt,featured:false,canonical_url:null,tags:projection.tags};
 const exactTags=replaceProjectionPublisherTags(original.tags,identityTags,projectionSnapshotHash({...original,tags:[...original.tags,...identityTags]}),{sourceFingerprint});
 const stale=exactTags.map(tag=>tag.startsWith(REVISION_TAG_PREFIX)?REVISION_TAG_PREFIX+'d'.repeat(64):tag.startsWith(SYNC_TAG_PREFIX)?SYNC_TAG_PREFIX+'e'.repeat(64):tag);
 const inspect=async(post)=>{
  const before=JSON.stringify(post),metadata=Object.fromEntries(['id','slug','status','visibility','url','published_at','updated_at','tags'].map(k=>[k,post[k]]));
  const client={async getPublicationSiteOrigin(){return SITE},async getPostsBySourceTag(){return [metadata]},async getPostBySlug(){return metadata},async getPostById(){return post},async updatePost(){assert.fail('read-only plan must never write')}};
  const result=await inspectPreparedPrior({prepared,cover,client});assert.equal(JSON.stringify(post),before);return result;
 };
 const plan=await inspect({...original,tags:stale});
 assert.equal(plan.status,'DRIFT_DETECTED');assert.deepEqual(plan.metadataReconciliation,{status:'METADATA_ONLY_PLAN_VERIFIED',activationAuthorized:false,changedInternalEvidence:['sourceRevision','syncHash']});
 assert(!JSON.stringify(plan).includes(stale.at(-1))&&!JSON.stringify(plan).includes(original.id));
 assert.equal((await inspect({...original,tags:exactTags})).metadataReconciliation.status,'ALREADY_MATCHING');
 const blocked=async(post,state)=>assert.equal((await inspect(post)).metadataReconciliation?.status,state);
 for(const patch of [{title:'Other title'},{lexical:'Other body'},{feature_image:SITE+'/different.png'},{published_at:'2026-12-29T12:01:00Z'}])
  await blocked({...original,tags:stale,...patch},'BLOCKED_PUBLIC_DRIFT');
 for(const tags of [stale.slice(0,-1),[...stale,stale.at(-1)],stale.map(t=>t.startsWith(SYNC_TAG_PREFIX)?SYNC_TAG_PREFIX+'bad':t),[...stale.slice(0,-2),stale.at(-1),stale.at(-2)]])
  await blocked({...original,tags},'BLOCKED_INTERNAL_TAG_SHAPE');
 await blocked({...original,tags:[...stale.slice(0,-1),exactTags.at(-1)]},'BLOCKED_UNAPPROVED_EVIDENCE_PATTERN');
 const privatePost=await inspect({...original,status:'draft',tags:stale});assert.equal(privatePost.status,'PUBLIC_IDENTITY_NOT_VERIFIED');assert(!privatePost.metadataReconciliation);
});

test('existing workflow inspection job is segregated, fixed-scope, read-only and has no outputs/artifacts',async()=>{
 const workflow=await readFile(path.join(root,'.github/workflows/article-ghost.yml'),'utf8');
 const i=workflow.indexOf('\n  inspect-prior:\n');assert(i>0);
 const ordinary=workflow.slice(0,i),inspection=workflow.slice(i);
 assert(ordinary.includes("(inputs.operation == 'plan-publish' || inputs.operation == 'publish')"));
 assert(inspection.includes("if: github.ref == 'refs/heads/main' && inputs.operation == 'inspect-prior'"));
 assert(inspection.includes('permissions:\n      contents: read\n')&&!inspection.includes('contents: write')&&!inspection.includes('pull-requests: write'));
 assert(inspection.includes('environment: ox0-blog')&&inspection.includes('persist-credentials: false')&&inspection.includes('fetch-depth: 0'));
 assert(inspection.includes('test "$MANIFEST_SCOPE" = approved-prior-inventory')&&inspection.includes('test -z "$CONFIRMATION"'));
 assert.equal((inspection.match(/secrets\.GHOST_ADMIN_API_KEY/g)??[]).length,1);
 assert(!inspection.includes('upload-artifact')&&!inspection.includes('PROFILE_REPO_DISPATCH_TOKEN')&&!inspection.includes('GITHUB_STEP_SUMMARY'));
 assert(inspection.includes('node --test test/approved-prior-inspection.test.mjs scripts/check-prior-inspection-fixture.mjs'));
 assert(inspection.includes('node scripts/inspect-approved-prior.mjs --validate-source'));
 assert(inspection.endsWith('        run: node scripts/inspect-approved-prior.mjs\n'));
});

test('both read-only main ref guards reject failed or stale requests, including a dispatch queued before checkout',async()=>{
 const workflow=await readFile(path.join(root,'.github/workflows/article-ghost.yml'),'utf8');
 const extract=(name,next)=>{
  const section=workflow.split('      - name: '+name+'\n')[1];
  assert(section,'required main-ref guard missing: '+name);
  return section.split('\n      - name: '+next)[0].split('        run: |\n')[1].split('\n').map(line=>line.replace(/^ {10}/,'')).join('\n');
 };
 const early=extract('Verify inspection dispatch is still current main','Check out exact authorized current main');
 const late=extract('Reverify exact current main before read-only inspection','Inspect approved published prior identities');
 const fakeBin=await mkdtemp(path.join(tmpdir(),'inspection-ref-test-'));
 try{
  await writeFile(path.join(fakeBin,'curl'),'#!/bin/sh\nprintf "%s" "$INSPECTION_MOCK_MAIN_JSON"\nexit "$INSPECTION_MOCK_EXIT"\n',{mode:0o700});
  const sha=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),valid={ref:'refs/heads/main',object:{type:'commit',sha}};
  const run=(shell,cwd,payload,exit='0')=>execFileSync('bash',['-c',shell],{cwd,env:{...process.env,PATH:fakeBin+':'+process.env.PATH,
   GITHUB_TOKEN:'fixture-only',GITHUB_REPOSITORY:'luceat-lux-vestra/ox0-blog',OX0_ARTICLE_SOURCE_SHA:sha,INSPECTION_MOCK_MAIN_JSON:JSON.stringify(payload),INSPECTION_MOCK_EXIT:exit},stdio:['ignore','pipe','pipe']});
  // The early guard runs even when there is no repo checkout.
  for(const [shell,cwd] of [[early,fakeBin],[late,root]]){
   assert.doesNotThrow(()=>run(shell,cwd,valid));
   assert.throws(()=>run(shell,cwd,valid,'22')); // A partial HTTP response cannot authenticate current main.
   assert.throws(()=>run(shell,cwd,{...valid,ref:'refs/heads/other'}));
   assert.throws(()=>run(shell,cwd,{...valid,object:{...valid.object,type:'tag'}}));
   assert.throws(()=>run(shell,cwd,{...valid,object:{...valid.object,sha:'f'.repeat(40)}}));
   assert.throws(()=>run(shell,cwd,{object:{sha}}));
  }
  // A valid event SHA does not authorize stale main before checkout; a
  // successful early check is also not permission to skip the late check.
  assert.throws(()=>run(early,fakeBin,{...valid,object:{type:'commit',sha:'f'.repeat(40)}}));
  assert.throws(()=>run(late,fakeBin,valid));
 }finally{await rm(fakeBin,{recursive:true,force:true})}
});
