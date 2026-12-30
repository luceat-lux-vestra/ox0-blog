// Historical one-time migration and recovery tests must remain anchored to the
// original authenticated twelve-record registry, not future editorial binding
// additions. No original execution source, hash or runtime guard is changed.
import {mkdtemp,rm,symlink} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {loadMigrationEvidence} from '../../src/approved-binding-migration-source.mjs';
import {loadDiagnosticEvidence} from '../../src/approved-post-diagnostic-source.mjs';
export const FROZEN_MIGRATION_SOURCE='23a109fb347d103e247be95b55b6eb3dfce86491';
export function frozenMigrationFile(root,file){
 return execFileSync('/usr/bin/git',['-C',root,'show',FROZEN_MIGRATION_SOURCE+':'+file],{encoding:'utf8',stdio:['ignore','pipe','pipe']});
}
async function withFrozenSource(root,source,operation){
 const scratch=await mkdtemp(path.join(tmpdir(),'ox0-frozen-binding-evidence-')),repo=path.join(scratch,'repo');
 const git=(cwd,...args)=>execFileSync('/usr/bin/git',['-c','core.hooksPath=/dev/null','-C',cwd,...args],{stdio:['ignore','pipe','pipe']});
 try{
  git(scratch,'clone','--shared','--no-checkout',root,repo);git(repo,'remote','remove','origin');
  git(repo,'checkout','--detach',source);
  return await operation(repo);
 }finally{await rm(scratch,{recursive:true,force:true});}
}

export const loadFrozenMigrationEvidence=root=>withFrozenSource(root,FROZEN_MIGRATION_SOURCE,loadMigrationEvidence);
export const loadFrozenDiagnosticEvidence=root=>withFrozenSource(root,'5fdecb488f1ee846b3211d7061ca5580084751d1',loadDiagnosticEvidence);


// The current publisher deliberately has a different named cover/SEO contract.
// The executed one-time engines are terminal and must remain byte-exact; run
// their inert HTTP fixture tests with their *own* accepted runtime and source
// tree. Only existing installed locked dependencies are linked into the
// temporary local checkout; there is no network, real Ghost client or key.
export async function openFrozenBindingEngine(root,kind){
 const allowed={
  migration:{source:FROZEN_MIGRATION_SOURCE,tree:'51c1237a38a8a02aafc0e3ff119ce71f3feb21e0',module:'approved-binding-migration.mjs'},
  recovery:{source:'7c942f1052bf16c98fd2381e06ab7fcae9a6549b',tree:'ff9fa638348664140fd14b99ea46bd0c20f198e3',module:'approved-binding-recovery.mjs'}
 };
 const choice=allowed[kind];if(!choice)throw Error('Unknown historical binding engine fixture');
 const scratch=await mkdtemp(path.join(tmpdir(),'ox0-frozen-binding-engine-')),repo=path.join(scratch,'repo');
 const close=()=>rm(scratch,{recursive:true,force:true});
 const git=(cwd,...args)=>execFileSync('/usr/bin/git',['-c','core.hooksPath=/dev/null','-C',cwd,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 try{
  git(scratch,'clone','--shared','--no-checkout',root,repo);git(repo,'remote','remove','origin');
  git(repo,'checkout','--detach',choice.source);
  if(git(repo,'rev-parse','HEAD^{tree}')!==choice.tree)throw Error('Historical binding engine tree mismatch');
  await symlink(path.join(root,'node_modules'),path.join(repo,'node_modules'),'dir');
  return {engine:await import(pathToFileURL(path.join(repo,'src',choice.module)).href),close};
 }catch(error){await close();throw error;}
}
