// Fixed recovery for the two Guide locales after incident #52756446125.
// This gate does not grant credentials or an ordinary first-publish capability.
import {lstat,readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {parseStrictJson} from './strict-json.mjs';

export const GUIDE_RECOVERY='approved-guide-recovery';
export const GUIDE_MANIFEST='posts/local-llm-coding-agent-basic-operation/article.json';
export const GUIDE_RECOVERY_BASE='ef53b5137d4df8f9aea0906bc6f5b3e40a9cae4a';
export const GUIDE_RECOVERY_BASE_TREE='2f0a93d40a85ab35cf72851bb6d42d050d361312';
export const GUIDE_RECOVERY_INCIDENT='52756446125';
export const GUIDE_RECOVERY_RUN_NUMBER='243';
export const GUIDE_RECOVERY_COVER='sha256:fbb8b17ce95a152f695d486297bf3867b9f16380ebb97ffc78614bd79ce5cd5a';
export const GUIDE_RECOVERY_EVIDENCE='guide-recovery-evidence.json';
export const GUIDE_RECOVERY_EVIDENCE_SHA='58e96fb7e78f3307770c5833537d8bbca811068fbcbcd96d1fb8fd320484307b';
const OWNER='luceat-lux-vestra/ox0-blog';
const SHA=/^[a-f0-9]{40}$/;
export const GUIDE_RECOVERY_PATHS=Object.freeze([
 '.github/workflows/article-ghost.yml','docs/published-only-workflow.md',GUIDE_RECOVERY_EVIDENCE,
 'src/approved-guide-recovery-source.mjs','src/approved-guide-recovery.mjs','src/published-workflow.mjs',
 'src/published-first-cover.mjs','scripts/validate-guide-recovery.mjs','scripts/published-cli.mjs',
 'scripts/workflow-security-parser.rb','scripts/check-workflow-security.mjs',
 'test/approved-guide-recovery-entry.test.mjs','test/approved-guide-recovery.test.mjs','test/published-first-cover.test.mjs',
 'test/fixtures/guide-recovery-cover-37.png'
]);
const allowedPaths=new Set(GUIDE_RECOVERY_PATHS);
const requiredPaths=[GUIDE_RECOVERY_EVIDENCE,'src/approved-guide-recovery.mjs','src/approved-guide-recovery-source.mjs',
 'scripts/published-cli.mjs','.github/workflows/article-ghost.yml'];
const need=ok=>{if(!ok)throw Error('GUIDE_RECOVERY_SCOPE_NOT_APPROVED');};
const own=(object,key)=>Object.hasOwn(object,key);
function freeze(value){
 if(value&&typeof value==='object'){
  for(const child of Object.values(value))freeze(child);
  Object.freeze(value);
 }
 return value;
}
function gitOutput(root,...args){
 return execFileSync('/usr/bin/git',['-C',root,...args],{env:{PATH:'/usr/bin:/bin',LC_ALL:'C',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_REPLACE_OBJECTS:'1',GIT_OPTIONAL_LOCKS:'0'},encoding:'utf8',stdio:['ignore','pipe','pipe']});
}
const git=(root,...args)=>gitOutput(root,...args).trim();
export function guideRecoveryConfirmation(sha){
 return 'publish:'+GUIDE_RECOVERY+'@'+sha+':incident:'+GUIDE_RECOVERY_INCIDENT+':cover:'+GUIDE_RECOVERY_COVER;
}
export function requireGuideRecoveryDispatch({kind,env,event,manifestRef,operation,previousSha}){
 need(kind==='dispatch'&&manifestRef===GUIDE_RECOVERY&&previousSha===GUIDE_RECOVERY_BASE&&
  operation==='publish'&&env.OX0_ARTICLE_OPERATION===operation&&env.OX0_ARTICLE_PREVIOUS_SHA===previousSha&&env.GITHUB_ACTIONS==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&
  env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_REPOSITORY===OWNER&&
  env.GITHUB_RUN_ATTEMPT==='1'&&env.GITHUB_RUN_NUMBER===GUIDE_RECOVERY_RUN_NUMBER&&
  SHA.test(env.GITHUB_SHA??'')&&!/^0+$/.test(env.GITHUB_SHA)&&
  env.GITHUB_SHA!==GUIDE_RECOVERY_BASE&&env.OX0_ARTICLE_SOURCE_SHA===env.GITHUB_SHA);
 const sha=env.GITHUB_SHA,confirmation=guideRecoveryConfirmation(sha);
 const i=event?.inputs,keys=['manifest_path','source_sha','previous_source_sha','operation','publish_confirmation'];
 need(i&&Object.keys(i).length===keys.length&&keys.every(k=>own(i,k))&&
  i.manifest_path===GUIDE_RECOVERY&&i.source_sha===sha&&i.previous_source_sha===GUIDE_RECOVERY_BASE&&
  i.operation===operation&&i.publish_confirmation===confirmation&&env.OX0_ARTICLE_PUBLISH_CONFIRMATION===confirmation);
 return {context:{sourceSha:sha,manifestRef:GUIDE_RECOVERY},operation,previousSha,authorizedFirst:false,guideRecovery:true};
}
export async function requireApprovedGuideRecoverySource(repoRoot,sourceSha){
 need(typeof sourceSha==='string'&&SHA.test(sourceSha)&&!/^0+$/.test(sourceSha));
 need(git(repoRoot,'rev-parse','--verify','--end-of-options',sourceSha+'^{commit}')===sourceSha&&
  git(repoRoot,'rev-parse','HEAD')===sourceSha&&
  git(repoRoot,'rev-list','--parents','-n','1',sourceSha)===sourceSha+' '+GUIDE_RECOVERY_BASE&&
  git(repoRoot,'rev-parse',GUIDE_RECOVERY_BASE+'^{tree}')===GUIDE_RECOVERY_BASE_TREE&&
  git(repoRoot,'status','--porcelain','--untracked-files=all')==='');
 // Exact original publication source, no Article/content, assets, bindings or
 // other publication configuration changes in this one reviewed recovery.
 const changed=gitOutput(repoRoot,'diff','--name-only','-z','--no-renames',GUIDE_RECOVERY_BASE,sourceSha);
 need(changed.endsWith('\0'));
 const paths=changed.slice(0,-1).split('\0');
 need(paths.every(p=>allowedPaths.has(p))&&requiredPaths.every(p=>paths.includes(p)));
 const file=path.join(repoRoot,GUIDE_RECOVERY_EVIDENCE),stat=await lstat(file);
 need(stat.isFile()&&!stat.isSymbolicLink());
 const data=await readFile(file);
 need(createHash('sha256').update(data).digest('hex')===GUIDE_RECOVERY_EVIDENCE_SHA);
 return freeze(parseStrictJson(data.toString('utf8')));
}
export function guideRecoveryFreshAuthority({repoRoot,sourceSha,readMain}){
 need(typeof readMain==='function');
 return async()=>{
  await requireApprovedGuideRecoverySource(repoRoot,sourceSha);
  await readMain();
  await requireApprovedGuideRecoverySource(repoRoot,sourceSha);
 };
}
