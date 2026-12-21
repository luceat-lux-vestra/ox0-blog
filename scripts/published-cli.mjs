import { readFile } from 'node:fs/promises';
import { GhostAdminClient } from '../src/ghost-client.mjs';
import { loadHostRuntime } from '../src/host-runtime.mjs';
import { freshMainAuthority, runPublishedWorkflow } from '../src/published-workflow.mjs';
import { requireArticleMainPushContext, requireArticleWorkflowDispatchContext } from '../src/workflow-dispatch-control.mjs';

async function verifyPushEvent(context, previousSha) {
  const p=process.env.GITHUB_EVENT_PATH;
  if(!p)throw Error('protected push event file is required');
  const event=JSON.parse(await readFile(p,'utf8'));
  if(event.before!==previousSha||event.after!==context.sourceSha||event.ref!=='refs/heads/main'||event.forced!==false||event.deleted!==false) {
    throw Error('source and previous source must match the exact non-force main push');
  }
}
export async function runPublishedCli(kind) {
  const env=process.env;
  const [manifestRef,parameter,...extra]=process.argv.slice(2);
  if(!manifestRef||extra.length||(kind==='dispatch'&&parameter!=null))throw Error('exactly one Article manifest is required');
  const operation=kind==='push'?parameter:env.OX0_ARTICLE_OPERATION;
  const base={actions:env.GITHUB_ACTIONS,eventName:env.GITHUB_EVENT_NAME,ref:env.GITHUB_REF,
    sha:env.GITHUB_SHA,expectedSha:env.OX0_ARTICLE_SOURCE_SHA,manifestRef};
  const previousSha=env.OX0_ARTICLE_PREVIOUS_SHA;
  let context;
  if(kind==='push'){
    context=requireArticleMainPushContext(base);
    await verifyPushEvent(context,previousSha);
  }else{
    const legacyFormula='publish:'+manifestRef+'@'+env.OX0_ARTICLE_SOURCE_SHA;
    const confirm=env.OX0_ARTICLE_PUBLISH_CONFIRMATION??'';
    context=requireArticleWorkflowDispatchContext({...base,operation,
      publishConfirmation:operation==='publish'&&confirm===legacyFormula+':before:'+previousSha?legacyFormula:confirm});
    if(operation==='publish'&&confirm!==legacyFormula+':before:'+previousSha)throw Error('production workflow confirmation must include :before:<previous_source_sha>');
  }
  if(!['plan-publish','publish'].includes(operation))throw Error('only plan-publish or publish; PR drafts are replaced by HTML preview');
  if(!/^[a-f0-9]{40}$/.test(previousSha??''))throw Error('previous_source_sha must be exact lowercase 40-hex');
  const url=env.GHOST_ADMIN_URL,key=env.GHOST_ADMIN_API_KEY;
  if(!url||!key)throw Error('Ghost publication environment is not configured');
  const repoRoot=process.cwd(),repository=env.GITHUB_REPOSITORY;
  const assertFreshAuthority=freshMainAuthority({repository,sourceSha:context.sourceSha,token:env.GITHUB_TOKEN});
  const hostRuntime=await loadHostRuntime({repoRoot});
  const client=new GhostAdminClient({url,key});
  const result=await runPublishedWorkflow({context,repoRoot,priorSha:previousSha,repository,client,hostRuntime,
    planningOnly:operation==='plan-publish',authorizedFirst:kind==='push'&&env.GITHUB_RUN_ATTEMPT==='1',assertFreshAuthority});
  process.stdout.write(JSON.stringify(result)+'\n');
  if(result.status==='RECONCILIATION_REQUIRED')process.exitCode=1;
}
export async function guardedPublishedCli(kind) {
 try{await runPublishedCli(kind);}catch(error){
   // Transport diagnostics can include Ghost responses and IDs. Keep this
   // runtime's public output bounded to safe control messages.
   const msg=error instanceof Error?error.message:'unknown';
   const control=/^(Article .* (requires|may run only)|workflow source_sha must equal|production workflow confirmation must|exactly one Article manifest|source and previous source|protected push event file|only plan-publish|previous_source_sha|Ghost publication environment|trusted GitHub main read)/.test(msg);
   process.stderr.write(JSON.stringify({name:'PublicationStopped',message:control?msg:'PRECONDITION_FAILED; no automatic retry',reason:error?.reason??null})+'\n');
   process.exitCode=1;
 }
}
