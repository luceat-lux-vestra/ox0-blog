import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { runPublishedWorkflow } from '../src/published-workflow.mjs';
import { writePassingClaimProof } from './helpers/claim-proof-fixture.mjs';

const repo=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
const ref='posts/request-scope-bean-context-boundary/article.json';
const coverRef='assets/first-cover.png';
const site='https://fixture.invalid';
function git(cwd,...args){return execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','core.hooksPath=/dev/null',...args],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()}
const digest=bytes=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
function chunk(type,data,badCRC=false){
 const header=Buffer.alloc(8);header.writeUInt32BE(data.length);header.write(type,4,4,'ascii');
 const checksum=Buffer.alloc(4);checksum.writeUInt32BE((crc32(Buffer.concat([header.subarray(4),data]))+(badCRC?1:0))>>>0);
 return Buffer.concat([header,data,checksum]);
}
function insertAfterHeader(png,...extra){return Buffer.concat([png.subarray(0,33),...extra,png.subarray(33)]);}
function animatedPng(png){
 const width=png.readUInt32BE(16),height=png.readUInt32BE(20),actl=Buffer.alloc(8);actl.writeUInt32BE(2);
 const fctl=seq=>{const c=Buffer.alloc(26);c.writeUInt32BE(seq);c.writeUInt32BE(width,4);c.writeUInt32BE(height,8);c.writeUInt16BE(1,20);c.writeUInt16BE(10,22);return c;};
 const rows=[];for(let y=0;y<height;y++){const row=Buffer.alloc(1+4*width);for(let x=0;x<width;x++)row.set([0,0,255,255],1+x*4);rows.push(row);}
 const seq=Buffer.alloc(4);seq.writeUInt32BE(2);
 const second=Buffer.concat([chunk('fcTL',fctl(1)),chunk('fdAT',Buffer.concat([seq,deflateSync(Buffer.concat(rows))]))]);
 return Buffer.concat([png.subarray(0,33),chunk('acTL',actl),chunk('fcTL',fctl(0)),png.subarray(33,png.length-12),second,png.subarray(png.length-12)]);
}
function badAncillary(png){return insertAfterHeader(png,chunk('tEXt',Buffer.from('fixture\0value'),true));}
function trailingStream(png){let pos=8;while(pos+12<=png.length){const len=png.readUInt32BE(pos),end=pos+12+len;if(png.toString('ascii',pos+4,pos+8)==='IDAT')return Buffer.concat([png.subarray(0,pos),chunk('IDAT',Buffer.concat([png.subarray(pos+8,end-4),deflateSync(Buffer.from('trailing'))])),png.subarray(end)]);pos=end;}throw Error('no IDAT');}
function orientation(png){const exif=Buffer.from('4d4d002a00000008000101120003000000010006000000000000','hex');return insertAfterHeader(png,chunk('eXIf',exif));}
function invalidChunkType(png){const c=chunk('tEXt',Buffer.from('k\0v'));c[4]=0xf4;c.writeUInt32BE(crc32(c.subarray(4,c.length-4)),c.length-4);return insertAfterHeader(png,c);}
function changedColor(png){const gamma=Buffer.alloc(4);gamma.writeUInt32BE(100000);return insertAfterHeader(png,chunk('gAMA',gamma));}
function pngs(){
 const image={width:3,height:2,data:Buffer.from([255,0,0,255,0,255,0,255,0,0,255,255,1,2,3,255,7,9,11,128,9,11,13,255])};
 const source=PNG.sync.write(image,{deflateLevel:9,filterType:0});
 const delivered=PNG.sync.write(image,{deflateLevel:1,filterType:1});
 assert.notEqual(digest(source),digest(delivered));
 const wrong=PNG.sync.write({...image,data:Buffer.alloc(image.data.length,0)});
 return {source,delivered,wrong};
}
async function fixture(){
 const root=await mkdtemp(path.join(tmpdir(),'ox0-first-cover-'));
 git(root,'init','-q','-b','main');await mkdir(path.join(root,'posts'));await mkdir(path.join(root,'assets'));
 await writeFile(path.join(root,'posts','.gitkeep'),'');await writeFile(path.join(root,'assets','.gitkeep'),'');
 git(root,'add','.');git(root,'commit','-qm','no Article');const priorSha=git(root,'rev-parse','HEAD');
 await cp(path.join(repo,path.dirname(ref)),path.join(root,path.dirname(ref)),{recursive:true});
 const images=pngs();await writeFile(path.join(root,coverRef),images.source);
 const manifestPath=path.join(root,ref),manifest=JSON.parse(await readFile(manifestPath,'utf8'));
 for(const v of manifest.variants){v.publication.featureImage=coverRef;v.publication.featureImageAlt='Exact first cover';}
 await writeFile(manifestPath,JSON.stringify(manifest)+'\n');
 const proof=await writePassingClaimProof({repoRoot:root,manifestPath});
 manifest.translationCheckpoint.accepted=proof.translationFingerprints;
 manifest.readiness.checkpoint.sourceFingerprint=proof.articleSourceFingerprint;
 manifest.readiness.checkpoint.claimProofFingerprint=proof.fingerprint;
 await writeFile(manifestPath,JSON.stringify(manifest)+'\n');
 git(root,'add','.');git(root,'commit','-qm','reviewed new Article with exact PNG cover');
 const sourceSha=git(root,'rev-parse','HEAD');
 const posts=new Map(),imagesByUrl=new Map(),calls=[];let seq=50,time=0;
 const state={wrong:false,uploadFails:false,wrongUrl:false,partial:false,deliveryOverride:null,afterUpload:null,afterCreate:null,afterPromote:null};
 const client={
  async getPublicationSiteOrigin(){return site;},
  async getPostBySlug(slug){return [...posts.values()].find(p=>p.slug===slug)??null;},
  async getPageBySlug(){return null;},
  async getPostById(id){return structuredClone(posts.get(id));},
  async uploadImageBytes({bytes,filename},assetRef){
   calls.push('upload');assert.equal(digest(bytes),digest(images.source));assert.equal(filename,'first-cover.png');assert.equal(assetRef,coverRef);
   if(state.uploadFails)throw Error('unknown upload outcome');
   const url=site+'/content/images/2026/12/first-cover-'+(++seq)+'.png';imagesByUrl.set(url,state.deliveryOverride??(state.wrong?images.wrong:images.delivered));
   await state.afterUpload?.();return {url:state.wrongUrl?'https://untrusted.example/content/images/bad.png':url};
  },
  async createPost(payload){calls.push('create:'+payload.status);assert(imagesByUrl.has(payload.feature_image));const id=(++seq).toString(16).padStart(24,'0');
   const v={...payload,id,updated_at:'v'+(++time)};posts.set(id,v);await state.afterCreate?.(v);return structuredClone(v);},
  async updatePost(id,payload){calls.push('update:'+payload.status);const old=posts.get(id);assert.equal(old.updated_at,payload.updated_at);
   const v={...old,...payload,updated_at:'v'+(++time),published_at:'2026-12-21T13:45:00.000Z',url:site+'/'+old.slug+'/'};
   posts.set(id,v);await state.afterPromote?.(v);return structuredClone(v);}
 };
 const fetchImpl=async(url,opts)=>{assert(imagesByUrl.has(url));assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
  const response=new Response(imagesByUrl.get(url),state.partial?{status:206,headers:{'Content-Type':'image/png','Content-Range':'bytes 0-20/1000'}}:{headers:{'Content-Type':'image/png'}});Object.defineProperty(response,'url',{value:url});return response;};
 return {root,manifest,images,client,calls,state,posts,imagesByUrl,common:{context:{sourceSha,manifestRef:ref},repoRoot:root,priorSha,repository:'fixture/ox0',client,hostRuntime:{},planningOnly:true,authorizedFirst:true,assertFreshAuthority:async()=>{},fetchImpl}};
}

test('reviewed first local PNG is planned without upload, then uploaded and pixel-verified before exact first promotion',async()=>{
 const f=await fixture();try{
  const plan=await runPublishedWorkflow(f.common);
  assert.equal(plan.status,'PLANNED');assert.equal(f.calls.length,0);
  assert(plan.variants.every(v=>v.operation==='first'&&v.featureImage.action==='upload-reviewed-local-png'&&v.featureImage.sourceFingerprint===digest(f.images.source)&&!Object.hasOwn(v.featureImage,'publicUrl')));
  const result=await runPublishedWorkflow({...f.common,planningOnly:false});
  assert.equal(result.status,'VERIFIED');assert(result.variants.every(v=>v.state==='PUBLISHED_FIRST'&&v.featureImage.deliveryFingerprint===digest(f.images.delivered)&&v.featureImage.sourceFingerprint===digest(f.images.source)));
  assert.deepEqual(f.calls,['upload','create:draft','update:published','upload','create:draft','update:published']);
  assert.equal(f.posts.size,2);assert([...f.posts.values()].every(p=>p.status==='published'&&f.imagesByUrl.has(p.feature_image)));
 }finally{await rm(f.root,{recursive:true,force:true});}
});
test('first cover refuses upload on unauthorized first attempt and rejects changed/ambiguous delivery before create',async()=>{
 for(const mode of ['unauthorized','wrong-pixels','upload-fails','external-url','partial','animated','bad-crc','color-profile','trailing-stream','orientation','invalid-chunk-type']){
  const f=await fixture();try{
   if(mode==='unauthorized'){await assert.rejects(()=>runPublishedWorkflow({...f.common,planningOnly:false,authorizedFirst:false}),/PROVENANCE|KNOWN_PUBLIC_BINDING_REQUIRED/);assert.equal(f.calls.length,0);continue;}
   f.state.wrong=mode==='wrong-pixels';f.state.uploadFails=mode==='upload-fails';f.state.wrongUrl=mode==='external-url';f.state.partial=mode==='partial';
   if(mode==='animated')f.state.deliveryOverride=animatedPng(f.images.delivered);
   if(mode==='bad-crc')f.state.deliveryOverride=badAncillary(f.images.delivered);
   if(mode==='color-profile')f.state.deliveryOverride=changedColor(f.images.delivered);
   if(mode==='trailing-stream')f.state.deliveryOverride=trailingStream(f.images.delivered);
   if(mode==='orientation')f.state.deliveryOverride=orientation(f.images.delivered);
   if(mode==='invalid-chunk-type')f.state.deliveryOverride=invalidChunkType(f.images.delivered);
   const result=await runPublishedWorkflow({...f.common,planningOnly:false});
   assert.equal(result.status,'RECONCILIATION_REQUIRED');assert.equal(result.variants[0].state,'RECONCILIATION_REQUIRED');assert.equal(result.variants[1].state,'NOT_ATTEMPTED');
   assert.deepEqual(f.calls,['upload']);assert.equal(f.posts.size,0);
   await assert.rejects(()=>runPublishedWorkflow({...f.common,planningOnly:false,authorizedFirst:false}),/PROVENANCE|KNOWN_PUBLIC_BINDING_REQUIRED/);
   assert.deepEqual(f.calls,['upload']);
  }finally{await rm(f.root,{recursive:true,force:true});}
 }
});

test('cover delivery drift after staging stops before promotion, and drift after promotion stops later locales',async()=>{
 for(const phase of ['draft','published']){
  const f=await fixture();try{
   const mutate=post=>f.imagesByUrl.set(post.feature_image,f.images.wrong);
   if(phase==='draft')f.state.afterCreate=mutate;else f.state.afterPromote=mutate;
   const result=await runPublishedWorkflow({...f.common,planningOnly:false});
   assert.equal(result.status,'RECONCILIATION_REQUIRED');assert.equal(result.variants[0].state,'RECONCILIATION_REQUIRED');
   assert.equal(result.variants[1].state,'NOT_ATTEMPTED');assert(!Object.hasOwn(result.variants[0],'featureImage'));
   assert.deepEqual(f.calls,phase==='draft'?['upload','create:draft']:['upload','create:draft','update:published']);
   assert.equal(f.posts.size,1);assert.equal([...f.posts.values()][0].status,phase);
  }finally{await rm(f.root,{recursive:true,force:true});}
 }
});

test('bounded PNG plan rejects malformed source before upload and cannot be forged into an approved URL',async()=>{
 const {prepareReviewedFirstPngCover,verifiedFirstPngCoverUrl,isFirstPngPlan}=await import('../src/published-first-cover.mjs');
 const root=await mkdtemp(path.join(tmpdir(),'ox0-cover-bounds-'));
 try{
  await mkdir(path.join(root,'assets'));const file=path.join(root,coverRef);
  const source=pngs().source;
  async function prepare(bytes){await writeFile(file,bytes);return prepareReviewedFirstPngCover({projection:{featureImage:file,featureImageFingerprint:digest(bytes)}},root)}
  for(const bytes of [Buffer.from('not png'),Buffer.from(source),Buffer.from(source),Buffer.from(source)] .map((b,i)=>{
   if(i===1)b.writeUInt32BE(8192,16); // huge width
   if(i===2)b.writeUInt32BE(1,16); // compressed scanlines exceed declared width
   if(i===3)b[28]=1; // unsupported interlace
   return b;
  })){
   await assert.rejects(()=>prepare(bytes));
  }
  await assert.rejects(()=>prepare(animatedPng(source)),/animated/);
  await assert.rejects(()=>prepare(badAncillary(source)),/checksum/);
  await assert.rejects(()=>prepare(trailingStream(source)),/trailing compressed data/);
  await assert.rejects(()=>prepare(invalidChunkType(source)),/invalid first cover PNG chunk/);
  const oriented=await prepare(orientation(source));
  const plan=await prepare(source);assert.notEqual(oriented.colorFingerprint,plan.colorFingerprint);assert(isFirstPngPlan(plan));assert(!isFirstPngPlan({...plan}));
  assert.throws(()=>verifiedFirstPngCoverUrl(plan,{publicUrl:site+'/content/images/unverified.png'}),/unverified first cover receipt/);
 }finally{await rm(root,{recursive:true,force:true});}
});

function physicalDimensions(x,y,unit){
 const data=Buffer.alloc(9);data.writeUInt32BE(x);data.writeUInt32BE(y,4);data[8]=unit;return chunk('pHYs',data);
}

test('only valid square physical density is display-equivalent to absent metadata',async()=>{
 const {prepareReviewedFirstPngCover}=await import('../src/published-first-cover.mjs');
 const root=await mkdtemp(path.join(tmpdir(),'ox0-cover-physical-'));
 try{
  await mkdir(path.join(root,'assets'));const file=path.join(root,coverRef),source=pngs().source;
  const prepare=async bytes=>{await writeFile(file,bytes);return prepareReviewedFirstPngCover({projection:{featureImage:file,featureImageFingerprint:digest(bytes)}},root);};
  const plain=await prepare(source);
  for(const [x,y,unit] of [[2835,2835,1],[1,1,0],[300,300,1]]){
   const plan=await prepare(insertAfterHeader(source,physicalDimensions(x,y,unit)));
   assert.equal(plan.pixelFingerprint,plain.pixelFingerprint);
   assert.equal(plan.colorFingerprint,plain.colorFingerprint);
   assert.notEqual(plan.sourceFingerprint,plain.sourceFingerprint);
  }
  const nonSquare=await prepare(insertAfterHeader(source,physicalDimensions(2835,3000,1)));
  const autre=await prepare(insertAfterHeader(source,physicalDimensions(5670,6000,1)));
  assert.equal(nonSquare.pixelFingerprint,plain.pixelFingerprint);
  assert.notEqual(nonSquare.colorFingerprint,plain.colorFingerprint);
  assert.notEqual(nonSquare.colorFingerprint,autre.colorFingerprint);
  const square=physicalDimensions(2835,2835,1);
  for(const malformed of [chunk('pHYs',Buffer.alloc(8)),chunk('pHYs',Buffer.alloc(10)),physicalDimensions(0,0,1),physicalDimensions(0,1,0),physicalDimensions(1,0,1),physicalDimensions(1,1,2)]){
   await assert.rejects(()=>prepare(insertAfterHeader(source,malformed)),/physical dimensions/);
  }
  await assert.rejects(()=>prepare(insertAfterHeader(source,square,square)),/repeated first cover color interpretation/);
  await assert.rejects(()=>prepare(Buffer.concat([source.subarray(0,source.length-12),square,source.subarray(source.length-12)])),/physical dimensions/);
  const withGamma=await prepare(changedColor(source)),squareGamma=await prepare(insertAfterHeader(changedColor(source),square));
  assert.notEqual(withGamma.colorFingerprint,plain.colorFingerprint);assert.equal(withGamma.colorFingerprint,squareGamma.colorFingerprint);
  const oriented=await prepare(orientation(source)),squareOriented=await prepare(insertAfterHeader(orientation(source),square));
  assert.notEqual(oriented.colorFingerprint,plain.colorFingerprint);assert.equal(oriented.colorFingerprint,squareOriented.colorFingerprint);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('reused cover capability is GET-only, exact delivery-bound, and preserves semantic color and pixels',async()=>{
 const {prepareReviewedFirstPngCover,reuseReviewedFirstPngCover,verifiedFirstPngCoverUrl,verifyFirstPngCoverReceipt}=await import('../src/published-first-cover.mjs');
 const root=await mkdtemp(path.join(tmpdir(),'ox0-cover-reuse-'));
 try{
  await mkdir(path.join(root,'assets'));const file=path.join(root,coverRef),images=pngs(),url=site+'/content/images/2026/12/first-cover-existing.png';
  const prepared={projection:{featureImage:file,featureImageFingerprint:digest(images.source)}};await writeFile(file,images.source);
  const plan=await prepareReviewedFirstPngCover(prepared,root),delivery=insertAfterHeader(images.delivered,physicalDimensions(2835,2835,1));
  const client={async getPublicationSiteOrigin(){return site;},async uploadImageBytes(){assert.fail('reuse must never upload');}};
  let requests=0;const transport=(bytes,{status=200,responseUrl=url}={})=>async(raw,opts)=>{
   assert.equal(raw,url);assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.cache,'no-store');assert.equal(opts.headers,undefined);requests++;
   const reply=new Response(bytes,{status,headers:{'content-type':'image/png'}});Object.defineProperty(reply,'url',{value:responseUrl});return reply;
  };
  const reuse=(args={})=>reuseReviewedFirstPngCover({plan,client,publicUrl:url,deliveryFingerprint:digest(delivery),fetchImpl:transport(delivery),...args});
  const receipt=await reuse();assert.equal(verifiedFirstPngCoverUrl(plan,receipt),url);assert.equal(receipt.deliveryFingerprint,digest(delivery));assert.equal(receipt.pixelFingerprint,plan.pixelFingerprint);assert.equal(receipt.colorFingerprint,plan.colorFingerprint);assert(Object.isFrozen(receipt));
  await verifyFirstPngCoverReceipt(receipt,client,transport(delivery));assert.equal(requests,2);
  assert.throws(()=>verifiedFirstPngCoverUrl(plan,{...receipt}),/unverified first cover receipt/);
  for(const args of [{plan:{...plan}},{deliveryFingerprint:'not-a-digest'},{publicUrl:'https://untrusted.example/content/images/first-cover.png'},{publicUrl:url+'?v=1'},{publicUrl:site+'/content/images/first-cover.svg'}])await assert.rejects(()=>reuse(args));
  assert.equal(requests,2);
  await assert.rejects(()=>reuse({deliveryFingerprint:digest(images.delivered)}),/delivery fingerprint mismatch/);
  for(const bytes of [insertAfterHeader(images.delivered,physicalDimensions(2835,3000,1)),changedColor(delivery),orientation(delivery),images.wrong]){
   await assert.rejects(()=>reuse({deliveryFingerprint:digest(bytes),fetchImpl:transport(bytes)}),/pixels or color interpretation differ/);
  }
  await assert.rejects(()=>reuse({fetchImpl:transport(delivery,{status:206})}),/delivery unavailable/);
  await assert.rejects(()=>reuse({fetchImpl:transport(delivery,{responseUrl:site+'/content/images/different.png'})}),/delivery unavailable/);
  await assert.rejects(()=>verifyFirstPngCoverReceipt(receipt,client,transport(images.delivered)),/delivery changed/);
  await writeFile(file,images.wrong);const before=requests;
  await assert.rejects(()=>reuse(),/source changed/);assert.equal(requests,before);
 }finally{await rm(root,{recursive:true,force:true});}
});
