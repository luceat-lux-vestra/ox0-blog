import path from 'node:path';
import {createHash} from 'node:crypto';
import {crc32,inflateSync} from 'node:zlib';
import {PNG} from 'pngjs';
import {requireRepositoryAssetFile,readRepositoryAssetSnapshot} from './file-confinement.mjs';
import {requireRootPublicationSiteOrigin} from './article-links.mjs';
import {requireGhostCoverImageUrl} from './published-cover-provenance.mjs';

const MAX_BYTES=20*1024*1024;
const MAX_SIDE=4096;
const SIGNATURE=Buffer.from([137,80,78,71,13,10,26,10]);
const CHANNELS=new Map([[0,1],[2,3],[3,1],[4,2],[6,4]]);
const COLOR_INTERPRETATION=new Set(['gAMA','cHRM','iCCP','sRGB','sBIT','cICP','mDCV','cLLI','eXIf','pHYs']);
const plans=new WeakMap();
const receipts=new WeakMap();
const digest=bytes=>'sha256:'+createHash('sha256').update(bytes).digest('hex');

function pngHeader(bytes){
 if(!Buffer.isBuffer(bytes)||bytes.length<45||bytes.length>MAX_BYTES
   ||!bytes.subarray(0,8).equals(SIGNATURE)||bytes.readUInt32BE(8)!==13
   ||bytes.toString('ascii',12,16)!=='IHDR')throw Error('first cover must be a bounded PNG');
 const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20),channels=CHANNELS.get(bytes[25]);
 // This path deliberately supports 8-bit, non-interlaced PNG only. Bound the
 // decoded data before giving a remote or local compressed image to pngjs.
 if(!width||!height||width>MAX_SIDE||height>MAX_SIDE||bytes[24]!==8||!channels
   ||bytes[26]!==0||bytes[27]!==0||bytes[28]!==0)throw Error('unsupported first cover PNG dimensions or encoding');
 return {width,height,channels};
}

// PNG §11.3.4.3: absent pHYs means square display pixels. For this web
// cover, equal positive densities in either valid unit preserve that aspect
// regardless of physical print size. Non-square metadata stays byte-bound.
function squareDisplayPixels(data,idatCount){
 if(data.length!==9||idatCount!==0||![0,1].includes(data[8]))throw Error('invalid first cover PNG physical dimensions');
 const x=data.readUInt32BE(0),y=data.readUInt32BE(4);
 if(!x||!y)throw Error('invalid first cover PNG physical dimensions');
 return x===y;
}

// Validate chunk integrity and collect only the exact encoded pixel/color
// data; decompression and pixel validation happen after this structural pass.
function pngChunks(bytes){
 const idat=[],colors=new Map(),seenColors=new Set();let pos=8,ended=false,palette=false;
 while(pos+12<=bytes.length){
  const length=bytes.readUInt32BE(pos),kind=bytes.toString('latin1',pos+4,pos+8),end=pos+12+length;
  if(end>bytes.length||!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(kind)
    ||crc32(bytes.subarray(pos+4,end-4))!==bytes.readUInt32BE(end-4))throw Error('invalid first cover PNG chunk or checksum');
  if(['acTL','fcTL','fdAT'].includes(kind))throw Error('animated first cover PNG is unsupported');
  if(COLOR_INTERPRETATION.has(kind)){
   if(seenColors.has(kind))throw Error('repeated first cover color interpretation chunk');
   seenColors.add(kind);
   const data=bytes.subarray(pos+8,end-4);
   if(kind!=='pHYs'||!squareDisplayPixels(data,idat.length))colors.set(kind,digest(data));
  }
  if(kind==='IHDR'&&(pos!==8||length!==13))throw Error('invalid repeated first cover PNG header');
  if(kind==='PLTE'){if(palette||length<3||length>768||length%3!==0)throw Error('invalid first cover PNG palette');palette=true;}
  if(kind==='IDAT')idat.push(bytes.subarray(pos+8,pos+8+length));
  pos=end;
  if(kind==='IEND'){if(length!==0||pos!==bytes.length)throw Error('invalid first cover PNG termination');ended=true;break;}
 }
 if(!ended||idat.length===0)throw Error('incomplete first cover PNG');
 return {idat,colors};
}

