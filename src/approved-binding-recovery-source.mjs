import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {parseStrictJson} from './strict-json.mjs';
import {SITE,REPOSITORY,PRIOR,REGISTRY_SHA,SCOPE_SHA,loadMigrationEvidence,assertCleanMigrationCheckout} from './approved-binding-migration-source.mjs';

export {SITE,REPOSITORY,PRIOR};
export const INCIDENT_RUN=52711766809;
export const ORIGINAL_SOURCE='23a109fb347d103e247be95b55b6eb3dfce86491';
const ORIGINAL_TREE='51c1237a38a8a02aafc0e3ff119ce71f3feb21e0';
const ORIGINAL_PARENT='17026024888c017f888665c76deccb0fea746ec3';
// Independently reviewed diagnostic run 52729278523 established first MODERN_EXACT.
// These source and receipt pins do not by themselves grant live execution authority.
const DIAGNOSTIC_SOURCE='5fdecb488f1ee846b3211d7061ca5580084751d1';
const DIAGNOSTIC_RAW_DIFF_SHA='637c4b63d327e816527fe7595c664be494f4a9ada39589c0e8d43f598a1375ae';
const DIAGNOSTIC_RECEIPT_SHA='f920d9aeb282ed5268289b7068c5e171ce493b61a1de2f94a2d175f6f6d74547';
const RECEIPT_PATH='scripts/approved-binding-recovery-evidence.json';
export const RECOVERY_PATHS=Object.freeze(['.github/dependency-update-policy.json','.github/repository-policy.json','.github/workflows/article-binding-recovery.yml','docs/approved-binding-recovery.md',RECEIPT_PATH,'scripts/check-workflow-security.mjs','scripts/recover-approved-bindings.mjs','scripts/workflow-security-parser.rb','src/approved-binding-recovery-source.mjs','src/approved-binding-recovery.mjs','test/approved-binding-recovery.test.mjs']);
const FROZEN_ORIGINAL_PATHS=Object.freeze(['published-bindings.json','scripts/approved-binding-migration-evidence.json','src/approved-binding-migration-source.mjs','src/approved-binding-migration.mjs','scripts/migrate-approved-bindings.mjs','.github/workflows/article-binding-migration.yml','test/approved-binding-migration.test.mjs']);
const SHA=/^[a-f0-9]{40}$/;const DIGEST=/^[a-f0-9]{64}$/;
const validSha=v=>typeof v==='string'&&SHA.test(v)&&!/^0+$/.test(v);
const validDigest=v=>typeof v==='string'&&DIGEST.test(v)&&!/^0+$/.test(v);
const digest=b=>createHash('sha256').update(b).digest('hex');
const fail=()=>{throw Error('RECOVERY_SOURCE_NOT_APPROVED');};
const requireTruth=v=>{if(!v)fail();};
const sameMembers=(a,b)=>a.length===b.length&&new Set(a).size===a.length&&b.every(x=>a.includes(x));
const keys=(v,expected)=>v&&typeof v==='object'&&!Array.isArray(v)&&sameMembers(Object.keys(v),expected);
const git=(root,args,encoding)=>execFileSync('/usr/bin/git',['-C',root,...args],{env:{PATH:'/usr/bin:/bin',LC_ALL:'C',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_REPLACE_OBJECTS:'1',GIT_OPTIONAL_LOCKS:'0'},stdio:['ignore','pipe','pipe'],encoding,maxBuffer:8*1024*1024});
const text=(root,args)=>git(root,args,'utf8').trim();
const pinned=()=>validSha(DIAGNOSTIC_SOURCE)&&validDigest(DIAGNOSTIC_RAW_DIFF_SHA)&&validDigest(DIAGNOSTIC_RECEIPT_SHA);
const exactCommit=(root,sha)=>{requireTruth(validSha(sha)&&text(root,['rev-parse','--verify','--end-of-options',sha+'^{commit}'])===sha);return sha;};

export function assertRecoveryReceipt(receipt,{diagnosticSource,firstIdentityDigest}){
 const fields=['version','status','incidentRun','originalMigrationSource','diagnosticSource','diagnosticTree','diagnosticRun','diagnosticScopeSha256','diagnosticReportSha256','first'];
 const proof=['classification','identityDigest','versionDigest','tagRelationsDigest','seoSnapshotDigest','immutableFieldsDigest','exactModernTagOrder','immutableFieldsExact','publicAssetDeliveryVerified','boundPublicIdentity','publishedDateMatches','exactMetadataVersionStable','seoExact'];
 requireTruth(keys(receipt,fields)&&receipt.version===1&&receipt.status==='AUTHENTICATED_FIRST_MODERN_VERIFIED'&&receipt.incidentRun===INCIDENT_RUN&&receipt.originalMigrationSource===ORIGINAL_SOURCE&&validSha(diagnosticSource)&&receipt.diagnosticSource===diagnosticSource&&validSha(receipt.diagnosticTree)&&Number.isSafeInteger(receipt.diagnosticRun)&&receipt.diagnosticRun>0&&receipt.diagnosticRun!==INCIDENT_RUN&&validDigest(receipt.diagnosticScopeSha256)&&validDigest(receipt.diagnosticReportSha256));
 const f=receipt.first;requireTruth(keys(f,proof)&&f.classification==='MODERN_EXACT'&&validDigest(firstIdentityDigest)&&f.identityDigest===firstIdentityDigest&&proof.slice(2,6).every(k=>validDigest(f[k]))&&proof.slice(6).every(k=>f[k]===true));
 return Object.freeze(Object.fromEntries(['versionDigest','tagRelationsDigest','seoSnapshotDigest','immutableFieldsDigest'].map(k=>[k,f[k]])));
}

