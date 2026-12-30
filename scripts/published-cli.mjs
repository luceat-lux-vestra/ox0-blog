import { readFile } from 'node:fs/promises';
import { GhostAdminClient } from '../src/ghost-client.mjs';
import { loadHostRuntime } from '../src/host-runtime.mjs';
import { AssetPreparationFailure, freshMainAuthority, runPublishedWorkflow } from '../src/published-workflow.mjs';
import { requireArticleMainPushContext, requireArticleWorkflowDispatchContext } from '../src/workflow-dispatch-control.mjs';
import {GUIDE_RECOVERY,requireGuideRecoveryDispatch,requireApprovedGuideRecoverySource,guideRecoveryFreshAuthority} from '../src/approved-guide-recovery-source.mjs';
import {EDITORIAL_RELEASE,EDITORIAL_BASE,requireEditorialReleaseDispatch,requireEditorialReleaseSource,readDeferredEditorialScope,editorialReleaseFreshAuthority} from '../src/editorial-release-scope.mjs';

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
  if(manifestRef===GUIDE_RECOVERY)return requireGuideRecoveryDispatch({kind,env,event,manifestRef,operation,previousSha});
  if(manifestRef===EDITORIAL_RELEASE)return requireEditorialReleaseDispatch({kind,env,event,manifestRef,operation,previousSha});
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
  const {context,operation,previousSha,authorizedFirst,editorialRelease,guideRecovery}=requirePublishedCliInputs({kind,env,args:process.argv.slice(2),event});
  const repoRoot=process.cwd(),repository=env.GITHUB_REPOSITORY;
  // The exact reviewed editorial merge is source-only. Even if a caller tries
  // to bypass discovery, never let its push publish any of the deferred set.
  if(kind==='push'&&previousSha===EDITORIAL_BASE){
    const scope=await readDeferredEditorialScope(repoRoot);
    if(scope?.manifestRefs.includes(context.manifestRef))throw Error('EDITORIAL_RELEASE_REQUIRES_EXPLICIT_DISPATCH');
  }
  if(guideRecovery)await requireApprovedGuideRecoverySource(repoRoot,context.sourceSha);
  const editorialScope=editorialRelease?await requireEditorialReleaseSource(repoRoot,context.sourceSha):null;
  const url=env.GHOST_ADMIN_URL,key=env.GHOST_ADMIN_API_KEY;
  if(!url||!key)throw Error('Ghost publication environment is not configured');
  const readMain=freshMainAuthority({repository,sourceSha:context.sourceSha,token:env.GITHUB_TOKEN});
  const assertFreshAuthority=guideRecovery?guideRecoveryFreshAuthority({repoRoot,sourceSha:context.sourceSha,readMain}):editorialScope?editorialReleaseFreshAuthority({repoRoot,sourceSha:context.sourceSha,readMain}):readMain;
  const hostRuntime=await loadHostRuntime({repoRoot});
  const client=new GhostAdminClient({url,key});
  let result;
  if(guideRecovery){
    const {runApprovedGuideRecovery}=await import('../src/approved-guide-recovery.mjs');
    result=await runApprovedGuideRecovery({repoRoot,sourceSha:context.sourceSha,repository,client,hostRuntime,assertFreshAuthority,fetchImpl:globalThis.fetch});
  }else if(editorialScope){
    // Only the exact scoped manual dispatch may enter the reviewed adapter.
    const {runEditorialReleaseOperation}=await import('../src/editorial-release-operation.mjs');
    result=await runEditorialReleaseOperation({repoRoot,sourceSha:context.sourceSha,repository,client,hostRuntime,
      operation,assertFreshAuthority,fetchImpl:globalThis.fetch,scope:editorialScope});
  }else{
    result=await runPublishedWorkflow({context,repoRoot,priorSha:previousSha,repository,client,hostRuntime,
      planningOnly:operation==='plan-publish',authorizedFirst,assertFreshAuthority});
  }
  process.stdout.write(JSON.stringify(result)+'\n');
  if(!publishedCliSucceeded({editorialRelease:Boolean(editorialScope),guideRecovery,operation,status:result.status}))process.exitCode=1;
}
export function publishedCliSucceeded({editorialRelease,guideRecovery,operation,status}){
 if(guideRecovery)return operation==='publish'&&status==='PUBLICATION_VERIFIED_LOCALE_PAIR_REFRESH_PENDING';
 if(!editorialRelease)return ['VERIFIED','PLANNED'].includes(status);
 if(operation==='plan-publish')return status==='PLANNED';
 return operation==='publish'&&status==='PUBLICATION_VERIFIED_LOCALE_PAIR_REFRESH_PENDING';
}
export function publishedCliStopDiagnostic(error) {
  if(error instanceof AssetPreparationFailure){
   // Do not print the cause, provider URLs, storage keys or raw responses.
   // A missing receipt is not proof that an attempted upload did not occur.
   return {name:'PublicationStopped',message:'ASSET_PREPARATION_STOPPED; no Ghost mutation; confirmed results only; no automatic retry',
    reason:error.reason,completedAssets:error.completedAssets};
  }
  // Transport diagnostics can include Ghost responses and IDs. Keep this
  // runtime's public output bounded to safe control messages.
  const msg=error instanceof Error?error.message:'unknown';
  // Only fixed, source-defined public messages/reasons may cross the log
  // boundary. A transport or host adapter can supply arbitrary message and
  // reason text; a matching prefix or uppercase string alone is not proof.
  const controls=new Set([
   'Article Ghost control surface requires GitHub Actions',
   'Article Ghost control surface requires workflow_dispatch',
   'Article Ghost control surface may run only from refs/heads/main',
   'Article Ghost control surface requires lowercase 40-hex source SHAs',
   'Article main-push control surface requires GitHub Actions',
   'Article main-push control surface requires push',
   'Article main-push control surface may run only from refs/heads/main',
   'Article main-push control surface requires lowercase 40-hex source SHAs',
   'workflow source_sha must equal the exact workflow_dispatch main SHA',
   'workflow source_sha must equal the exact main push SHA',
   'exactly one Article manifest is required',
   'source and previous source must match the exact non-force main push',
   'GitHub event file is required',
   'dispatch must match the exact authorized workflow inputs',
   'only plan-publish or publish; PR drafts are replaced by HTML preview',
   'previous_source_sha must be a different nonzero lowercase 40-hex SHA',
   'Ghost publication environment is not configured',
   'trusted GitHub main read is unavailable',
   'GUIDE_RECOVERY_SCOPE_NOT_APPROVED',
   'EDITORIAL_RELEASE_SCOPE_NOT_APPROVED',
   'EDITORIAL_RELEASE_REQUIRES_EXPLICIT_DISPATCH'
  ]);
  const reasons=new Set([
   'PUBLIC_LOCALE_REQUIRED','LOCAL_FEATURE_IMAGE_REQUIRES_PROVENANCE','SUBJECT_TAGS_MUST_BE_PUBLIC',
   'KNOWN_PUBLIC_BINDING_REQUIRED','KNOWN_PUBLIC_BASELINE_REQUIRED','PUBLIC_URL_CHANGE_REQUIRES_SEPARATE_REVIEW',
   'GHOST_ID_OR_VERSION_INVALID','PUBLISHED_URL_OR_DATE_INVALID','PUBLIC_URL_OR_DATE_BASELINE_MISMATCH',
   'SLUG_OWNERSHIP_OR_COLLISION','MANUAL_DRIFT_OR_BASELINE_MISMATCH','LOCALE_SET_INVALID','DUPLICATE_SLUG',
   'LOCAL_BODY_ASSET_CHANGE_REQUIRES_PROVENANCE'
  ]);
  const message=controls.has(msg)?msg:msg.startsWith('production workflow confirmation must equal ')
   ?'production workflow confirmation must match the exact authorized inputs':'PRECONDITION_FAILED; no automatic retry';
  return {name:'PublicationStopped',message,reason:reasons.has(error?.reason)?error.reason:null};
}
export async function guardedPublishedCli(kind) {
 try{await runPublishedCli(kind);}catch(error){
   process.stderr.write(JSON.stringify(publishedCliStopDiagnostic(error))+'\n');
   process.exitCode=1;
 }
}
