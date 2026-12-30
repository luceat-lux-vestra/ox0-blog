import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm,mkdir,readdir,symlink} from 'node:fs/promises';
import {execFileSync,spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {requirePublishedCliInputs,publishedCliSucceeded} from '../scripts/published-cli.mjs';
import {
 GUIDE_RECOVERY,GUIDE_RECOVERY_BASE,GUIDE_RECOVERY_EVIDENCE,GUIDE_MANIFEST,GUIDE_RECOVERY_PATHS,
 guideRecoveryConfirmation,requireApprovedGuideRecoverySource,guideRecoveryFreshAuthority
} from '../src/approved-guide-recovery-source.mjs';

const root=process.cwd(),sha='a'.repeat(40);
const makeEnv=sourceSha=>({
 GITHUB_ACTIONS:'true',GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REF:'refs/heads/main',GITHUB_REPOSITORY:'luceat-lux-vestra/ox0-blog',
 GITHUB_RUN_ATTEMPT:'1',GITHUB_RUN_NUMBER:'243',GITHUB_SHA:sourceSha,OX0_ARTICLE_SOURCE_SHA:sourceSha,
 OX0_ARTICLE_PREVIOUS_SHA:GUIDE_RECOVERY_BASE,OX0_ARTICLE_OPERATION:'publish',OX0_ARTICLE_PUBLISH_CONFIRMATION:guideRecoveryConfirmation(sourceSha)
});
const makeInputs=sourceSha=>({
 manifest_path:GUIDE_RECOVERY,source_sha:sourceSha,previous_source_sha:GUIDE_RECOVERY_BASE,operation:'publish',publish_confirmation:guideRecoveryConfirmation(sourceSha)
});
const call=(env=makeEnv(sha),inputs=makeInputs(sha),kind='dispatch',args=[GUIDE_RECOVERY])=>
 requirePublishedCliInputs({kind,env,args,event:{inputs}});
const error=/GUIDE_RECOVERY_SCOPE_NOT_APPROVED/;

test('only incident-specific publish, exact source and native run 243 attempt 1 reach Guide recovery',()=>{
 const c=call();assert.equal(c.guideRecovery,true);assert.equal(c.authorizedFirst,false);assert.equal(c.previousSha,GUIDE_RECOVERY_BASE);
 assert.equal(c.context.sourceSha,sha);assert.match(guideRecoveryConfirmation(sha),/:incident:52756446125:cover:sha256:fbb8b17c/);
 for(const bad of [
  {GITHUB_RUN_NUMBER:'242'},{GITHUB_RUN_NUMBER:'244'},{GITHUB_RUN_NUMBER:undefined},
  {GITHUB_RUN_ATTEMPT:'2'},{GITHUB_RUN_ATTEMPT:undefined},{GITHUB_REPOSITORY:'other/repo'},
  {GITHUB_REF:'refs/heads/other'},{GITHUB_EVENT_NAME:'push'},{GITHUB_ACTIONS:'false'},
  {OX0_ARTICLE_PREVIOUS_SHA:'b'.repeat(40)},{OX0_ARTICLE_SOURCE_SHA:'b'.repeat(40)},
  {OX0_ARTICLE_OPERATION:'plan-publish'},{OX0_ARTICLE_PUBLISH_CONFIRMATION:'wrong'}
 ])assert.throws(()=>call({...makeEnv(sha),...bad}),error);
 for(const bad of [
  {manifest_path:GUIDE_MANIFEST},{source_sha:'b'.repeat(40)},{previous_source_sha:'c'.repeat(40)},
  {operation:'plan-publish'},{publish_confirmation:'wrong'},{extra:'unapproved'}
 ])assert.throws(()=>call(makeEnv(sha),{...makeInputs(sha),...bad}),error);
 assert.throws(()=>call({...makeEnv(sha),GITHUB_EVENT_NAME:'push'},makeInputs(sha),'push',[GUIDE_RECOVERY,'publish']),error);
 assert(publishedCliSucceeded({guideRecovery:true,operation:'publish',status:'PUBLICATION_VERIFIED_LOCALE_PAIR_REFRESH_PENDING'}));
 for(const status of ['VERIFIED','PLANNED','RECONCILIATION_REQUIRED','STOPPED'])
  assert(!publishedCliSucceeded({guideRecovery:true,operation:'publish',status}));
 assert(!publishedCliSucceeded({guideRecovery:true,operation:'plan-publish',status:'PUBLICATION_VERIFIED_LOCALE_PAIR_REFRESH_PENDING'}));
});

test('Guide recovery exact parent and original source, pinned evidence, clean checkout and fresh main fence',async()=>{
 const scratch=await mkdtemp(path.join(tmpdir(),'ox0-guide-recovery-entry-')),repo=path.join(scratch,'repo');
 const git=(cwd,...args)=>execFileSync('/usr/bin/git',['-c','core.hooksPath=/dev/null','-c','commit.gpgSign=false','-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-C',cwd,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 try{
  git(scratch,'clone','--shared','--no-checkout',root,repo);git(repo,'remote','remove','origin');
  git(repo,'checkout','--detach',git(root,'rev-parse','HEAD'));
  // Future ordinary Article changes must not enter the fixed historical fixture.
  const unrelated='posts/fixture-unrelated-future-guide-recovery/article.json';
  await mkdir(path.dirname(path.join(repo,unrelated)),{recursive:true});
  await writeFile(path.join(repo,unrelated),'{}\n');
  git(repo,'add',unrelated);git(repo,'commit','-m','unrelated future Article fixture');
  const future=git(repo,'rev-parse','HEAD');
  const mixedTree=git(repo,'write-tree');
  const wrong=git(repo,'commit-tree',mixedTree,'-p',GUIDE_RECOVERY_BASE,'-m','wrong full future tree');
  git(repo,'checkout','--detach',wrong);
  await assert.rejects(()=>requireApprovedGuideRecoverySource(repo,wrong),error);
  git(repo,'checkout','--detach',GUIDE_RECOVERY_BASE);
  git(repo,'checkout',future,'--',...GUIDE_RECOVERY_PATHS);
  const tree=git(repo,'write-tree');
  assert.equal(git(repo,'ls-tree',tree,'--',unrelated),'');
  const reviewed=git(repo,'commit-tree',tree,'-p',GUIDE_RECOVERY_BASE,'-m','synthetic exact Guide recovery merge only');
  git(repo,'checkout','--detach',reviewed);
  const evidence=await requireApprovedGuideRecoverySource(repo,reviewed);
  assert(Object.isFrozen(evidence)&&Object.isFrozen(evidence.cover)&&Object.isFrozen(evidence.targets));
  assert.equal(evidence.manifestRef,GUIDE_MANIFEST);
  assert.equal(evidence.targets.length,2);
  assert.equal(evidence.incident.runNumber,242);
  assert.equal(evidence.recoveryRunNumber,243);
  await assert.rejects(()=>requireApprovedGuideRecoverySource(repo,GUIDE_RECOVERY_BASE),error);
  let mains=0;
  const fence=guideRecoveryFreshAuthority({repoRoot:repo,sourceSha:reviewed,readMain:async()=>{mains++;}});
  await fence();assert.equal(mains,1);
  const loose=path.join(repo,'untracked-guide-fixture.txt');
  try{
   await writeFile(loose,'not source');
   await assert.rejects(fence,error);assert.equal(mains,1);
  }finally{await rm(loose);}
  const evidencePath=path.join(repo,GUIDE_RECOVERY_EVIDENCE),original=await readFile(evidencePath);
  const racingFence=guideRecoveryFreshAuthority({repoRoot:repo,sourceSha:reviewed,readMain:async()=>writeFile(evidencePath,Buffer.concat([original,Buffer.from('\n')]))});
  try{await assert.rejects(racingFence,error);}
  finally{await writeFile(evidencePath,original);}
  await mkdir(path.join(repo,'node_modules'));
  for(const name of await readdir(path.join(root,'node_modules')))await symlink(path.join(root,'node_modules',name),path.join(repo,'node_modules',name));
  const event=path.join(scratch,'event.json');
  await writeFile(event,JSON.stringify({inputs:makeInputs(reviewed)}));
  const runValidator=(overrides={})=>spawnSync(process.execPath,['scripts/validate-guide-recovery.mjs'],{cwd:repo,env:{PATH:process.env.PATH,...makeEnv(reviewed),GITHUB_EVENT_PATH:event,...overrides},encoding:'utf8'});
  const ok=runValidator();assert.equal(ok.status,0,ok.stderr);assert.equal(JSON.parse(ok.stdout).articles,1);
  assert.notEqual(runValidator({GITHUB_RUN_NUMBER:'244'}).status,0);
  const discover=spawnSync('/usr/bin/python3',['-I','scripts/discover-article-publication.py',GUIDE_RECOVERY_BASE,reviewed],{cwd:repo,encoding:'utf8'});
  assert.equal(discover.status,0,discover.stderr);assert.equal(discover.stdout,'');
  await writeFile(evidencePath,Buffer.concat([original,Buffer.from('\n')]));
  git(repo,'add',GUIDE_RECOVERY_EVIDENCE);
  const altered=git(repo,'commit-tree',git(repo,'write-tree'),'-p',GUIDE_RECOVERY_BASE,'-m','altered scope');
  git(repo,'checkout','--detach',altered);await assert.rejects(()=>requireApprovedGuideRecoverySource(repo,altered),error);
  git(repo,'checkout','--detach',reviewed);
  const content=path.join(repo,GUIDE_MANIFEST);
  await writeFile(content,(await readFile(content,'utf8'))+'\n');git(repo,'add',GUIDE_MANIFEST);
  const mixed=git(repo,'commit-tree',git(repo,'write-tree'),'-p',GUIDE_RECOVERY_BASE,'-m','unreviewed source change');
  git(repo,'checkout','--detach',mixed);await assert.rejects(()=>requireApprovedGuideRecoverySource(repo,mixed),error);
  const later=git(repo,'commit-tree',tree,'-p',reviewed,'-m','later source');
  git(repo,'checkout','--detach',later);await assert.rejects(()=>requireApprovedGuideRecoverySource(repo,later),error);
 }finally{await rm(scratch,{recursive:true,force:true});}
});
