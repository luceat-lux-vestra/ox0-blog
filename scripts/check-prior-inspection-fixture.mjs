import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import {createHtmlCardLexical} from '../src/lexical.mjs';
import {projectionSnapshotHash,replaceProjectionPublisherTags,projectionLookupTag} from '../src/projection-managed-state.mjs';
import {inspectApprovedPrior,validateApprovedPriorSource,SITE} from '../src/approved-prior-inspection.mjs';
import {prepareArticlePublicationSource} from '../src/article-planning.mjs';

const root=process.cwd();
const evidence=JSON.parse(await readFile(path.join(root,'scripts/approved-prior-inspection-evidence.json'),'utf8'));
test('six exact prior Articles inventory sanitizes all post data, distinguishes drift and blocks nonpublic/ambiguous',async()=>{
 const bySource=new Map(),bySlug=new Map(),byId=new Map(),assets=new Map(evidence.bodyAssets.map(a=>[a.ref,a]));
 const metadata=p=>p&&Object.fromEntries(['id','slug','status','visibility','url','published_at','updated_at','tags'].map(k=>[k,p[k]]));
 const reader={async getPublicationSiteOrigin(){return SITE},async getPostsBySourceTag(tag){return structuredClone(bySource.has(tag)?[metadata(bySource.get(tag))]:[])},
  async getPostBySlug(slug){return structuredClone(metadata(bySlug.get(slug)))},async getPostById(id){return structuredClone(byId.get(id))}};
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
 const sourceSha=execFileSync('/usr/bin/git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 const report=await inspectApprovedPrior({repoRoot:root,sourceSha,client:reader});
 assert.deepEqual(report.counts,{articles:6,variants:12,match:8,drift:4,blocked:0});
 const serialized=JSON.stringify(report);assert(!serialized.includes('PRIVATE_FIXTURE_DRIFT')&&!serialized.includes('#ox0-')&&!serialized.includes('<p>'));
 assert(ids.every(id=>!serialized.includes(id)));assert.equal(report.activationAuthorized,false);
 const drifted=[...byId.values()].filter(p=>p.slug.includes('bonus-2')||p.slug.includes('bonus-3'));
 assert.equal(drifted.length,4);
 for(const article of report.inventory.filter(a=>a.articleId.includes('bonus-2')||a.articleId.includes('bonus-3')))
  for(const v of article.variants)assert.equal(v.metadataReconciliation.status,'BLOCKED_PUBLIC_DRIFT');
 // Model the actual protected diagnostic: 12 exact public projections,
 // four variants with stale revision+sync evidence only. This fixture does
 // not assert the live tag shape, which the later read-only plan must check.
 for(const post of drifted){
  post.custom_excerpt=post.custom_excerpt.replace(' PRIVATE_FIXTURE_DRIFT','');
  post.tags=post.tags.map(tag=>tag.startsWith('#ox0-revision-')?'#ox0-revision-'+'d'.repeat(64):tag.startsWith('#ox0-sync:')?'#ox0-sync:'+'e'.repeat(64):tag);
 }
 const before=JSON.stringify([...byId.values()]);
 const repairReport=await inspectApprovedPrior({repoRoot:root,sourceSha,client:reader});
 assert.deepEqual(repairReport.counts,{articles:6,variants:12,match:8,drift:4,blocked:0});
 const repair=repairReport.inventory.flatMap(a=>a.variants);
 assert.equal(repair.filter(v=>v.metadataReconciliation?.status==='METADATA_ONLY_PLAN_VERIFIED').length,4);
 assert.equal(repair.filter(v=>v.metadataReconciliation).length,4);
 for(const v of repair){
  assert(Object.values(v.fieldEquality).every(Boolean));assert(v.publicationInstantMatches);
  if(v.metadataReconciliation)assert.deepEqual(v.metadataReconciliation,{status:'METADATA_ONLY_PLAN_VERIFIED',activationAuthorized:false,changedInternalEvidence:['sourceRevision','syncHash']});
 }
 assert.equal(JSON.stringify([...byId.values()]),before);
 assert(ids.every(id=>!JSON.stringify(repairReport).includes(id))&&!JSON.stringify(repairReport).includes('#ox0-'));
 const first=[...byId.values()][0];first.status='draft';first.title='PRIVATE_DRAFT';
 const blocked=await inspectApprovedPrior({repoRoot:root,sourceSha,client:reader});
 assert.equal(blocked.counts.blocked,1);assert(!JSON.stringify(blocked).includes('PRIVATE_DRAFT')&&!JSON.stringify(blocked).includes(first.id));
});

test('exact prior source validation accepts unrelated committed data changes but rejects an approved Article or required cover change',async()=>{
 const scratch=await mkdtemp(path.join(tmpdir(),'ox0-inspection-source-scope-'));
 const git=(args,cwd=scratch)=>execFileSync('/usr/bin/git',args,{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 try{
  const sha=git(['rev-parse','HEAD'],root);
  git(['clone','--shared','--no-checkout',root,scratch],path.dirname(scratch));
  git(['checkout','--detach',sha]);
  const unrelated='posts/request-scope-bean-context-boundary/ko-KR.md';
  const change=async ref=>{
   const file=path.join(scratch,ref),old=await readFile(file);
   await writeFile(file,Buffer.concat([old,Buffer.from('\nfixture only\n')]));
   git(['add','--',ref]);
   git(['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','-m','fixture']);
   return git(['rev-parse','HEAD']);
  };
  const unrelatedSha=await change(unrelated);
  await assert.doesNotReject(()=>validateApprovedPriorSource({repoRoot:scratch,sourceSha:unrelatedSha}));
  const noPosts={async getPublicationSiteOrigin(){return SITE},async getPostsBySourceTag(){return []},
   async getPostBySlug(){assert.fail('no unique subject')},async getPostById(){assert.fail('no unique subject')}};
  const compiled=await inspectApprovedPrior({repoRoot:scratch,sourceSha:unrelatedSha,client:noPosts});
  assert.deepEqual(compiled.counts,{articles:6,variants:12,match:0,drift:0,blocked:12});
  const relevantSha=await change('posts/local-llm-benchmark-bonus-6-arkst-tool-evidence/ko-KR.md');
  await assert.rejects(()=>validateApprovedPriorSource({repoRoot:scratch,sourceSha:relevantSha}));
  git(['reset','--hard',unrelatedSha]);
  const coverSha=await change('assets/articles/local-llm-benchmark-bonus-6-arkst-tool-evidence/cover.png');
  await assert.rejects(()=>validateApprovedPriorSource({repoRoot:scratch,sourceSha:coverSha}));
  git(['reset','--hard',unrelatedSha]);
  const bodySha=await change(evidence.bodyAssets[0].ref);
  await assert.rejects(()=>validateApprovedPriorSource({repoRoot:scratch,sourceSha:bodySha}));
 }finally{await rm(scratch,{recursive:true,force:true})}
});
