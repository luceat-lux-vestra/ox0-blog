import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {desiredPublishedPayload} from '../src/published-lifecycle.mjs';
import { normalizeKnownCoverBinding, verifyUnchangedKnownCover, verifiedKnownCoverUrl } from '../src/published-cover-provenance.mjs';

const sourceDigest = 'sha256:'+'1'.repeat(64);
const bytes = Buffer.from('reviewed encoded image bytes');
const deliveryDigest = 'sha256:'+createHash('sha256').update(bytes).digest('hex');
const publicUrl = 'https://site.example/article/';
const imageUrl = 'https://site.example/content/images/2026/12/cover.png';
const featureImage = {ref:'assets/cover.png',sourceFingerprint:sourceDigest,publicUrl:imageUrl,deliveryFingerprint:deliveryDigest};
const previous = { projection:{featureImage:'/prior/assets/cover.png',featureImageFingerprint:sourceDigest} };
const desired = { projection:{featureImage:'/current/assets/cover.png',featureImageFingerprint:sourceDigest} };
function response(url, body=bytes, type='image/png'){
 const result=new Response(body,{headers:{'Content-Type':type}});
 Object.defineProperty(result,'url',{value:url});return result;
}
function options(overrides={}){
 return {prior:previous,priorRoot:'/prior',desired,repoRoot:'/current',binding:{publicUrl,featureImage},
  client:{getPublicationSiteOrigin:async()=> 'https://site.example'},fetchImpl:async url=>response(url),...overrides};
}

