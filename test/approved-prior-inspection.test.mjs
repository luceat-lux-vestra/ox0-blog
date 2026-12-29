import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {projectionIdentityTags} from '../src/projection-identity.mjs';
import {projectionLookupTag} from '../src/projection-managed-state.mjs';
import {requireInspectionContext,ghostGetOnly,PRIOR,SITE} from '../src/approved-prior-inspection.mjs';

const root=process.cwd();
const evidence=JSON.parse(await readFile(path.join(root,'scripts/approved-prior-inspection-evidence.json'),'utf8'));
test('approved inspection workflow context and GET-only transport refuse broader routes/methods',async()=>{
 const env={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:'luceat-lux-vestra/ox0-blog',GITHUB_SHA:PRIOR,OX0_ARTICLE_SOURCE_SHA:PRIOR};
 const event={inputs:{source_sha:PRIOR,operation:'inspect-prior',manifest_path:'approved-prior-inventory',publish_confirmation:''}};
 assert.equal(requireInspectionContext(env,event),PRIOR);
 for(const bad of [{...env,GITHUB_REF:'refs/heads/test'},{...env,OX0_ARTICLE_SOURCE_SHA:'bad'},{...env,GITHUB_REPOSITORY:'other/repo'}])assert.throws(()=>requireInspectionContext(bad,event),/NOT_APPROVED/);
 assert.throws(()=>requireInspectionContext(env,{inputs:{...event.inputs,operation:'publish'}}));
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

test('transport grants one exact tag, uniquely published subject, stable slug then ID transition and rejects drift',async()=>{
 const articleId='local-llm-benchmark-bonus-6-arkst-tool-evidence',slug=articleId,id='1'.repeat(24),tagSlug='hash-ox0-source-fixture';
 const identityTags=projectionIdentityTags({articleId,variantId:articleId+'-ko',locale:'ko-KR'});
 const sourceTag=projectionLookupTag(identityTags);
 const base=SITE+'/ghost/api/admin/',opts={method:'GET'},query='formats=lexical&include=tags';
 const tagUrl=base+'tags/?filter='+encodeURIComponent("name:'"+sourceTag+"'")+'&limit=2';
 const listUrl=base+'posts/?filter=tag:'+tagSlug+'&limit=2&'+query;
 const slugUrl=base+'posts/slug/'+slug+'/?'+query,idUrl=base+'posts/'+id+'/?'+query;
 const post={id,slug,url:SITE+'/'+slug+'/',status:'published',visibility:'public',
  lexical:'{"root":{}}',tags:identityTags,published_at:'2026-12-29T12:00:00Z',updated_at:'2026-12-29T12:00:00Z'};
 const tag={name:sourceTag,slug:tagSlug};let calls=0;
 let tagPayload=[tag],listPayload=[post],slugPayload=[post];
 const transport=ghostGetOnly(async(url,options)=>{
  calls++;assert.equal(options.redirect,'error');
  if(url===tagUrl)return Response.json({tags:tagPayload});
  if(url===listUrl)return Response.json({posts:listPayload});
  if(url===slugUrl)return Response.json({posts:slugPayload});
  if(url===idUrl)return Response.json({posts:[post]});
  assert.fail('unexpected underlying transport read');
 });
 const denied=async url=>{const before=calls;await assert.rejects(()=>transport(url,opts),/READ_ONLY/);assert.equal(calls,before)};
 await denied(listUrl);await denied(slugUrl);await denied(idUrl);
 await transport(tagUrl,opts);await denied(slugUrl);await denied(idUrl);
 await transport(listUrl,opts);await denied(listUrl);await denied(idUrl);
 await transport(slugUrl,opts);await denied(slugUrl);await denied(base+'posts/'+('f'.repeat(24))+'/?'+query);
 await transport(idUrl,opts);await denied(idUrl);assert.equal(calls,4);
 // Duplicate or unrelated tag responses cannot authorize any list.
 for(const tags of [[tag,tag],[{...tag,name:'#ox0-source-'+'f'.repeat(64)}]]){
  tagPayload=tags;await transport(tagUrl,opts);await denied(listUrl);
 }
 tagPayload=[tag];
 // Ambiguous, draft, private and wrong-identity lists never authorize slug or ID.
 for(const posts of [[post,post],[{...post,status:'draft'}],[{...post,visibility:'members'}],[{...post,tags:['#ox0-source-'+'f'.repeat(64)]}]]){
  listPayload=posts;await transport(tagUrl,opts);await transport(listUrl,opts);await denied(slugUrl);await denied(idUrl);
 }
 listPayload=[post];slugPayload=[{...post,title:'changed during read'}];
 await transport(tagUrl,opts);await transport(listUrl,opts);await transport(slugUrl,opts);await denied(idUrl);
 // A fresh source scan invalidates a previously selected ID even if that new scan stops.
 slugPayload=[post];await transport(tagUrl,opts);await transport(listUrl,opts);await transport(slugUrl,opts);
 tagPayload=[];await transport(tagUrl,opts);await denied(idUrl);
});

test('existing workflow inspection job is segregated, fixed-scope, read-only and has no outputs/artifacts',async()=>{
 const workflow=await readFile(path.join(root,'.github/workflows/article-ghost.yml'),'utf8');
 const i=workflow.indexOf('\n  inspect-prior:\n');assert(i>0);
 const ordinary=workflow.slice(0,i),inspection=workflow.slice(i);
 assert(ordinary.includes("if: github.ref == 'refs/heads/main' && inputs.operation != 'inspect-prior'"));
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

test('read-only main ref guard rejects a failed download even with valid-looking JSON and verifies exact ref/type/SHA',async()=>{
 const workflow=await readFile(path.join(root,'.github/workflows/article-ghost.yml'),'utf8');
 const section=workflow.split('      - name: Reverify exact current main before read-only inspection\n')[1].split('\n      - name: Inspect approved published prior identities')[0];
 const shell=section.split('        run: |\n')[1].split('\n').map(line=>line.replace(/^ {10}/,'')).join('\n');
 const fakeBin=await mkdtemp(path.join(tmpdir(),'inspection-ref-test-'));
 try{
  await writeFile(path.join(fakeBin,'curl'),'#!/bin/sh\nprintf "%s" "$INSPECTION_MOCK_MAIN_JSON"\nexit "$INSPECTION_MOCK_EXIT"\n',{mode:0o700});
  const sha=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),valid={ref:'refs/heads/main',object:{type:'commit',sha}};
  const run=(payload,exit='0')=>execFileSync('bash',['-c',shell],{cwd:root,env:{...process.env,PATH:fakeBin+':'+process.env.PATH,
   GITHUB_TOKEN:'fixture-only',GITHUB_REPOSITORY:'luceat-lux-vestra/ox0-blog',OX0_ARTICLE_SOURCE_SHA:sha,INSPECTION_MOCK_MAIN_JSON:JSON.stringify(payload),INSPECTION_MOCK_EXIT:exit},stdio:['ignore','pipe','pipe']});
  assert.doesNotThrow(()=>run(valid));
  assert.throws(()=>run(valid,'22')); // A partial HTTP response cannot authenticate current main.
  assert.throws(()=>run({...valid,ref:'refs/heads/other'}));
  assert.throws(()=>run({...valid,object:{...valid.object,type:'tag'}}));
  assert.throws(()=>run({...valid,object:{...valid.object,sha:'f'.repeat(40)}}));
  assert.throws(()=>run({object:{sha}}));
 }finally{await rm(fakeBin,{recursive:true,force:true})}
});
