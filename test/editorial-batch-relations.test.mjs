import test from 'node:test';
import assert from 'node:assert/strict';
import {makeSeoFixture,rawSeo} from './helpers/editorial-seo-fixture.mjs';
import {editorialAdminReceiptDigest,editorialSeoApprovalDigest,assertEditorialSeoAdmin} from '../src/editorial-seo-guard.mjs';

const subject={id:'a'.repeat(24),name:'AI',slug:'ai',visibility:'public'};
const language={id:'b'.repeat(24),name:'#blog-list-ko',slug:'hash-blog-list-ko',visibility:'internal'};
const kicker={id:'c'.repeat(24),name:'#editorial-kicker-fixture',slug:'hash-editorial-kicker-fixture',description:'REVIEWED',visibility:'internal'};
const binding={articleId:'fixture',variantId:'fixture-ko',locale:'ko-KR',ghostPostId:'d'.repeat(24),publicUrl:'https://example.invalid/fixture/',publishedAt:'2026-12-20T00:00:00Z'};
const prior={title:'Old title',custom_excerpt:'Old deck',lexical:'{old}',tags:[subject.name,language.name],slug:'fixture',feature_image:null,feature_image_alt:null,featured:false,visibility:'public',status:'published',canonical_url:null};
const desired={...prior,title:'New title',custom_excerpt:'New deck',lexical:'{new}',tags:[subject.name,kicker.name,language.name]};
function setup(){
 const before={...prior,...rawSeo(),id:binding.ghostPostId,url:binding.publicUrl,published_at:binding.publishedAt,updated_at:'2026-12-21T00:00:00Z',tags:[subject,language]};
 const f=makeSeoFixture({prior,desired,binding,kicker,raw:before});
 const entry={...f.entry,adminRelationsProof:{version:before.updated_at,relations:before.tags}};
 entry.adminReceiptSHA256=editorialAdminReceiptDigest({scope:f.scope,plan:f.plan,...entry.adminRelationsProof});entry.ownerApprovalSHA256=editorialSeoApprovalDigest(entry);
 const guard=f.create({...f.authority,entries:[entry]});
 const after={...before,...desired,...f.plan.patch,updated_at:'2026-12-22T00:00:00Z',tags:[subject,kicker,language]};
 return {before,after,guard};
}
test('exact prewrite relation receipt detects same-name/same-version changes and raw receipt drift',()=>{
 const f=setup();assert.doesNotThrow(()=>assertEditorialSeoAdmin(f.guard,f.before,'before'));
 for(const before of [
  {...f.before,updated_at:'2026-12-21T00:00:01Z'},
  {...f.before,tags:[{...subject,id:'e'.repeat(24)},language]},
  {...f.before,tags:[subject,{...language,visibility:'public'}]},
  {...f.before,tags:[subject,{...language,id:subject.id}]}
 ])assert.throws(()=>assertEditorialSeoAdmin(f.guard,before,'before'),/not verified/);
});
test('preserved public and existing language IDs plus exact acknowledged full ordered relations are mandatory',()=>{
 const f=setup();assert.doesNotThrow(()=>assertEditorialSeoAdmin(f.guard,f.after,'after'));
 for(const after of [
  {...f.after,tags:[{...subject,id:'e'.repeat(24)},kicker,language]},
  {...f.after,tags:[subject,kicker,{...language,id:'e'.repeat(24)}]},
  {...f.after,tags:[subject,{...kicker,id:'e'.repeat(24)},language]},
  {...f.after,updated_at:'2026-12-19T00:00:00Z'}
 ])assert.throws(()=>assertEditorialSeoAdmin(f.guard,after,'after'),/not verified/);
});