test('verified known cover is bound to exact prior and desired prepared projection objects',async()=>{
 const proof=await verifyUnchangedKnownCover(options());
 assert.equal(verifiedKnownCoverUrl(previous,proof),imageUrl);
 assert.equal(verifiedKnownCoverUrl(desired,proof),imageUrl);
 assert.throws(()=>verifiedKnownCoverUrl({...desired},proof),/REQUIRES_PROVENANCE/);
 assert.throws(()=>verifiedKnownCoverUrl(desired,{...proof}),/REQUIRES_PROVENANCE/);
 const changed={projection:{...desired.projection}};
 const changedProof=await verifyUnchangedKnownCover(options({desired:changed}));
 changed.projection.featureImageFingerprint='sha256:'+'2'.repeat(64);
 assert.throws(()=>verifiedKnownCoverUrl(changed,changedProof),/REQUIRES_PROVENANCE/);
});
test('reviewed cover binding rejects external, unsafe and ambiguous locations or invalid source evidence',()=>{
 for(const url of ['http://site.example/content/images/x.png','https://other.example/content/images/x.png',
  'https://site.example/content/images/../secret.png','https://site.example/content/images/a%2Fb.png',
  'https://site.example/content/images/x.png?token=x','https://site.example/content/images/x.png#x',
  'https://user:pass@site.example/content/images/x.png','https://site.example/not-images/x.png']){
  assert.throws(()=>normalizeKnownCoverBinding({...featureImage,publicUrl:url},publicUrl),/invalid reviewed cover URL/);
 }
 for(const ref of ['../assets/cover.png','assets/../cover.png','assets\\cover.png','assets/cover.exe']){
  assert.throws(()=>normalizeKnownCoverBinding({...featureImage,ref},publicUrl),/invalid reviewed cover provenance/);
 }
 assert.throws(()=>normalizeKnownCoverBinding({...featureImage,deliveryFingerprint:'sha256:wrong'},publicUrl),/invalid reviewed cover provenance/);
 assert.throws(()=>normalizeKnownCoverBinding({...featureImage,sourceFingerprint:[sourceDigest]},publicUrl),/invalid reviewed cover provenance/);
 assert.throws(()=>normalizeKnownCoverBinding({...featureImage,deliveryFingerprint:[deliveryDigest]},publicUrl),/invalid reviewed cover provenance/);
 assert.throws(()=>normalizeKnownCoverBinding({...featureImage,unexpected:true},publicUrl),/invalid reviewed cover provenance/);
});
test('initial, removed, changed local covers and missing or stale source proof fail before delivery',async()=>{
 let reads=0;const noRead=async()=>{reads++;throw Error('unexpected delivery');};
 for(const override of [
  {prior:null},
  {binding:{publicUrl}},
  {desired:{projection:{featureImage:null}}},
  {desired:{projection:{featureImage:'https://site.example/remote.png'}}},
  {desired:{projection:{featureImage:'/current/assets/different.png',featureImageFingerprint:sourceDigest}}},
  {desired:{projection:{featureImage:'/current/assets/cover.png',featureImageFingerprint:'sha256:'+'2'.repeat(64)}}},
  {binding:{publicUrl,featureImage:{...featureImage,sourceFingerprint:'sha256:'+'2'.repeat(64)}}}
 ]){
  await assert.rejects(()=>verifyUnchangedKnownCover(options({...override,fetchImpl:noRead})),/REQUIRES_PROVENANCE|source fingerprint or ref mismatch/);
 }
 assert.equal(reads,0);
});
test('known cover delivery rejects unbound live site, failed or redirected, wrong type and mismatching bytes',async()=>{
 let reads=0;
 await assert.rejects(()=>verifyUnchangedKnownCover(options({client:{getPublicationSiteOrigin:async()=> 'https://other.example'},fetchImpl:async()=>{reads++;}})),/origin differs/);
 assert.equal(reads,0);
 for(const fetchImpl of [
  async url=>response(url,bytes,'text/html'),
  async url=>response('https://site.example/content/images/other.png'),
  async url=>response(url,Buffer.from('mismatch')),
  async url=>{const r=response(url);Object.defineProperty(r,'redirected',{value:true});return r;},
  async url=>{const r=response(url);r.headers.set('content-length',String(21*1024*1024));return r;},
  async url=>{const r=new Response(bytes,{status:206,headers:{'Content-Type':'image/png','Content-Range':'bytes 0-27/200'}});Object.defineProperty(r,'url',{value:url});return r;},
  async url=>{const r=response(url);r.headers.set('Content-Range','bytes 0-27/200');return r;},
  async url=>{const r=new Response(null,{status:404});Object.defineProperty(r,'url',{value:url});return r;}
 ]){
  await assert.rejects(()=>verifyUnchangedKnownCover(options({fetchImpl})),/unavailable or unsafe|fingerprint mismatch/);
 }
 assert.equal(await verifyUnchangedKnownCover(options({prior:{projection:{featureImage:null}},desired:{projection:{featureImage:null}},binding:null})),null);
});

test('historical positional null and authenticated cover proof retain named-payload parity without admitting forged cover proofs',async()=>{
 const noCover={variant:{locale:'en'},projection:{slug:'article',title:'Title',excerpt:'Deck',tags:['Rust'],visibility:'public'},compiledDocument:{htmlFragment:'<p>Body</p>'}};
 assert.deepEqual(desiredPublishedPayload(noCover,null),desiredPublishedPayload(noCover));
 const current={...noCover,projection:{...noCover.projection,...desired.projection}};
 const proof=await verifyUnchangedKnownCover(options({desired:current}));
 assert.deepEqual(desiredPublishedPayload(current,proof),desiredPublishedPayload(current,{coverProof:proof}));
 assert.equal(desiredPublishedPayload(current,proof).feature_image,imageUrl);
 assert.throws(()=>desiredPublishedPayload(current,{...proof}),/PUBLICATION_PROOF_OPTIONS_INVALID/);
 assert.throws(()=>desiredPublishedPayload({...current},proof),/PUBLICATION_PROOF_OPTIONS_INVALID/);
 assert.throws(()=>desiredPublishedPayload(current,proof,null),/PUBLICATION_PROOF_OPTIONS_INVALID/);
});
