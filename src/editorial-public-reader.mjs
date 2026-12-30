import {parse,parseFragment} from 'parse5';
import {createHash} from 'node:crypto';
import {parseStrictJson} from './strict-json.mjs';
import {htmlFromSingleCardLexical} from './lexical.mjs';

const SITE='https://blog.ox0.uk',MAX=4*1024*1024;
const fail=()=>{throw Error('EDITORIAL_PUBLIC_RECEIPT_NOT_VERIFIED');};
const need=v=>{if(!v)fail();};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const hash=v=>createHash('sha256').update(JSON.stringify(v),'utf8').digest('hex');
const children=n=>n?.childNodes??[];
function find(n,p){return [...(p(n)?[n]:[]),...children(n).flatMap(c=>find(c,p))];}
function exactly(list){need(list.length===1);return list[0];}
const attr=(n,k)=>n.attrs?.find(a=>a.name===k)?.value;
const hasClass=(n,k)=>attr(n,'class')?.split(/\s+/).includes(k);
const text=n=>n.nodeName==='#text'?n.value:children(n).map(text).join('');
function strictText(n){const value=text(n);need(value.trim().length>0);return value.trim();}
// The anonymous HTML oracle cannot evaluate arbitrary computed CSS. Reject
// explicit hiding on the required projection nodes or their ancestors; the
// independently tested active theme handles rendered layout. A hidden text
// descendant must not make an otherwise empty visible header look correct.
function explicitlyHiddenStyle(style){
 const declarations=(style??'').replace(/\/\*[\s\S]*?\*\//g,'').split(';');
 return declarations.some(declaration=>{
  const colon=declaration.indexOf(':');if(colon<0)return false;
  const property=declaration.slice(0,colon).trim().toLowerCase();
  const raw=declaration.slice(colon+1).trim().toLowerCase();
  // Strip only a terminal !important declaration modifier. A backward
  // suffix check avoids the unanchored whitespace regex's repeated scans.
  const beforeImportant=raw.endsWith('important')?raw.slice(0,-'important'.length).trimEnd():raw;
  const value=raw.endsWith('important')&&beforeImportant.endsWith('!')?beforeImportant.slice(0,-1).trimEnd():raw;
  return (property==='display'&&value==='none')||
   (property==='visibility'&&['hidden','collapse'].includes(value))||
   (property==='content-visibility'&&value==='hidden')||
   (property==='opacity'&&/^(?:0(?:\.0*)?|\.0+)%?$/.test(value));
 });
}
function requireExplicitVisibility(node){
 for(let n=node;n;n=n.parentNode){
  if(n.tagName)need(attr(n,'hidden')===undefined&&attr(n,'aria-hidden')?.trim().toLowerCase()!=='true'&&!explicitlyHiddenStyle(attr(n,'style')));
 }
}
function strictVisibleText(node){
 requireExplicitVisibility(node);
 for(const t of find(node,n=>n.nodeName==='#text'&&n.value.trim().length>0))requireExplicitVisibility(t);
 return strictText(node);
}
function meta(doc,field){return attr(exactly(find(doc,n=>n.tagName==='meta'&&(attr(n,'name')===field||attr(n,'property')===field))),'content');}
function normalizedHref(value,base){
 const u=new URL(value,base);
 // The Ghost renderer adds exactly this public referral token to links.
 // Compare all other URL components and query values, not just link text.
 const q=[...u.searchParams.entries()].filter(([k,v])=>!(k==='ref'&&v==='blog.ox0.uk'));
 u.search='';for(const [k,v] of q)u.searchParams.append(k,v);
 return u.href;
}
function canonicalNode(n,base){
 if(n.nodeName==='#text')return ['text',n.value];
 if(n.nodeName==='#comment')return ['comment',n.data];
 need(typeof n.tagName==='string');
 return [n.namespaceURI,n.tagName,(n.attrs??[]).map(a=>[a.namespace??null,a.prefix??null,a.name,a.name==='href'?normalizedHref(a.value,base):a.value]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))),
  children(n).map(c=>canonicalNode(c,base)),n.content?children(n.content).map(c=>canonicalNode(c,base)):null];
}
function stripEdgeWhitespace(nodes){
 const list=[...nodes];while(list[0]?.nodeName==='#text'&&!list[0].value.trim())list.shift();
 while(list.at(-1)?.nodeName==='#text'&&!list.at(-1).value.trim())list.pop();return list;
}
function actualCard(section){
 const nodes=stripEdgeWhitespace(children(section));
 need(nodes[0]?.nodeName==='#comment'&&nodes[0].data.trim()==='kg-card-begin: html');
 need(nodes.at(-1)?.nodeName==='#comment'&&nodes.at(-1).data.trim()==='kg-card-end: html');
 const inside=stripEdgeWhitespace(nodes.slice(1,-1));
 need(!find({childNodes:inside},n=>n.nodeName==='#comment'&&/^kg-card-(?:begin|end):/.test(n.data.trim())).length);
 return inside;
}
function exactBody(section,lexical,url){
 const desired=stripEdgeWhitespace(children(parseFragment(htmlFromSingleCardLexical(lexical))));
 need(desired.length>0&&same(actualCard(section).map(n=>canonicalNode(n,url)),desired.map(n=>canonicalNode(n,url))));
}
function articleSchema(doc){
 const scripts=find(doc,n=>n.tagName==='script'&&attr(n,'type')==='application/ld+json');
 const parsed=scripts.map(n=>parseStrictJson(text(n))).filter(v=>v?.['@type']==='Article');
 return exactly(parsed);
}
const exactTime=(a,b)=>typeof a==='string'&&typeof b==='string'&&Number.isFinite(Date.parse(a))&&Date.parse(a)===Date.parse(b);
export function editorialPublicProjectionHash(payload){
 return hash(['editorial-expected-public-projection-v1',payload.slug,payload.title,payload.custom_excerpt,payload.lexical,payload.tags]);
}
export function qualifyEditorialPublicHtml({html,url,variantId,phase,payload,kicker,binding=null,requireLocalePair=true}){
 const location=new URL(url);need(location.origin===SITE&&location.href===url&&!location.search&&!location.hash&&!location.username&&!location.password&&location.pathname==='/'+payload.slug+'/');
 need(typeof html==='string'&&html.length<=MAX&&['before','after'].includes(phase));
 const doc=parse(html),head=exactly(find(doc,n=>n.tagName==='head'));const canonical=attr(exactly(find(head,n=>n.tagName==='link'&&attr(n,'rel')==='canonical')),'href');
 const article=exactly(find(doc,n=>n.tagName==='article'&&hasClass(n,'gh-article')));
 const body=exactly(find(doc,n=>n.tagName==='body'));
 const reserved=/^tag-hash-(?:blog-list-|editorial-kicker-|ox0-)/;
 const expectedClassTags=payload.tags.filter(t=>t.startsWith('#')).map(t=>'tag-hash-'+t.slice(1).toLowerCase().replace(/:/g,'-')).filter(t=>reserved.test(t)).sort();
 for(const node of [article,body]){
  const actual=(attr(node,'class')??'').split(/\s+/).filter(t=>reserved.test(t)).sort();
  need(same(actual,expectedClassTags));
 }
 const header=exactly(find(article,n=>n.tagName==='header'&&hasClass(n,'gh-article-header')));
 const headline=strictVisibleText(exactly(find(header,n=>n.tagName==='h1'&&hasClass(n,'gh-article-title'))));
 const deck=strictVisibleText(exactly(find(header,n=>hasClass(n,'gh-article-excerpt'))));
 const kickerNodes=find(header,n=>hasClass(n,'ox0-editorial-kicker'));
 const observedKicker=kickerNodes.length?strictVisibleText(exactly(kickerNodes)):null;
 need(headline===payload.title&&deck===payload.custom_excerpt&&observedKicker===(kicker?.description??null));
 const content=exactly(find(article,n=>n.tagName==='section'&&hasClass(n,'gh-content')));
 requireExplicitVisibility(content);exactBody(content,payload.lexical,url);
 const effective={documentTitle:strictText(exactly(find(head,n=>n.tagName==='title'))),metaDescription:meta(head,'description'),ogTitle:meta(head,'og:title'),ogDescription:meta(head,'og:description'),twitterTitle:meta(head,'twitter:title'),twitterDescription:meta(head,'twitter:description')};
 const schema=articleSchema(head),ogUrl=meta(head,'og:url'),twitterUrl=meta(head,'twitter:url'),ogImage=meta(head,'og:image'),twitterImage=meta(head,'twitter:image');
 const publishedAt=meta(head,'article:published_time'),modifiedAt=meta(head,'article:modified_time');
 const publicTags=find(head,n=>n.tagName==='meta'&&attr(n,'property')==='article:tag').map(n=>attr(n,'content'));
 need(canonical===url&&ogUrl===url&&twitterUrl===url&&schema.url===url&&schema.headline===effective.documentTitle&&schema.description===deck&&
  exactTime(schema.datePublished,publishedAt)&&exactTime(schema.dateModified,modifiedAt)&&Date.parse(modifiedAt)>=Date.parse(publishedAt)&&
  typeof ogImage==='string'&&ogImage===payload.feature_image&&twitterImage===ogImage&&schema.image?.url===ogImage&&
  same(publicTags,payload.tags.filter(t=>!t.startsWith('#')))&&Object.values(effective).every(s=>typeof s==='string'&&s.trim().length>0));
 if(binding)need(url===binding.publicUrl&&exactTime(publishedAt,binding.publishedAt));
 if(requireLocalePair){
  const alt=find(head,n=>n.tagName==='link'&&attr(n,'rel')==='alternate'&&['ko','en'].includes(attr(n,'hreflang')));
  const root=payload.slug.endsWith('-en')?payload.slug.slice(0,-3):payload.slug;
  need(alt.length===2&&attr(exactly(alt.filter(n=>attr(n,'hreflang')==='ko')),'href')===SITE+'/'+root+'/'&&attr(exactly(alt.filter(n=>attr(n,'hreflang')==='en')),'href')===SITE+'/'+root+'-en/');
 }
 return {kind:'EXACT_PUBLIC_EDITORIAL_SEO_RECEIPT',status:200,redirected:false,url,variantId,phase,canonical,ogUrl,twitterUrl,ogImage,twitterImage,publicTags,publishedAt,modifiedAt,headline,deck,kicker:observedKicker,
  schemaHeadline:schema.headline,schemaDescription:schema.description,effective,sourceProjectionVerified:true,projectionSHA256:editorialPublicProjectionHash(payload)};
}
export async function readEditorialPublic({url,variantId,phase,payload,kicker,binding,requireLocalePair,fetchImpl=globalThis.fetch}){
 const target=new URL(url);need(target.origin===SITE&&target.href===url&&!target.username&&!target.password&&!target.search&&!target.hash);
 const response=await fetchImpl(url,{method:'GET',credentials:'omit',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000)});
 const size=response.headers.get('content-length');
 if(response.status!==200||response.url!==url||response.redirected||response.headers.has('content-range')||response.headers.get('content-type')?.split(';',1)[0].trim().toLowerCase()!=='text/html'||(size!==null&&(!/^\d+$/.test(size)||Number(size)>MAX))||!response.body){
  try{await response.body?.cancel();}catch{/* not valid */}
  fail();
 }
 const reader=response.body.getReader();let total=0;const chunks=[];
 try{for(;;){const part=await reader.read();if(part.done)break;total+=part.value.byteLength;need(total<=MAX);chunks.push(part.value);}
  return qualifyEditorialPublicHtml({html:new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks,total)),url,variantId,phase,payload,kicker,binding,requireLocalePair});
 }finally{try{await reader.cancel();}catch{/* response remains unavailable */}reader.releaseLock();}
}
