#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {freshMainAuthority} from '../src/published-workflow.mjs';
import {createMigrationGhostAccess,migratePreparedBindings} from '../src/approved-binding-migration.mjs';
import {SITE,REPOSITORY,requireMigrationContext,validateMigrationSource,withHistoricalMigrationTargets,assertCleanMigrationCheckout} from '../src/approved-binding-migration-source.mjs';

try{
 const env=process.env,event=JSON.parse(await readFile(env.GITHUB_EVENT_PATH,'utf8'));
 const sourceSha=requireMigrationContext(env,event),repoRoot=process.cwd();
 const evidence=await validateMigrationSource({repoRoot,sourceSha});
 if(process.argv.length===3&&process.argv[2]==='--validate-source'){
  console.log(JSON.stringify({status:'MIGRATION_SOURCE_VERIFIED',scope:'KNOWN_PUBLIC_12_TAG_MIGRATION',activationAuthorized:false}));
 }else{
  if(process.argv.length!==2)throw Error('MIGRATION_CONTEXT_NOT_APPROVED');
  const url=new URL(env.GHOST_ADMIN_URL);if(url.origin!==SITE||url.pathname!=='/'||url.search||url.hash||url.username||url.password||!env.GHOST_ADMIN_API_KEY)throw Error('MIGRATION_ENVIRONMENT_NOT_APPROVED');
  const readMain=freshMainAuthority({repository:REPOSITORY,sourceSha,token:env.GITHUB_TOKEN});
  const assertFreshAuthority=async()=>{assertCleanMigrationCheckout(repoRoot,sourceSha);await readMain();assertCleanMigrationCheckout(repoRoot,sourceSha);};
  // No Ghost credentialed request occurs before exact source and current-main
  // proof. No generic Ghost mutation capability is exposed to the engine.
  await assertFreshAuthority();
  const access=createMigrationGhostAccess({key:env.GHOST_ADMIN_API_KEY,targets:evidence.targets});
  const report=await withHistoricalMigrationTargets({repoRoot,evidence,client:access},({priorRoot,targets})=>migratePreparedBindings({repoRoot,priorRoot,targets,access,assertFreshAuthority}));
  console.log(JSON.stringify(report));if(report.status!=='VERIFIED')process.exitCode=1;
 }
}catch{
 // Never serialize Ghost IDs, versions, raw tags, payloads, provider error
 // causes, credentials or request/response bodies into Actions logs.
 console.error(JSON.stringify({status:'MIGRATION_STOPPED',scope:'KNOWN_PUBLIC_12_TAG_MIGRATION',activationAuthorized:false}));process.exitCode=1;
}
