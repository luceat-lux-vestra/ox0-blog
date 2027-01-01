import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,symlink,mkdir,readdir} from 'node:fs/promises';
import {execFileSync,spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {requirePublishedCliInputs,publishedCliSucceeded} from '../scripts/published-cli.mjs';
import {EDITORIAL_RELEASE,EDITORIAL_BASE,EDITORIAL_PRIOR,EDITORIAL_EVIDENCE,readEditorialReleaseScope,requireEditorialReleaseSource,editorialReleaseFreshAuthority} from '../src/editorial-release-scope.mjs';
import {validatePublicBindings} from '../src/published-workflow.mjs';
import {frozenMigrationFile} from './helpers/frozen-binding-migration-evidence.mjs';

const root=process.cwd(),sha='a'.repeat(40);
const confirm='publish:'+EDITORIAL_RELEASE+'@'+sha+':before:'+EDITORIAL_PRIOR;
const env={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:'luceat-lux-vestra/ox0-blog',
 GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:sha,OX0_ARTICLE_SOURCE_SHA:sha,OX0_ARTICLE_PREVIOUS_SHA:EDITORIAL_PRIOR,OX0_ARTICLE_OPERATION:'publish',OX0_ARTICLE_PUBLISH_CONFIRMATION:confirm};
const inputs={manifest_path:EDITORIAL_RELEASE,source_sha:sha,previous_source_sha:EDITORIAL_PRIOR,operation:'publish',publish_confirmation:confirm};
const run=(e=env,i=inputs,k='dispatch',a=[EDITORIAL_RELEASE])=>requirePublishedCliInputs({kind:k,env:e,event:{inputs:i},args:a});
test('only exact scoped manual confirmation authorizes the batch adapter; generic first creation stays unchanged',()=>{
 const c=run();assert.equal(c.editorialRelease,true);assert.equal(c.authorizedFirst,false);assert.equal(c.previousSha,EDITORIAL_PRIOR);
 const plan=run({...env,OX0_ARTICLE_OPERATION:'plan-publish',OX0_ARTICLE_PUBLISH_CONFIRMATION:''},{...inputs,operation:'plan-publish',publish_confirmation:''});
 assert.equal(plan.operation,'plan-publish');assert.equal(plan.editorialRelease,true);
 for(const bad of [{GITHUB_RUN_ATTEMPT:'2'},{GITHUB_RUN_ATTEMPT:undefined},{GITHUB_REPOSITORY:'other/repo'},{GITHUB_REF:'refs/heads/other'},
  {GITHUB_EVENT_NAME:'push'},{OX0_ARTICLE_PREVIOUS_SHA:'b'.repeat(40)},{OX0_ARTICLE_SOURCE_SHA:'c'.repeat(40)},{OX0_ARTICLE_PUBLISH_CONFIRMATION:'wrong'}])
  assert.throws(()=>run({...env,...bad}),/EDITORIAL_RELEASE_SCOPE_NOT_APPROVED/);
 for(const bad of [{manifest_path:'posts/other/article.json'},{source_sha:'b'.repeat(40)},{previous_source_sha:'b'.repeat(40)},
  {publish_confirmation:'wrong'},{operation:'plan-publish'},{extra:'unexpected'}])
  assert.throws(()=>run(env,{...inputs,...bad}),/EDITORIAL_RELEASE_SCOPE_NOT_APPROVED/);
 assert.throws(()=>run({...env,GITHUB_EVENT_NAME:'push'},inputs,'push',[EDITORIAL_RELEASE,'publish']),/EDITORIAL_RELEASE_SCOPE_NOT_APPROVED/);
 // A different exact current/checkout source never inherits the previous
 // owner confirmation even when the fixed evidence remains byte-identical.
 const different='c'.repeat(40);
 assert.throws(()=>run({...env,GITHUB_SHA:different,OX0_ARTICLE_SOURCE_SHA:different},{...inputs,source_sha:different}),/EDITORIAL_RELEASE_SCOPE_NOT_APPROVED/);
});
test('historical editorial registry extends only four exact diagnosed public bindings; preserved prefix remains usable',async()=>{
 const scope=await readEditorialReleaseScope(root);
 const binding=JSON.parse(execFileSync('/usr/bin/git',['show','ef53b5137d4df8f9aea0906bc6f5b3e40a9cae4a:published-bindings.json'],{cwd:root,encoding:'utf8'}));
 const current=JSON.parse(await readFile(path.join(root,'published-bindings.json'),'utf8'));
 const existing=JSON.parse(frozenMigrationFile(root,'published-bindings.json'));
 assert.deepEqual(binding.entries.slice(0,12),existing.entries);
 assert.equal(validatePublicBindings(binding).size,16);
 assert.deepEqual(current.entries.slice(0,16),binding.entries);
 validatePublicBindings(current);
 const diagnosed=JSON.parse(await readFile(path.join(root,'scripts/approved-post-diagnostic-evidence.json'),'utf8'));
 for(const row of scope.entries.filter(x=>x.legacy)){
  const entry=binding.entries.find(x=>x.variantId===row.variantId),proof=diagnosed.rows.find(x=>x.variantId===row.variantId);
  assert(entry&&proof);const d=createHash('sha256').update('ox0-prior-inspection-v1\0'+entry.ghostPostId).digest('hex');
  assert.equal(d,row.identityDigest);assert.equal(d,proof.identityDigest);assert.equal(entry.publicUrl,proof.canonical);assert.equal(entry.publishedAt,proof.publishedAt);
  assert.equal(entry.priorAssetCarrier,proof.priorCarrier);assert.equal(entry.featureImage.deliveryFingerprint,proof.coverDeliveryDigest);
 }
 assert.equal(scope.entries.reduce((n,x)=>n+Object.keys(x.expectedPins).length,0),27);
 assert.equal(scope.entries.filter(x=>x.allowStructuredDescriptionChange).length,4);
});
test('exact editorial merge is source-only; changed scope or unrelated articles fail closed, later ordinary discovery unaffected',async()=>{
 const scratch=await mkdtemp(path.join(tmpdir(),'ox0-editorial-release-entry-')),repo=path.join(scratch,'repo');
 const git=(cwd,...args)=>execFileSync('/usr/bin/git',['-c','core.hooksPath=/dev/null','-c','commit.gpgSign=false','-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-C',cwd,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 const discover=(before,after)=>spawnSync('/usr/bin/python3',['-I','scripts/discover-article-publication.py',before,after],{cwd:repo,encoding:'utf8'});
 try{
  const tree=git(root,'write-tree');git(scratch,'clone','--shared','--no-checkout',root,repo);git(repo,'remote','remove','origin');
  const reviewed=git(repo,'commit-tree',tree,'-p',EDITORIAL_BASE,'-m','synthetic reviewed editorial merge only');
  git(repo,'checkout','--detach',reviewed);
  assert.equal((await requireEditorialReleaseSource(repo,reviewed)).manifestRefs.length,9);
  for(const f of ['src/editorial-release-operation.mjs','test/editorial-release-entry.test.mjs']){
   const file=path.join(repo,f),old=await readFile(file,'utf8');await writeFile(file,old+'\n// dirty fixture\n');
   try{await assert.rejects(()=>requireEditorialReleaseSource(repo,reviewed),/EDITORIAL_RELEASE_SCOPE_NOT_APPROVED/);}
   finally{await writeFile(file,old);}
  }
  const loose=path.join(repo,'editorial-untracked-fixture.mjs');await writeFile(loose,'// unexpected');
  try{await assert.rejects(()=>requireEditorialReleaseSource(repo,reviewed),/EDITORIAL_RELEASE_SCOPE_NOT_APPROVED/);}
  finally{await rm(loose);}
  assert.equal((await requireEditorialReleaseSource(repo,reviewed)).manifestRefs.length,9);
  let mainReads=0;const fresh=editorialReleaseFreshAuthority({repoRoot:repo,sourceSha:reviewed,readMain:async()=>{mainReads++;}});
  await fresh();assert.equal(mainReads,1);
  const late=path.join(repo,'src/editorial-release-operation.mjs'),oldRuntime=await readFile(late,'utf8');
  const changesDuringMain=editorialReleaseFreshAuthority({repoRoot:repo,sourceSha:reviewed,readMain:async()=>{await writeFile(late,oldRuntime+'\n// shifted during main read\n');}});
  try{await assert.rejects(changesDuringMain,/EDITORIAL_RELEASE_SCOPE_NOT_APPROVED/);}
  finally{await writeFile(late,oldRuntime);}
  // npm ci creates an ignored directory, not an untracked directory symlink.
  await mkdir(path.join(repo,'node_modules'));
  for(const name of await readdir(path.join(root,'node_modules')))await symlink(path.join(root,'node_modules',name),path.join(repo,'node_modules',name));
  assert.equal((await requireEditorialReleaseSource(repo,reviewed)).manifestRefs.length,9);
  const validated=spawnSync(process.execPath,['scripts/validate-editorial-release.mjs'],{cwd:repo,env:{PATH:process.env.PATH,OX0_ARTICLE_SOURCE_SHA:reviewed},encoding:'utf8'});
  assert.equal(validated.status,0,validated.stderr);assert.equal(JSON.parse(validated.stdout).articles,9);
  const inert=discover(EDITORIAL_BASE,reviewed);assert.equal(inert.status,0,inert.stderr);assert.equal(inert.stdout,'');
  const file=path.join(repo,EDITORIAL_EVIDENCE),original=await readFile(file,'utf8');
  await writeFile(file,original+'\n');git(repo,'add',EDITORIAL_EVIDENCE);
  const altered=git(repo,'commit-tree',git(repo,'write-tree'),'-p',EDITORIAL_BASE,'-m','tampered plan');
  git(repo,'checkout','--detach',altered);
  await assert.rejects(()=>requireEditorialReleaseSource(repo,altered),/EDITORIAL_RELEASE_SCOPE_NOT_APPROVED/);assert.notEqual(discover(EDITORIAL_BASE,altered).status,0);
  git(repo,'checkout','--detach',reviewed);
  const unrelated='posts/request-scope-bean-context-boundary/article.json';
  await writeFile(path.join(repo,unrelated),(await readFile(path.join(repo,unrelated),'utf8'))+'\n');git(repo,'add',unrelated);
  const changedTree=git(repo,'write-tree'),mixed=git(repo,'commit-tree',changedTree,'-p',EDITORIAL_BASE,'-m','mixed release');
  git(repo,'checkout','--detach',mixed);
  assert.notEqual(discover(EDITORIAL_BASE,mixed).status,0);
  const later=git(repo,'commit-tree',changedTree,'-p',reviewed,'-m','later ordinary unrelated change');
  git(repo,'checkout','--detach',later);
  await assert.rejects(()=>requireEditorialReleaseSource(repo,later),/EDITORIAL_RELEASE_SCOPE_NOT_APPROVED/);
  const ordinary=discover(reviewed,later);assert.equal(ordinary.status,0,ordinary.stderr);assert.equal(ordinary.stdout,unrelated+'\n');
 }finally{await rm(scratch,{recursive:true,force:true});}
});

test('editorial publish exits successfully only for verified publication with locale-pair refresh explicitly pending',()=>{
 const pending='PUBLICATION_VERIFIED_LOCALE_PAIR_REFRESH_PENDING';
 assert(publishedCliSucceeded({editorialRelease:true,operation:'publish',status:pending}));
 for(const status of ['VERIFIED','PLANNED','RECONCILIATION_REQUIRED','STOPPED'])assert(!publishedCliSucceeded({editorialRelease:true,operation:'publish',status}));
 assert(publishedCliSucceeded({editorialRelease:true,operation:'plan-publish',status:'PLANNED'}));
 assert(!publishedCliSucceeded({editorialRelease:true,operation:'plan-publish',status:pending}));
 for(const status of ['VERIFIED','PLANNED'])assert(publishedCliSucceeded({editorialRelease:false,operation:'publish',status}));
 assert(!publishedCliSucceeded({editorialRelease:false,operation:'publish',status:pending}));
});


test('ordinary push from the historical base without an editorial marker reaches its ordinary credential guard',async()=>{
 const scratch=await mkdtemp(path.join(tmpdir(),'ox0-editorial-ordinary-push-'));
 const current='b'.repeat(40),manifest='posts/request-scope-bean-context-boundary/article.json';
 const eventFile=path.join(scratch,'event.json');
 const cli=pathToFileURL(path.join(root,'scripts/published-cli.mjs')).href;
 const pushEnv={GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'push',GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:'luceat-lux-vestra/ox0-blog',GITHUB_RUN_ATTEMPT:'1',GITHUB_SHA:current,GITHUB_EVENT_PATH:eventFile,OX0_ARTICLE_SOURCE_SHA:current,OX0_ARTICLE_PREVIOUS_SHA:EDITORIAL_BASE};
 const invoke=ref=>spawnSync(process.execPath,['--input-type=module','-e',
  'import {runPublishedCli} from '+JSON.stringify(cli)+';process.argv=[process.execPath,"fixture",'+JSON.stringify(ref)+',"plan-publish"];try{await runPublishedCli("push")}catch(e){console.log(e.message)}'],
  {cwd:scratch,env:{PATH:process.env.PATH,...pushEnv},encoding:'utf8'}).stdout.trim();
 try{
  await writeFile(eventFile,JSON.stringify({before:EDITORIAL_BASE,after:current,ref:'refs/heads/main',forced:false,deleted:false}));
  assert.equal(invoke(manifest),'Ghost publication environment is not configured'); // no credentials, no request
  await writeFile(path.join(scratch,EDITORIAL_EVIDENCE),await readFile(path.join(root,EDITORIAL_EVIDENCE)));
  assert.equal(invoke('posts/local-llm-coding-agent-basic-operation/article.json'),'EDITORIAL_RELEASE_REQUIRES_EXPLICIT_DISPATCH');
  await writeFile(path.join(scratch,EDITORIAL_EVIDENCE),'invalid fixture');
  assert.equal(invoke(manifest),'EDITORIAL_RELEASE_SCOPE_NOT_APPROVED');
  await rm(path.join(scratch,EDITORIAL_EVIDENCE));await symlink(path.join(scratch,'missing-marker-target'),path.join(scratch,EDITORIAL_EVIDENCE));
  assert.equal(invoke(manifest),'EDITORIAL_RELEASE_SCOPE_NOT_APPROVED');
 }finally{await rm(scratch,{recursive:true,force:true});}
});
