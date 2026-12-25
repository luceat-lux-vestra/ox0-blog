import { readFile } from 'node:fs/promises';
import { GhostAdminClient } from '../src/ghost-client.mjs';
import { loadHostRuntime } from '../src/host-runtime.mjs';
import { freshMainAuthority, runPublishedWorkflow } from '../src/published-workflow.mjs';
import { requireArticleMainPushContext, requireArticleWorkflowDispatchContext } from '../src/workflow-dispatch-control.mjs';

export function requirePublishedCliInputs({kind, env, args, event}) {
  if (!['push','dispatch'].includes(kind)) throw Error('unknown published workflow kind');
  const [manifestRef,parameter,...extra]=args;
  if(!manifestRef||extra.length||(kind==='dispatch'&&parameter!=null))throw Error('exactly one Article manifest is required');
  const operation=kind==='push'?parameter:env.OX0_ARTICLE_OPERATION;
  if(!['plan-publish','publish'].includes(operation))throw Error('only plan-publish or publish; PR drafts are replaced by HTML preview');
  const base={actions:env.GITHUB_ACTIONS,eventName:env.GITHUB_EVENT_NAME,ref:env.GITHUB_REF,
    sha:env.GITHUB_SHA,expectedSha:env.OX0_ARTICLE_SOURCE_SHA,manifestRef};
  const previousSha=env.OX0_ARTICLE_PREVIOUS_SHA;
  if(!/^[a-f0-9]{40}$/.test(previousSha??'')||/^0+$/.test(previousSha)||previousSha===base.sha) {
    throw Error('previous_source_sha must be a different nonzero lowercase 40-hex SHA');
  }
  let context;
  if(kind==='push'){
    context=requireArticleMainPushContext(base);
    if(event?.before!==previousSha||event?.after!==context.sourceSha||event?.ref!=='refs/heads/main'||
       event?.forced!==false||event?.deleted!==false) throw Error('source and previous source must match the exact non-force main push');
  }else{
    const confirm=env.OX0_ARTICLE_PUBLISH_CONFIRMATION??'';
    context=requireArticleWorkflowDispatchContext({...base,operation,previousSourceSha:previousSha,publishConfirmation:confirm});
    const i=event?.inputs;
    if(!i||i.manifest_path!==context.manifestRef||i.source_sha!==context.sourceSha||i.previous_source_sha!==previousSha||
       i.operation!==operation||(i.publish_confirmation??'')!==confirm) throw Error('dispatch must match the exact authorized workflow inputs');
  }
  return {context,operation,previousSha,authorizedFirst:kind==='push'&&env.GITHUB_RUN_ATTEMPT==='1'};
}
export async function runPublishedCli(kind) {
  const env=process.env;
  if(!env.GITHUB_EVENT_PATH)throw Error('GitHub event file is required');
  const event=JSON.parse(await readFile(env.GITHUB_EVENT_PATH,'utf8'));
  const {context,operation,previousSha,authorizedFirst}=requirePublishedCliInputs({kind,env,args:process.argv.slice(2),event});
  const url=env.GHOST_ADMIN_URL,key=env.GHOST_ADMIN_API_KEY;
  if(!url||!key)throw Error('Ghost publication environment is not configured');
  const repoRoot=process.cwd(),repository=env.GITHUB_REPOSITORY;
  const assertFreshAuthority=freshMainAuthority({repository,sourceSha:context.sourceSha,token:env.GITHUB_TOKEN});
  const hostRuntime=await loadHostRuntime({repoRoot});
  const client=new GhostAdminClient({url,key});
  const result=await runPublishedWorkflow({context,repoRoot,priorSha:previousSha,repository,client,hostRuntime,
    planningOnly:operation==='plan-publish',authorizedFirst,assertFreshAuthority});
  process.stdout.write(JSON.stringify(result)+'\n');
  if(!['VERIFIED','PLANNED'].includes(result.status))process.exitCode=1;
}
export async function guardedPublishedCli(kind) {
 try{await runPublishedCli(kind);}catch(error){
   // Transport diagnostics can include Ghost responses and IDs. Keep this
   // runtime's public output bounded to safe control messages.
   const msg=error instanceof Error?error.message:'unknown';
   const control=/^(Article .* (requires|may run only)|workflow source_sha must equal|production workflow confirmation must|exactly one Article manifest|source and previous source|GitHub event file|dispatch must match|only plan-publish|previous_source_sha|Ghost publication environment|trusted GitHub main read)/.test(msg);
   process.stderr.write(JSON.stringify({name:'PublicationStopped',message:control?msg:'PRECONDITION_FAILED; no automatic retry',reason:error?.reason??null})+'\n');
   process.exitCode=1;
 }
}
