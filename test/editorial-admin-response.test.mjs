import test from 'node:test';
import assert from 'node:assert/strict';
import {exactEditorialAdminResponse} from '../src/editorial-release-operation.mjs';
const url='https://blog.ox0.uk/ghost/api/admin/tags/slug/hash-editorial-kicker-fixture/';
function response(raw,body,status,headers={},wrong=false){
 const r=new Response(body,{status,headers:{'content-type':'application/json',...headers}});
 Object.defineProperty(r,'url',{value:wrong?'https://blog.ox0.uk/incorrect/':raw});return r;
}
test('fixed Admin route distinguishes exact typed missing kicker from proxy error',async()=>{
 const opts={method:'GET'};
 for(const [body,status,expected] of [
  [{tags:[{id:'a'.repeat(24)}]},200,true],
  [{errors:[{type:'NotFoundError',message:'fixture absent'}]},404,true],
  [{errors:[{errorType:'NotFoundError',message:'fixture absent'}]},404,true],
  [{errors:[{type:'NotFoundError',errorType:'InternalServerError',message:'fixture absent'}]},404,false],
  [{errors:[{message:'proxy missing'}]},404,false],
  [{tags:[]},200,false],[{tags:[{},{}]},200,false],[{tags:[{}],errors:[{}]},200,false],
  [{tags:[{}]},206,false],[{tags:[{}]},302,false]
 ]){
  const delegate=async(raw,o)=>{assert.equal(o.redirect,'error');return response(raw,JSON.stringify(body),status);};
  if(expected)assert.equal((await exactEditorialAdminResponse(url,opts,delegate)).status,status);
  else await assert.rejects(()=>exactEditorialAdminResponse(url,opts,delegate));
 }
});
test('bounded exact-response read rejects malformed, duplicate JSON, wrong URL, type, range and oversized body',async()=>{
 for(const [body,headers,wrong] of [
  ['{"tags":[],"tags":[{}]}',{},false],
  [JSON.stringify({tags:[{}]}),{'content-range':'bytes 0-1/2'},false],
  [JSON.stringify({tags:[{}]}),{'content-length':'4194305'},false],
  [JSON.stringify({tags:[{}]}),{'content-type':'text/html'},false],
  [JSON.stringify({tags:[{}]}),{},true],
  ['X'.repeat(4194305),{},false]
 ])await assert.rejects(()=>exactEditorialAdminResponse(url,{method:'GET'},async raw=>response(raw,body,200,headers,wrong)));
});

import {createHash} from 'node:crypto';
import {GhostAdminClient} from '../src/ghost-client.mjs';
import {readKnownEditorialPublicPost} from '../src/editorial-release-operation.mjs';
test('a known public post that becomes draft/private never triggers an unfiltered Lexical read',async()=>{
 const id='a'.repeat(24),slug='fixture-post',site='https://blog.ox0.uk',publishedAt='2026-12-20T00:00:00Z';
 const binding={ghostPostId:id,publicUrl:site+'/'+slug+'/',publishedAt};
 const entry={identityDigest:createHash('sha256').update('ox0-prior-inspection-v1\0'+id).digest('hex'),slug,publicUrl:binding.publicUrl,publishedAt};
 const p={id,slug,url:binding.publicUrl,status:'published',visibility:'public',published_at:publishedAt,updated_at:publishedAt,title:'Fixture',lexical:'{"root":{}}',custom_excerpt:'Deck',feature_image:null,feature_image_alt:null,featured:false,tags:[],canonical_url:null,meta_title:null,meta_description:null,og_title:null,og_description:null,og_image:null,twitter_title:null,twitter_description:null,twitter_image:null};
 for(const state of ['public','draft','private']){
  let calls=0,unfiltered=0;
  const delegate=async(raw,opts)=>{
   calls++;
   const u=new URL(raw);
   if(u.pathname!=='/ghost/api/admin/posts/'||u.searchParams.get('filter')!=="id:'"+id+"'+status:published+visibility:public"){unfiltered++;throw Error('unfiltered fixture read');}
   assert.equal(opts.method,'GET');assert.equal(u.searchParams.get('formats'),'lexical');assert.equal(u.searchParams.get('limit'),'2');assert(u.searchParams.get('fields').includes('lexical'));
   // Ghost's server-side predicate omits the now-draft/private record, so
   // the response does not contain its Lexical content at all.
   const rows=state==='public'?[p]:[];
   return response(u.href,JSON.stringify({posts:rows,meta:{pagination:{page:1,limit:2,pages:rows.length,total:rows.length,next:null,prev:null}}}),200);
  };
  const client=new GhostAdminClient({url:site,key:'fixture:0123456789abcdef0123456789abcdef',fetchImpl:(raw,opts)=>exactEditorialAdminResponse(raw,opts,delegate)});
  if(state==='public')assert.equal((await readKnownEditorialPublicPost(client,binding,entry)).lexical,p.lexical);
  else await assert.rejects(()=>readKnownEditorialPublicPost(client,binding,entry));
  assert.equal(calls,1);assert.equal(unfiltered,0);
 }
});

import {verifyEditorialAggregateAssets} from '../src/editorial-release-operation.mjs';
import {verifyUnchangedKnownCover} from '../src/published-cover-provenance.mjs';
test('late earlier-Article cover byte drift defeats the aggregate after both locale delivery checks',async()=>{
 const site='https://blog.ox0.uk',root='/fixture',client={getPublicationSiteOrigin:async()=>site},deliveries=new Map(),trace=[],verifiers=new Map();
 for(const slug of ['first-article','later-article']){
  const ref='assets/'+slug+'.png',publicUrl=site+'/content/images/'+slug+'.png',bytes=Buffer.from('reviewed-'+slug),fp='sha256:'+createHash('sha256').update(bytes).digest('hex');
  deliveries.set(publicUrl,bytes);
  const prepared=()=>({projection:{featureImage:root+'/'+ref,featureImageFingerprint:fp}});
  const binding={publicUrl:site+'/'+slug+'/',featureImage:{ref,publicUrl,sourceFingerprint:fp,deliveryFingerprint:fp}};
  const fetchImpl=async(url,opts)=>{
   assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');trace.push(slug);
   const r=new Response(deliveries.get(url),{status:200,headers:{'content-type':'image/png'}});Object.defineProperty(r,'url',{value:url});return r;
  };
  verifiers.set(slug,()=>verifyUnchangedKnownCover({prior:prepared(),priorRoot:root,desired:prepared(),repoRoot:root,binding,client,fetchImpl}));
 }
 // Both per-Article checks initially succeeded. Then the first delivery
 // changed during the later Article's operation.
 await verifyEditorialAggregateAssets([...verifiers.keys()],verifiers);
 assert.deepEqual(trace,['first-article','later-article']);
 deliveries.set(site+'/content/images/first-article.png',Buffer.from('later changed earlier bytes'));
 await assert.rejects(()=>verifyEditorialAggregateAssets([...verifiers.keys()],verifiers),/fingerprint mismatch/);
 assert.deepEqual(trace,['first-article','later-article','first-article']);
});
