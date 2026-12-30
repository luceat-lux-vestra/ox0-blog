#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {freshMainAuthority} from '../src/published-workflow.mjs';
import {createRecoveryGhostAccess,recoverPreparedBindings} from '../src/approved-binding-recovery.mjs';
import {SITE,REPOSITORY,requireRecoveryContext,validateRecoverySource} from '../src/approved-binding-recovery-source.mjs';
import {withHistoricalMigrationTargets,assertCleanMigrationCheckout} from '../src/approved-binding-migration-source.mjs';

try{
 const env=process.env,event=JSON.parse(await readFile(env.GITHUB_EVENT_PATH,'utf8'));
 const sourceSha=requireRecoveryContext(env,event),repoRoot=process.cwd();
 const {evidence,firstProof}=await validateRecoverySource({repoRoot,sourceSha});
 if(process.argv.length===3&&process.argv[2]==='--validate-source'){
  console.log(JSON.stringify({status:'RECOVERY_SOURCE_VERIFIED',scope:'RECOVERY_KNOWN_PUBLIC_REMAINING_11',activationAuthorized:false}));
 }else{
  if(process.argv.length!==2)throw Error('RECOVERY_CONTEXT_NOT_APPROVED');
  const url=new URL(env.GHOST_ADMIN_URL);if(url.origin!==SITE||url.pathname!=='/'||url.search||url.hash||url.username||url.password||!env.GHOST_ADMIN_API_KEY)throw Error('RECOVERY_ENVIRONMENT_NOT_APPROVED');
  const readMain=freshMainAuthority({repository:REPOSITORY,sourceSha,token:env.GITHUB_TOKEN});
  const assertFreshAuthority=async()=>{assertCleanMigrationCheckout(repoRoot,sourceSha);await readMain();assertCleanMigrationCheckout(repoRoot,sourceSha);};
  await assertFreshAuthority();
  const access=createRecoveryGhostAccess({key:env.GHOST_ADMIN_API_KEY,targets:evidence.targets,firstProof});
  const report=await withHistoricalMigrationTargets({repoRoot,evidence,client:access},({priorRoot,targets})=>recoverPreparedBindings({repoRoot,priorRoot,targets,access,assertFreshAuthority}));
  console.log(JSON.stringify(report));if(report.status!=='VERIFIED')process.exitCode=1;
 }
}catch{
 console.error(JSON.stringify({status:'RECOVERY_STOPPED',scope:'RECOVERY_KNOWN_PUBLIC_REMAINING_11',activationAuthorized:false}));process.exitCode=1;
}
