import test from 'node:test';
import assert from 'node:assert/strict';
import {createHtmlCardLexical} from '../src/lexical.mjs';
import {qualifyEditorialPublicHtml,readEditorialPublic,editorialPublicProjectionHash} from '../src/editorial-public-reader.mjs';

const site='https://blog.ox0.uk',slug='fixture',url=site+'/'+slug+'/',image=site+'/content/images/fixture.png',date='2026-12-25T00:00:00.000Z';
const body='<p>Exact <strong>projection</strong> <a href="https://example.test/read?q=yes">read</a>.</p><img src="https://example.test/a.png" alt="figure">';
const payload={slug,title:'New title',custom_excerpt:'New deck',lexical:createHtmlCardLexical(body),tags:['AI','#editorial-kicker-fixture','#blog-list-ko'],feature_image:image};
const kicker={description:'REVIEWED KICKER'};
const schema={ '@context':'https://schema.org','@type':'Article',headline:'Old SEO title',description:payload.custom_excerpt,url,datePublished:date,dateModified:date,image:{url:image}};
const html=`<!doctype html><html><head><title>Old SEO title</title>
<link rel="canonical" href="${url}"><link rel="alternate" hreflang="ko" href="${url}"><link rel="alternate" hreflang="en" href="${site}/fixture-en/">
<meta name="description" content="Old SEO description"><meta property="og:title" content="Old SEO title"><meta property="og:description" content="Old SEO description"><meta property="og:url" content="${url}"><meta property="og:image" content="${image}">
<meta property="article:published_time" content="${date}"><meta property="article:modified_time" content="${date}"><meta property="article:tag" content="AI">
<meta name="twitter:title" content="Old SEO title"><meta name="twitter:description" content="Old SEO description"><meta name="twitter:url" content="${url}"><meta name="twitter:image" content="${image}">
<script type="application/ld+json">${JSON.stringify(schema)}</script></head><body class="tag-hash-editorial-kicker-fixture tag-hash-blog-list-ko"><article class="gh-article tag-hash-editorial-kicker-fixture tag-hash-blog-list-ko"><header class="gh-article-header"><p class="ox0-editorial-kicker">${kicker.description}</p><h1 class="gh-article-title">${payload.title}</h1><p class="gh-article-excerpt">${payload.custom_excerpt}</p></header>
<section class="gh-content"><!--kg-card-begin: html-->
${body.replace('?q=yes','?q=yes&amp;ref=blog.ox0.uk')}
<!--kg-card-end: html--></section></article></body></html>`;
const args={url,variantId:'fixture-ko',phase:'after',payload,kicker,binding:{publicUrl:url,publishedAt:date}};
test('anonymous real HTML oracle checks exact visible projection while preserving separate effective SEO',()=>{
 const r=qualifyEditorialPublicHtml({...args,html});
 assert.equal(r.sourceProjectionVerified,true);assert.equal(r.projectionSHA256,editorialPublicProjectionHash(payload));assert.equal(r.effective.documentTitle,'Old SEO title');assert.equal(r.schemaDescription,'New deck');
 for(const altered of [
  html.replace('New title','Stale visible title'),html.replace('New deck</p>','Stale deck</p>'),html.replace('REVIEWED KICKER','Wrong kicker'),
  html.replace('q=yes&amp;ref=blog.ox0.uk','q=no&amp;ref=blog.ox0.uk'),html.replace('<strong>projection</strong>','<em>projection</em>'),
  html.replace('alt="figure"','alt="wrong"'),html.replace('<!--kg-card-end: html-->','<p>extra</p><!--kg-card-end: html-->'),
  html.replace('<!--kg-card-end: html-->','<!--kg-card-end: html--><p>extra</p>'),html.replace('</head>','<meta name="description" content="Old SEO description"></head>'),
  html.replace('fixture-en/','different-en/'),html.replace('"description":"New deck"','"description":"Stale deck"'),html.replace('content="AI"','content="Different"'),html.replace('tag-hash-blog-list-ko','tag-hash-blog-list-en')
 ])assert.throws(()=>qualifyEditorialPublicHtml({...args,html:altered}),/NOT_VERIFIED/);
});
test('public oracle rejects redirects, partial/oversized/non-HTML and uses no credentials',async()=>{
 for(const [status,header,wrong] of [[200,{},false],[302,{},false],[206,{},false],[200,{'content-type':'application/json'},false],[200,{'content-length':'4194305'},false],[200,{'content-range':'bytes 0-1/2'},false],[200,{},true]]){
  const fetchImpl=async(raw,opts)=>{assert.equal(raw,url);assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');assert.equal(opts.headers,undefined);const r=new Response(html,{status,headers:{'content-type':'text/html',...header}});Object.defineProperty(r,'url',{value:wrong?site+'/wrong/':url});return r;};
  if(status===200&&!Object.keys(header).length&&!wrong)assert.equal((await readEditorialPublic({...args,fetchImpl})).sourceProjectionVerified,true);
  else await assert.rejects(()=>readEditorialPublic({...args,fetchImpl}),/NOT_VERIFIED/);
 }
});

test('required visible projection rejects explicit hidden elements and ancestors',async t=>{
 const hiddenMarkup=[
  ['headline hidden','<h1 class="gh-article-title">','<h1 hidden class="gh-article-title">'],
  ['deck boolean hidden false','<p class="gh-article-excerpt">','<p hidden="false" class="gh-article-excerpt">'],
  ['kicker hidden until found','<p class="ox0-editorial-kicker">','<p hidden="until-found" class="ox0-editorial-kicker">'],
  ['header hidden ancestor','<header class="gh-article-header">','<header hidden class="gh-article-header">'],
  ['Article hidden ancestor','<article class=','<article hidden class='],
  ['body hidden ancestor','<body class=','<body hidden class='],
  ['document hidden ancestor','<html>','<html hidden>'],
  ['body content hidden','<section class="gh-content">','<section hidden class="gh-content">'],
  ['accessible headline hidden','<h1 class="gh-article-title">','<h1 aria-hidden="TRUE" class="gh-article-title">'],
  ['inline display none','<header class="gh-article-header">','<header style="color:red; DISPLAY: none !important" class="gh-article-header">'],
  ['inline visibility hidden','<section class="gh-content">','<section style="visibility:hidden" class="gh-content">'],
  ['inline content visibility hidden','<section class="gh-content">','<section style="content-visibility: hidden" class="gh-content">'],
  ['inline zero opacity','<h1 class="gh-article-title">','<h1 style="opacity: 0" class="gh-article-title">'],
  ['hidden text descendant','New title</h1>','<span hidden>New title</span></h1>'],
  ['inaccessible kicker text descendant','REVIEWED KICKER</p>','<span aria-hidden="true">REVIEWED KICKER</span></p>']
 ];
 for(const [name,from,to] of hiddenMarkup)await t.test(name,()=>{
  const altered=html.replace(from,to);assert.notEqual(altered,html,name);
  assert.throws(()=>qualifyEditorialPublicHtml({...args,html:altered}),/NOT_VERIFIED/,name);
 });
 const visible=html.replace('<header class="gh-article-header">','<header aria-hidden="false" style="color: red" class="gh-article-header">').replace('</article>','</article><aside hidden>Unrelated content</aside>');
 assert.equal(qualifyEditorialPublicHtml({...args,html:visible}).sourceProjectionVerified,true);
});

test('explicit inline visibility handles exact important suffixes without scanning long whitespace quadratically',()=>{
 const styled=style=>html.replace('<header class="gh-article-header">',`<header style="${style}" class="gh-article-header">`);
 for(const style of ['display:none!important','DISPLAY: none ! IMPORTANT ', 'display:none \t ! \n important \r', 'visibility:hidden !IMPORTANT', 'opacity:0 !important', 'display:none'+' '.repeat(16384)+'!'+' '.repeat(16384)+'important']){
  assert.throws(()=>qualifyEditorialPublicHtml({...args,html:styled(style)}),/NOT_VERIFIED/,style.slice(0,48));
 }
 for(const style of ['display:block!important','display:none important','display:none !important extra','color:red'+' '.repeat(131072)+'ignored']){
  assert.equal(qualifyEditorialPublicHtml({...args,html:styled(style)}).sourceProjectionVerified,true,style.slice(0,48));
 }
});
