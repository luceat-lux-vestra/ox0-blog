import test from 'node:test';
import assert from 'node:assert/strict';
import {requirePublishedCliInputs,publishedCliStopDiagnostic} from '../scripts/published-cli.mjs';
import {AssetPreparationFailure} from '../src/published-workflow.mjs';

const current='1'.repeat(40),before='2'.repeat(40);
const manifest='posts/fixture/article.json';
const exactPublish='publish:'+manifest+'@'+current+':before:'+before;
const common={GITHUB_ACTIONS:'true',GITHUB_REF:'refs/heads/main',GITHUB_SHA:current,
  OX0_ARTICLE_SOURCE_SHA:current,OX0_ARTICLE_PREVIOUS_SHA:before,GITHUB_RUN_ATTEMPT:'1'};
const form=(operation,confirm='')=>({manifest_path:manifest,source_sha:current,previous_source_sha:before,
   operation,publish_confirmation:confirm});
const dispatch=(operation,confirm='',inputs=form(operation,confirm),env={})=>requirePublishedCliInputs({
 kind:'dispatch',args:[manifest],event:{inputs},env:{...common,GITHUB_EVENT_NAME:'workflow_dispatch',
  OX0_ARTICLE_OPERATION:operation,OX0_ARTICLE_PUBLISH_CONFIRMATION:confirm,...env}});
const event={ref:'refs/heads/main',before,after:current,forced:false,deleted:false};
const push=(fields={},env={})=>requirePublishedCliInputs({kind:'push',args:[manifest,'publish'],
 event:{...event,...fields},env:{...common,GITHUB_EVENT_NAME:'push',...env}});

test('manual instructions require the exact event operation, exact previous SHA and exact confirmation',()=>{
 assert.equal(dispatch('plan-publish').operation,'plan-publish');
 assert.equal(dispatch('publish',exactPublish).authorizedFirst,false);
 assert.throws(()=>dispatch('publish','publish:'+manifest+'@'+current),/confirmation/);
 assert.throws(()=>dispatch('plan-publish',exactPublish),/must be empty/);
 assert.throws(()=>dispatch('draft'),/only plan-publish or publish/);
 assert.throws(()=>dispatch('publish',exactPublish,form('plan-publish')),/exact authorized workflow inputs/);
 assert.throws(()=>dispatch('publish',exactPublish,{...form('publish',exactPublish),previous_source_sha:'3'.repeat(40)}),/exact authorized workflow inputs/);
 assert.throws(()=>dispatch('plan-publish','',undefined,{GITHUB_EVENT_NAME:'schedule'}),/workflow_dispatch/);
 assert.throws(()=>dispatch('plan-publish','',undefined,{GITHUB_REF:'refs/heads/feature'}),/refs\/heads\/main/);
});
test('only the first real non-force protected-main push can authorize first creation',()=>{
 assert.equal(push().authorizedFirst,true);
 assert.equal(push({}, {GITHUB_RUN_ATTEMPT:'2'}).authorizedFirst,false);
 assert.throws(()=>push({forced:true}),/exact non-force main push/);
 assert.throws(()=>push({deleted:true}),/exact non-force main push/);
 assert.throws(()=>push({before:'3'.repeat(40)}),/exact non-force main push/);
 assert.throws(()=>push({}, {OX0_ARTICLE_PREVIOUS_SHA:'0'.repeat(40)}),/different nonzero/);
 assert.throws(()=>push({}, {OX0_ARTICLE_PREVIOUS_SHA:current}),/different nonzero/);
 assert.throws(()=>push({}, {GITHUB_EVENT_NAME:'schedule'}),/requires push/);
});


test('asset preparation failure exposes only confirmed source receipts and sanitized fixed diagnostics',()=>{
 const fingerprint='sha256:'+'a'.repeat(64);
 const receipt={ref:'assets/article/fixture.svg',fingerprint,action:'publish',
  url:'https://provider.invalid/secret?token=PROVIDER_TOKEN',key:'private-storage-key'};
 const cause=Object.assign(new Error('provider response includes PROVIDER_TOKEN and Ghost response secret'),{reason:'provider-private-reason'});
 for(const reason of ['ASSET_PUBLICATION_FAILED','ASSET_SOURCE_REVALIDATION_FAILED']){
  const error=new AssetPreparationFailure(reason,[receipt],cause);
  const diagnostic=publishedCliStopDiagnostic(error);
  assert.deepEqual(diagnostic,{name:'PublicationStopped',
   message:'ASSET_PREPARATION_STOPPED; no Ghost mutation; confirmed results only; no automatic retry',
   reason,completedAssets:[{ref:receipt.ref,fingerprint,action:'publish'}]});
  assert.doesNotMatch(JSON.stringify(diagnostic),/PROVIDER_TOKEN|private-storage-key|provider-private-reason|Ghost response secret|provider[.]invalid/);
  assert.equal(error.cause,cause);
 }
 assert.deepEqual(publishedCliStopDiagnostic(new AssetPreparationFailure('ASSET_PUBLICATION_FAILED',[],cause)).completedAssets,[]);
});


test('public precondition diagnostics allow fixed control text and known reasons only',()=>{
 const control='Article Ghost control surface requires GitHub Actions';
 assert.deepEqual(publishedCliStopDiagnostic(Error(control)),{name:'PublicationStopped',message:control,reason:null});
 const known=Object.assign(Error('private transport detail'),{reason:'KNOWN_PUBLIC_BINDING_REQUIRED'});
 assert.equal(publishedCliStopDiagnostic(known).reason,'KNOWN_PUBLIC_BINDING_REQUIRED');
 const untrusted=Object.assign(Error('production workflow confirmation must equal SECRET_TOKEN'),{reason:'SECRET_TOKEN'});
 assert.deepEqual(publishedCliStopDiagnostic(untrusted),{name:'PublicationStopped',
   message:'production workflow confirmation must match the exact authorized inputs',reason:null});
});