function decodedPng(bytes){
 const {width,height,channels}=pngHeader(bytes);
 const {idat,colors}=pngChunks(bytes);
 const expected=height*(1+width*channels);
 // Validate the exact scanline length using bounded native inflation; pngjs
 // then checks CRCs and converts allowed PNG color types into RGBA.
 const compressed=Buffer.concat(idat);
 const inflated=inflateSync(compressed,{maxOutputLength:expected,info:true});
 if(inflated.buffer.length!==expected||inflated.engine.bytesWritten!==compressed.length)throw Error('invalid first cover PNG scanline length or trailing compressed data');
 const decoded=PNG.sync.read(bytes,{checkCRC:true});
 if(decoded.width!==width||decoded.height!==height||decoded.data.length!==width*height*4)throw Error('invalid first cover PNG pixel output');
 return {width,height,pixelFingerprint:digest(Buffer.concat([Buffer.from(width+'x'+height+'\0'),decoded.data])),
  colorFingerprint:digest(Buffer.from(JSON.stringify([...colors.entries()].sort(([a],[b])=>a.localeCompare(b)))))};
}

async function snapshot(prepared,repoRoot){
 const feature=prepared?.projection?.featureImage;
 const fingerprint=prepared?.projection?.featureImageFingerprint;
 if(typeof feature!=='string'||!path.isAbsolute(feature)||path.extname(feature).toLowerCase()!=='.png'
   ||typeof fingerprint!=='string'||!/^sha256:[a-f0-9]{64}$/.test(fingerprint))throw Error('first local cover requires reviewed PNG bytes');
 const confined=await requireRepositoryAssetFile(feature,repoRoot,'first local PNG cover');
 if(!confined.size||confined.size>MAX_BYTES)throw Error('first local PNG cover exceeds bound');
 const asset=await readRepositoryAssetSnapshot(feature,repoRoot,'first local PNG cover');
 if(asset.fingerprint!==fingerprint||asset.size>MAX_BYTES)throw Error('first local PNG source changed after review');
 const ref=path.relative(repoRoot,asset.absolutePath).split(path.sep).join('/');
 if(!ref.startsWith('assets/'))throw Error('first cover outside repository assets');
 return {asset,ref,decoded:decodedPng(asset.bytes)};
}

export async function prepareReviewedFirstPngCover(prepared,repoRoot){
 const {asset,ref,decoded}=await snapshot(prepared,repoRoot);
 const plan=Object.freeze({action:'upload-reviewed-local-png',ref,sourceFingerprint:asset.fingerprint,filename:asset.filename,size:asset.size,...decoded});
 plans.set(plan,{prepared,repoRoot});
 return plan;
}

export function isFirstPngPlan(plan){
 const target=plan&&plans.get(plan);
 return Boolean(target&&isPreparedFirstPngCover(target.prepared,plan));
}

export function isPreparedFirstPngCover(prepared,plan){
 return Boolean(plan&&plans.get(plan)?.prepared===prepared
  &&prepared.projection.featureImageFingerprint===plan.sourceFingerprint
  &&path.extname(prepared.projection.featureImage).toLowerCase()==='.png');
}

async function readDeliveredPng(url,fetchImpl){
 const response=await fetchImpl(url,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000)});
 const type=response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase();
 const length=response.headers.get('content-length');
 if(response.status!==200||response.headers.has('content-range')||response.redirected||response.url!==url
   ||type!=='image/png'||!response.body||(length!=null&&(!/^\d+$/.test(length)||Number(length)>MAX_BYTES))){
  try{await response.body?.cancel()}catch{/* The response remains invalid. */}
  throw Error('first cover delivery unavailable or unsafe');
 }
 const chunks=[];let sum=0;
 for await(const chunk of response.body){sum+=chunk.byteLength;if(sum>MAX_BYTES)throw Error('first cover delivery exceeds bound');chunks.push(Buffer.from(chunk));}
 return Buffer.concat(chunks);
}

