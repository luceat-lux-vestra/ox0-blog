import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {createHtmlCardLexical} from '../src/lexical.mjs';
import {projectionSnapshotHash,replaceProjectionPublisherTags,projectionLookupTag} from '../src/projection-managed-state.mjs';
import {inspectApprovedPrior,SITE} from '../src/approved-prior-inspection.mjs';
import {prepareArticlePublicationSource} from '../src/article-planning.mjs';

const root=process.cwd();
const evidence=JSON.parse(await readFile(path.join(root,'scripts/approved-prior-inspection-evidence.json'),'utf8'));
test('six exact prior Articles inventory sanitizes all post data, distinguishes drift and blocks nonpublic/ambiguous',async()=>{
 const bySource=new Map(),bySlug=new Map(),byId=new Map(),assets=new Map(evidence.bodyAssets.map(a=>[a.ref,a]));
 const reader={async getPublicationSiteOrigin(){return SITE},async getPostsBySourceTag(tag){return structuredClone(bySource.has(tag)?[bySource.get(tag)]:[])},
  async getPostBySlug(slug){return structuredClone(bySlug.get(slug))},async getPostById(id){return structuredClone(byId.get(id))}};
 let id=1000;const ids=[];
 for(const articleId of evidence.covers.filter(v=>v.locale==='ko-KR').map(v=>v.slug)){
  const src=await prepareArticlePublicationSource({repoRoot:root,manifestPath:path.join(root,'posts',articleId,'article.json'),action:'draft',client:reader,
    assetPublisher:{async planAsset(a){const p=assets.get(a.ref);assert.equal(p.sourceDigest,a.fingerprint);return {action:'reuse',ref:a.ref,fingerprint:a.fingerprint,url:p.url};}}});
  for(const v of src.prepared){
   const d=v.projection,cover=evidence.covers.find(c=>c.slug===d.slug),post={id:(++id).toString(16).padStart(24,'0'),url:SITE+'/'+d.slug+'/',published_at:cover.publicPublishedAt,updated_at:'2026-12-29T23:00:00Z',
    title:d.title,slug:d.slug,lexical:createHtmlCardLexical(v.compiledDocument.htmlFragment),custom_excerpt:d.excerpt??null,feature_image:cover.publicImageUrl,
    feature_image_alt:d.featureImageAlt??null,featured:d.featured,visibility:d.visibility,canonical_url:d.canonicalUrl??null,status:'published',tags:d.tags};
   post.tags=replaceProjectionPublisherTags(post.tags,d.identityTags,projectionSnapshotHash({...post,tags:[...post.tags,...d.identityTags]}),{sourceFingerprint:v.sourceFingerprint});
   if(articleId.includes('bonus-2')||articleId.includes('bonus-3'))post.custom_excerpt+=' PRIVATE_FIXTURE_DRIFT';
   bySource.set(projectionLookupTag(d.identityTags),post);bySlug.set(post.slug,post);byId.set(post.id,post);ids.push(post.id);
  }
 }
 const sourceSha=(await import('node:child_process')).execFileSync('/usr/bin/git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 const report=await inspectApprovedPrior({repoRoot:root,sourceSha,client:reader});
 assert.deepEqual(report.counts,{articles:6,variants:12,match:8,drift:4,blocked:0});
 const serialized=JSON.stringify(report);assert(!serialized.includes('PRIVATE_FIXTURE_DRIFT')&&!serialized.includes('#ox0-')&&!serialized.includes('<p>'));
 assert(ids.every(id=>!serialized.includes(id)));assert.equal(report.activationAuthorized,false);
 const first=[...byId.values()][0];first.status='draft';first.title='PRIVATE_DRAFT';
 const blocked=await inspectApprovedPrior({repoRoot:root,sourceSha,client:reader});
 assert.equal(blocked.counts.blocked,1);assert(!JSON.stringify(blocked).includes('PRIVATE_DRAFT')&&!JSON.stringify(blocked).includes(first.id));
});
