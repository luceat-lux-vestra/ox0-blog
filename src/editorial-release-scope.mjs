// Exact one-time editorial batch. This file contains no Ghost credential or
// publication capability; only the existing explicitly confirmed dispatch may
// enter the adapter, on the exact current reviewed squash.
import {lstat,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {parseStrictJson} from './strict-json.mjs';

export const EDITORIAL_RELEASE='approved-editorial-release';
export const EDITORIAL_BASE='7c942f1052bf16c98fd2381e06ab7fcae9a6549b';
export const EDITORIAL_PRIOR='e3932e2b5e3068c772fe80b994117280dc1dcf2a';
export const EDITORIAL_EVIDENCE_SHA='95cbea88b6c1d94098a27447b4e849a600df28aac500abb21fc9be26db8bdcb4';
export const EDITORIAL_EVIDENCE='editorial-release-evidence.json';
const OWNER='luceat-lux-vestra/ox0-blog';
const SHA=/^[a-f0-9]{40}$/;
const own=(object,key)=>Object.hasOwn(object,key);
const stop=()=>{throw Error('EDITORIAL_RELEASE_SCOPE_NOT_APPROVED');};
function requireScope(value){if(!value)stop();}
function freeze(v){if(v&&typeof v==='object'){for(const x of Object.values(v))freeze(x);Object.freeze(v);}return v;}
function git(root,...args){return execFileSync('/usr/bin/git',['-C',root,...args],{env:{PATH:'/usr/bin:/bin',LC_ALL:'C',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_REPLACE_OBJECTS:'1',GIT_OPTIONAL_LOCKS:'0'},encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();}

async function readScope(repoRoot,allowAbsent){
 const file=path.join(repoRoot,EDITORIAL_EVIDENCE);
 let stat;
 try{stat=await lstat(file);}catch(error){
  // Only an ordinary push with no batch marker may continue without it.
  if(allowAbsent&&error?.code==='ENOENT')return null;
  throw error;
 }
 requireScope(stat.isFile()&&!stat.isSymbolicLink());
 const bytes=await readFile(file);
 requireScope(createHash('sha256').update(bytes).digest('hex')===EDITORIAL_EVIDENCE_SHA);
 const s=parseStrictJson(bytes.toString('utf8'));
 requireScope(s.version===1&&s.operation===EDITORIAL_RELEASE&&s.releaseBase===EDITORIAL_BASE&&s.priorSource===EDITORIAL_PRIOR&&s.activationAuthorized===false&&
  s.manifestRefs.length===9&&s.entries.length===16&&s.kickers.length===9&&s.conditionalPinCount===27&&s.entries.filter(x=>x.legacy).length===4&&s.manifestRefs.includes(s.guideManifest));
 return freeze(s);
}
export const readEditorialReleaseScope=repoRoot=>readScope(repoRoot,false);
export const readDeferredEditorialScope=repoRoot=>readScope(repoRoot,true);

// This verifies the exact source supplied by the protected caller. The owner
// confirmation and current-main checks bind that full commit SHA: a new clean
// commit requires a new exact confirmation, not this local shape check alone.
export async function requireEditorialReleaseSource(repoRoot,sourceSha){
 requireScope(typeof sourceSha==='string'&&SHA.test(sourceSha)&&!/^0+$/.test(sourceSha));
 requireScope(git(repoRoot,'rev-parse','--verify','--end-of-options',sourceSha+'^{commit}')===sourceSha&&
  git(repoRoot,'rev-parse','HEAD')===sourceSha&&git(repoRoot,'rev-list','--parents','-n','1',sourceSha)===sourceSha+' '+EDITORIAL_BASE);
 // The authorized operation includes its runtime, tests and source, not
 // just Article data. Ignored installed locked dependencies are expected;
 // every tracked change or other untracked file denies this exact operation.
 requireScope(git(repoRoot,'status','--porcelain','--untracked-files=all')==='');
 return readEditorialReleaseScope(repoRoot);
}
export function editorialReleaseFreshAuthority({repoRoot,sourceSha,readMain}){
 requireScope(typeof readMain==='function');
 return async()=>{
  await requireEditorialReleaseSource(repoRoot,sourceSha);
  await readMain();
  await requireEditorialReleaseSource(repoRoot,sourceSha);
 };
}
export function requireEditorialReleaseDispatch({kind,env,event,manifestRef,operation,previousSha}){
 requireScope(kind==='dispatch'&&manifestRef===EDITORIAL_RELEASE&&previousSha===EDITORIAL_PRIOR&&
  ['plan-publish','publish'].includes(operation)&&env.GITHUB_ACTIONS==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
  env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_REPOSITORY===OWNER&&env.GITHUB_RUN_ATTEMPT==='1'&&
  SHA.test(env.GITHUB_SHA??'')&&!/^0+$/.test(env.GITHUB_SHA)&&env.OX0_ARTICLE_SOURCE_SHA===env.GITHUB_SHA);
 const sha=env.GITHUB_SHA,confirmation=operation==='publish'?'publish:'+EDITORIAL_RELEASE+'@'+sha+':before:'+EDITORIAL_PRIOR:'';
 const inputs=event?.inputs,keys=['manifest_path','source_sha','previous_source_sha','operation','publish_confirmation'];
 requireScope(inputs&&Object.keys(inputs).length===keys.length&&keys.every(k=>own(inputs,k))&&
  inputs.manifest_path===EDITORIAL_RELEASE&&inputs.source_sha===sha&&inputs.previous_source_sha===EDITORIAL_PRIOR&&
  inputs.operation===operation&&inputs.publish_confirmation===confirmation&&(env.OX0_ARTICLE_PUBLISH_CONFIRMATION??'')===confirmation);
 return {context:{sourceSha:sha,manifestRef:EDITORIAL_RELEASE},operation,previousSha,authorizedFirst:false,editorialRelease:true};
}