export function requiredRecoveryConfirmation(sourceSha){
 requireTruth(pinned()&&validSha(sourceSha));
 return 'recover-known-public-remaining-11:'+sourceSha+':incident:'+INCIDENT_RUN+':diagnostic:'+DIAGNOSTIC_RECEIPT_SHA+':registry:'+REGISTRY_SHA+':scope:'+SCOPE_SHA;
}
export function requireRecoveryContext(env,event){
 const i=event?.inputs,sourceSha=env.GITHUB_SHA;
 requireTruth(pinned()&&env.GITHUB_ACTIONS==='true'&&env.GITHUB_EVENT_NAME==='workflow_dispatch'&&env.GITHUB_REF==='refs/heads/main'&&env.GITHUB_REPOSITORY===REPOSITORY&&env.GITHUB_RUN_NUMBER==='1'&&env.GITHUB_RUN_ATTEMPT==='1'&&validSha(sourceSha)&&keys(i,['source_sha','confirmation'])&&i.source_sha===sourceSha&&env.OX0_RECOVERY_SOURCE_SHA===sourceSha&&i.confirmation===requiredRecoveryConfirmation(sourceSha)&&env.OX0_RECOVERY_CONFIRMATION===i.confirmation);
 return sourceSha;
}
export async function validateRecoverySource({repoRoot,sourceSha}){
 // Unpinned or mismatched source authority fails before credentials.
 requireTruth(pinned());assertCleanMigrationCheckout(repoRoot,sourceSha);
 exactCommit(repoRoot,ORIGINAL_SOURCE);requireTruth(text(repoRoot,['rev-parse',ORIGINAL_SOURCE+'^{tree}'])===ORIGINAL_TREE);
 requireTruth(text(repoRoot,['rev-list','--parents','-n','1',ORIGINAL_SOURCE])===ORIGINAL_SOURCE+' '+ORIGINAL_PARENT);
 exactCommit(repoRoot,DIAGNOSTIC_SOURCE);
 requireTruth(text(repoRoot,['rev-list','--parents','-n','1',DIAGNOSTIC_SOURCE])===DIAGNOSTIC_SOURCE+' '+ORIGINAL_SOURCE);
 requireTruth(text(repoRoot,['rev-list','--parents','-n','1',sourceSha])===sourceSha+' '+DIAGNOSTIC_SOURCE);
 const delta=git(repoRoot,['diff','--raw','--no-abbrev','--no-renames','--no-ext-diff','-z',ORIGINAL_SOURCE,DIAGNOSTIC_SOURCE]);requireTruth(digest(delta)===DIAGNOSTIC_RAW_DIFF_SHA);
 const paths=git(repoRoot,['diff','--name-only','--no-renames','-z',DIAGNOSTIC_SOURCE,sourceSha],'utf8').split('\0').filter(Boolean);
 requireTruth(sameMembers(paths,RECOVERY_PATHS));
 // The incident workflow, engine, old registry and tests remain untouched.
 git(repoRoot,['diff','--quiet',ORIGINAL_SOURCE,sourceSha,'--',...FROZEN_ORIGINAL_PATHS]);
 const bytes=await readFile(path.join(repoRoot,RECEIPT_PATH));requireTruth(digest(bytes)===DIAGNOSTIC_RECEIPT_SHA);
 const receipt=parseStrictJson(bytes.toString('utf8')),evidence=await loadMigrationEvidence(repoRoot);
 requireTruth(evidence.targets[0].articleId==='muse-glimmer-1-5-sol-hard-coding-deathmatch'&&evidence.targets[0].locale==='ko-KR');
 const firstProof=assertRecoveryReceipt(receipt,{diagnosticSource:DIAGNOSTIC_SOURCE,firstIdentityDigest:evidence.targets[0].identityDigest});
 requireTruth(text(repoRoot,['rev-parse',DIAGNOSTIC_SOURCE+'^{tree}'])===receipt.diagnosticTree);
 return {evidence,firstProof};
}
