#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {GhostAdminClient} from '../src/ghost-client.mjs';
import {createApprovedInspectionReader,ghostGetOnly,inspectApprovedPrior,requireInspectionContext,validateApprovedPriorSource,SITE} from '../src/approved-prior-inspection.mjs';

try {
 const env=process.env, event=JSON.parse(await readFile(env.GITHUB_EVENT_PATH,'utf8'));
 const sourceSha=requireInspectionContext(env,event);
 if(process.argv.length===3&&process.argv[2]==='--validate-source'){
  await validateApprovedPriorSource({repoRoot:process.cwd(),sourceSha});
  process.stdout.write(JSON.stringify({status:'APPROVED_PRIOR_SOURCE_VERIFIED',activationAuthorized:false})+'\n');
 }else{
 if(process.argv.length!==2)throw Error('INSPECTION_CONTEXT_NOT_APPROVED');
 if(new URL(env.GHOST_ADMIN_URL).origin!==SITE||!env.GHOST_ADMIN_API_KEY)throw Error('INSPECTION_ENVIRONMENT_NOT_APPROVED');
 // No mutator is exposed to inspection code; the transport also independently
 // refuses non-GET, cross-origin and unrelated Ghost resource paths.
 const client=createApprovedInspectionReader(new GhostAdminClient({url:env.GHOST_ADMIN_URL,key:env.GHOST_ADMIN_API_KEY,fetchImpl:ghostGetOnly()}));
 const report=await inspectApprovedPrior({repoRoot:process.cwd(),sourceSha,client});
 process.stdout.write(JSON.stringify(report)+'\n');
 if(report.counts.blocked||report.counts.drift)process.exitCode=1;
 }
} catch {
 // Never print raw errors, request data, Lexical, or private metadata.
 process.stderr.write(JSON.stringify({status:'INSPECTION_STOPPED',activationAuthorized:false})+'\n');
 process.exitCode=1;
}