async function revalidateFirstPngPlan(plan){
 const target=plans.get(plan);
 if(!target||!isPreparedFirstPngCover(target.prepared,plan))throw Error('unbound first local PNG cover');
 const {asset,ref,decoded}=await snapshot(target.prepared,target.repoRoot);
 if(ref!==plan.ref||asset.size!==plan.size||asset.fingerprint!==plan.sourceFingerprint||decoded.pixelFingerprint!==plan.pixelFingerprint||decoded.colorFingerprint!==plan.colorFingerprint){
  throw Error('first local PNG source changed after preflight');
 }
 return {asset,ref};
}

async function createVerifiedFirstPngReceipt({plan,ref,origin,publicUrl,fetchImpl,deliveryFingerprint}){
 const url=requireGhostCoverImageUrl(publicUrl,origin).href;
 if(path.posix.extname(new URL(url).pathname).toLowerCase()!=='.png')throw Error('uploaded first cover is not a PNG URL');
 const delivered=await readDeliveredPng(url,fetchImpl),actualFingerprint=digest(delivered);
 if(deliveryFingerprint!==undefined&&actualFingerprint!==deliveryFingerprint)throw Error('reused first cover delivery fingerprint mismatch');
 const pixels=decodedPng(delivered);
 if(pixels.pixelFingerprint!==plan.pixelFingerprint||pixels.colorFingerprint!==plan.colorFingerprint)throw Error('uploaded first cover pixels or color interpretation differ from reviewed source');
 const receipt=Object.freeze({ref,sourceFingerprint:plan.sourceFingerprint,publicUrl:url,deliveryFingerprint:actualFingerprint,...pixels});
 receipts.set(receipt,{plan,origin});
 return receipt;
}

export async function uploadReviewedFirstPngCover({plan,client,assertFreshAuthority,markWriteAttempted,fetchImpl=globalThis.fetch}){
 const {asset,ref}=await revalidateFirstPngPlan(plan);
 const origin=requireRootPublicationSiteOrigin(await client.getPublicationSiteOrigin());
 await assertFreshAuthority();
 markWriteAttempted();
 const uploaded=await client.uploadImageBytes({bytes:asset.bytes,filename:asset.filename},ref);
 return createVerifiedFirstPngReceipt({plan,ref,origin,publicUrl:uploaded?.url,fetchImpl});
}

// Recovery may use a previously uploaded, explicitly pinned delivery; this
// creates only the same in-memory capability after a fresh bounded public GET.
export async function reuseReviewedFirstPngCover({plan,client,publicUrl,deliveryFingerprint,fetchImpl=globalThis.fetch}){
 if(typeof deliveryFingerprint!=='string'||!/^sha256:[a-f0-9]{64}$/.test(deliveryFingerprint))throw Error('invalid reused first cover delivery fingerprint');
 const {ref}=await revalidateFirstPngPlan(plan);
 const origin=requireRootPublicationSiteOrigin(await client.getPublicationSiteOrigin());
 return createVerifiedFirstPngReceipt({plan,ref,origin,publicUrl,fetchImpl,deliveryFingerprint});
}

export function verifiedFirstPngCoverUrl(plan,receipt){
 if(!receipt||receipts.get(receipt)?.plan!==plan)throw Error('unverified first cover receipt');
 return receipt.publicUrl;
}

export async function verifyFirstPngCoverReceipt(receipt,client,fetchImpl=globalThis.fetch){
 const target=receipt&&receipts.get(receipt);
 if(!target)throw Error('unverified first cover receipt');
 const origin=requireRootPublicationSiteOrigin(await client.getPublicationSiteOrigin());
 if(new URL(origin).origin!==new URL(target.origin).origin)throw Error('first cover origin changed');
 requireGhostCoverImageUrl(receipt.publicUrl,origin);
 const delivered=await readDeliveredPng(receipt.publicUrl,fetchImpl);
 const pixels=decodedPng(delivered);
 if(digest(delivered)!==receipt.deliveryFingerprint||pixels.pixelFingerprint!==target.plan.pixelFingerprint
   ||pixels.colorFingerprint!==target.plan.colorFingerprint){
  throw Error('first cover delivery changed after upload verification');
 }
}
