import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {planAssetDelivery} from '../src/asset-publisher.mjs';
import {publishPlannedMaterialAssets} from '../src/material-resource-delivery.mjs';
import {cp,mkdir,mkdtemp,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifiedAssetDelivery,runPublishedWorkflow} from '../src/published-workflow.mjs';
import {MarkedCompiler} from '../src/compiler/marked-compiler.mjs';
import {createGitHubRawAssetPublisher} from '../host/github-raw-asset-publisher.mjs';
import {writePassingClaimProof} from './helpers/claim-proof-fixture.mjs';
import {publishedCliStopDiagnostic} from '../scripts/published-cli.mjs';

const ref='posts/request-scope-bean-context-boundary/article.json';
const source=path.join(path.dirname(fileURLToPath(import.meta.url)),'..',path.dirname(ref));
function git(cwd,...args){return execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid',
 '-c','core.hooksPath=/dev/null',...args],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();}
function fixtureGhost(){
 let time=0,nextId=100;const posts=new Map(), calls=[];
 const client={siteReads:0,siteOrigin:'https://fixture.invalid',
  async getPublicationSiteOrigin(){this.siteReads++;return this.siteOrigin},
  async getPostBySlug(slug){return [...posts.values()].find(x=>x.slug===slug)??null},
  async getPageBySlug(){return null},
  async getPostById(id){return structuredClone(posts.get(id))},
  async createPost(p){calls.push('post:'+p.status);const id=(nextId++).toString(16).padStart(24,'0');
   const v={...p,id,updated_at:'version-'+(++time)};posts.set(id,v);return structuredClone(v);},
  async updatePost(id,p){calls.push('put:'+p.status);const old=posts.get(id);assert.equal(old.updated_at,p.updated_at);
   const v={...old,...p,updated_at:'version-'+(++time),published_at:'2026-12-21T13:45:00.000Z',url:'https://fixture.invalid/'+old.slug+'/'};
   posts.set(id,v);return structuredClone(v);}
 };
 return {posts,calls,client};
}
function fixturePublicBinding(ghost, manifest, variant) {
 const observed=[...ghost.posts.values()].find(p=>p.slug===variant.slug);
 return {articleId:manifest.articleId,variantId:variant.variantId,locale:variant.locale,
  ghostPostId:observed.id,publicUrl:observed.url,publishedAt:observed.published_at};
}
test('real prior Git tree and compiler feed one active first/public revision engine',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'ox0-source-proof-'));
 try {
  git(root,'init','-q','-b','main');
  for(const d of ['posts','assets']){
   await mkdir(path.join(root,d));await writeFile(path.join(root,d,'.gitkeep'),'');
  }
  git(root,'add','.');git(root,'commit','-qm','baseline without Article');
  const genesis=git(root,'rev-parse','HEAD');
  await cp(source,path.join(root,path.dirname(ref)),{recursive:true});
  const manifestPath=path.join(root,ref);
  const linkedManifest=JSON.parse(await readFile(manifestPath,'utf8'));
  for(const v of linkedManifest.variants){
    const md=path.join(root,path.dirname(ref),v.source);
    await writeFile(md,(await readFile(md,'utf8'))+'\n[fixture same-locale](/'+v.slug+'/?view=1#related)\n');
  }
  const linkProof=await writePassingClaimProof({repoRoot:root,manifestPath});
  linkedManifest.translationCheckpoint.accepted=linkProof.translationFingerprints;
  linkedManifest.readiness.checkpoint.sourceFingerprint=linkProof.articleSourceFingerprint;
  linkedManifest.readiness.checkpoint.claimProofFingerprint=linkProof.fingerprint;
  await writeFile(manifestPath,JSON.stringify(linkedManifest)+'\n');
  git(root,'add','.');git(root,'commit','-qm','reviewed first Article with exact managed links');
  const first=git(root,'rev-parse','HEAD');
  const compiler=new MarkedCompiler();
 const hostRuntime={projectContext:v=>({marker:v.locale}),compiler:{async compile(v,p){
   const document=await compiler.compile(v,p);
   assert.equal(p.marker,v.locale);
   return {...document,htmlFragment:document.htmlFragment+'<p>fixture-renderer-'+p.marker+'</p>'};
 }}};
 const ghost=fixtureGhost();const common={repoRoot:root,repository:'fixture/ox0',client:ghost.client,hostRuntime,
    planningOnly:false,assertFreshAuthority:async()=>{}};
  // An inert executable earlier on PATH must not be used by the read-only
  // source verifier. The fixture's Git setup above uses the normal test PATH;
  // only the actual publication function is exercised under the changed env.
  const shim=await mkdtemp(path.join(tmpdir(),'ox0-git-path-fixture-'));
  let r;
  const oldPath=process.env.PATH,oldGlobal=process.env.GIT_CONFIG_GLOBAL;
  try {
   await writeFile(path.join(shim,'git'),'#!/bin/sh\nexit 91\n',{mode:0o700});
   process.env.PATH=shim+':'+(oldPath??'');
   process.env.GIT_CONFIG_GLOBAL=path.join(shim,'not-a-valid-config');
   await writeFile(process.env.GIT_CONFIG_GLOBAL,'invalid config syntax\n');
   r=await runPublishedWorkflow({...common,context:{sourceSha:first,manifestRef:ref},priorSha:genesis,authorizedFirst:true});
  }finally{
   if(oldPath===undefined)delete process.env.PATH;else process.env.PATH=oldPath;
   if(oldGlobal===undefined)delete process.env.GIT_CONFIG_GLOBAL;else process.env.GIT_CONFIG_GLOBAL=oldGlobal;
   await rm(shim,{recursive:true,force:true});
  }
  assert.equal(r.status,'VERIFIED');assert.equal(r.variants.length,2);
  assert.deepEqual(ghost.calls,['post:draft','put:published','post:draft','put:published']);
  assert.equal(ghost.client.siteReads,2,'first desired and prewrite recheck bind managed links');
  const lexicals=new Map([...ghost.posts.values()].map(p=>[p.id,p.lexical]));
  for(const post of ghost.posts.values())assert.ok(post.lexical.includes('https://fixture.invalid/'+post.slug+'/?view=1#related'));
  const manifest=JSON.parse(await readFile(path.join(root,ref),'utf8'));
  const entries=manifest.variants.map(v=>fixturePublicBinding(ghost,manifest,v));
  await writeFile(path.join(root,'published-bindings.json'),JSON.stringify({version:1,entries})+'\n');
  for(const v of manifest.variants)v.publication.tags.push('Fixture subject');
  await writeFile(path.join(root,ref),JSON.stringify(manifest)+'\n');
  git(root,'add','.');git(root,'commit','-qm','reviewed metadata revision and fixture public map');
  const newer=git(root,'rev-parse','HEAD');
  ghost.client.siteOrigin='https://unexpected.invalid';
  const badOriginCalls=ghost.calls.length;
  await assert.rejects(()=>runPublishedWorkflow({...common,context:{sourceSha:newer,manifestRef:ref},priorSha:first,authorizedFirst:false}),{reason:'MANUAL_DRIFT_OR_BASELINE_MISMATCH'});
  assert.equal(ghost.calls.length,badOriginCalls,'changed site origin must fail before write');
  ghost.client.siteOrigin='https://fixture.invalid';ghost.client.siteReads=0;
  const revised=await runPublishedWorkflow({...common,context:{sourceSha:newer,manifestRef:ref},priorSha:first,authorizedFirst:false});
  assert.equal(revised.status,'VERIFIED');assert.equal(revised.variants.filter(v=>v.state==='PUBLISHED_REVISION').length,2);
  assert.equal(ghost.posts.size,2);assert.equal(ghost.calls.length,6);
  assert.equal(ghost.client.siteReads,3,'historical baseline, desired and recheck all bind managed links');
  for(const post of ghost.posts.values())assert.equal(post.lexical,lexicals.get(post.id));
  const no=await runPublishedWorkflow({...common,context:{sourceSha:newer,manifestRef:ref},priorSha:first,authorizedFirst:false});
  assert.equal(no.variants.filter(v=>v.state==='ALREADY_MATCHING').length,2);assert.equal(ghost.calls.length,6);
  await writeFile(path.join(root,'published-bindings.json'),'informal attempt to alter bindings');
  await assert.rejects(()=>runPublishedWorkflow({...common,context:{sourceSha:newer,manifestRef:ref},priorSha:first,authorizedFirst:false}));
  assert.equal(ghost.calls.length,6);
 }finally{await rm(root,{recursive:true,force:true});}
});

// A normal repository-relative Unicode/space directory is not a traversal
// or alias. Unrelated prior directories that contain no manifest are not
// Article identities and must not prevent publication of a selected Article.
for (const [label,manifestRef,priorNotes] of [
 ['ASCII Article with unrelated prior notes','posts/fixture-name/article.json',true],
 ['Unicode and space Article directory','posts/한글 공간/article.json',false],
 ['nested Article grouping with Unicode name','posts/카테고리/한글 공간/article.json',false]
]) test(label+' preserves exact first and known-public plan',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'ox0-manifest-path-'));
 try {
  git(root,'init','-q','-b','main');
  for(const dir of ['posts','assets']){await mkdir(path.join(root,dir));await writeFile(path.join(root,dir,'.gitkeep'),'');}
  if(priorNotes){await mkdir(path.join(root,'posts','other notes'));await writeFile(path.join(root,'posts','other notes','note.txt'),'not an Article');}
  git(root,'add','.');git(root,'commit','-qm','prior without selected Article');
  const genesis=git(root,'rev-parse','HEAD');
  await cp(source,path.join(root,path.dirname(manifestRef)),{recursive:true});
  const manifestPath=path.join(root,manifestRef),manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  const proof=await writePassingClaimProof({repoRoot:root,manifestPath});
  manifest.translationCheckpoint.accepted=proof.translationFingerprints;
  manifest.readiness.checkpoint.sourceFingerprint=proof.articleSourceFingerprint;
  manifest.readiness.checkpoint.claimProofFingerprint=proof.fingerprint;
  await writeFile(manifestPath,JSON.stringify(manifest)+'\n');
  git(root,'add','.');git(root,'commit','-qm','selected reviewed Article');
  const first=git(root,'rev-parse','HEAD'),ghost=fixtureGhost();
  const common={repoRoot:root,repository:'fixture/ox0',client:ghost.client,hostRuntime:{},planningOnly:false,assertFreshAuthority:async()=>{}};
  // Direct calls to the publication engine must still reject non-normalized
  // refs even though the workflow entrypoint normally validates them first.
  for(const invalid of ['../article.json','/posts/fixture-name/article.json','posts/fixture-name/../other/article.json','posts//fixture-name/article.json','posts\\fixture-name\\article.json','posts/fixture-name/other.json','posts/article.json','posts/bad\u0000name/article.json','posts/bad\nname/article.json']){
   await assert.rejects(()=>runPublishedWorkflow({...common,context:{sourceSha:first,manifestRef:invalid},priorSha:genesis,authorizedFirst:true}),/invalid Article manifest ref/i);
  }
  assert.deepEqual(ghost.calls,[]);
  const created=await runPublishedWorkflow({...common,context:{sourceSha:first,manifestRef},priorSha:genesis,authorizedFirst:true});
  assert.equal(created.status,'VERIFIED');assert.deepEqual(ghost.calls,['post:draft','put:published','post:draft','put:published']);
  await writeFile(path.join(root,'published-bindings.json'),JSON.stringify({version:1,entries:manifest.variants.map(v=>fixturePublicBinding(ghost,manifest,v))})+'\n');
  git(root,'add','.');git(root,'commit','-qm','reviewed public binding');
  const current=git(root,'rev-parse','HEAD');
  const planned=await runPublishedWorkflow({...common,planningOnly:true,context:{sourceSha:current,manifestRef},priorSha:first,authorizedFirst:false});
  assert.equal(planned.status,'PLANNED');assert(planned.variants.every(v=>v.operation==='noop'));
  assert.equal(ghost.calls.length,4);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('historical selected Article at the posts root cannot be falsely classified as first after a directory move',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'ox0-prior-root-identity-'));
 try{
  git(root,'init','-q','-b','main');await mkdir(path.join(root,'posts'));await mkdir(path.join(root,'assets'));
  await writeFile(path.join(root,'assets','.gitkeep'),'');await cp(source,path.join(root,'posts'),{recursive:true});
  // This exact historical manifest claims the Article identity even though
  // its root placement is not authorized by the current publication engine.
  git(root,'add','.');git(root,'commit','-qm','prior root-positioned Article');const prior=git(root,'rev-parse','HEAD');
  const files=await readdir(path.join(root,'posts'));await mkdir(path.join(root,'posts','fixed-dir'));
  for(const name of files)await rename(path.join(root,'posts',name),path.join(root,'posts','fixed-dir',name));
  const manifestRef='posts/fixed-dir/article.json',manifestPath=path.join(root,manifestRef);
  const manifest=JSON.parse(await readFile(manifestPath,'utf8')),proof=await writePassingClaimProof({repoRoot:root,manifestPath});
  manifest.translationCheckpoint.accepted=proof.translationFingerprints;manifest.readiness.checkpoint.sourceFingerprint=proof.articleSourceFingerprint;manifest.readiness.checkpoint.claimProofFingerprint=proof.fingerprint;
  await writeFile(manifestPath,JSON.stringify(manifest)+'\n');git(root,'add','.');git(root,'commit','-qm','same Article moved to valid directory');const current=git(root,'rev-parse','HEAD');
  const ghost=fixtureGhost();await assert.rejects(()=>runPublishedWorkflow({repoRoot:root,repository:'fixture/ox0',client:ghost.client,hostRuntime:{},planningOnly:true,assertFreshAuthority:async()=>{},context:{sourceSha:current,manifestRef},priorSha:prior,authorizedFirst:true}),/invalid Article manifest ref/);
  assert.deepEqual(ghost.calls,[]);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('targeted prior lookup ignores unrelated historical manifest-like and nested-bundle shape but rejects duplicate selected identity',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'ox0-prior-target-shape-'));
 try{
  git(root,'init','-q','-b','main');
  for(const dir of ['posts','assets']){await mkdir(path.join(root,dir));await writeFile(path.join(root,dir,'.gitkeep'),'');}
  git(root,'add','.');git(root,'commit','-qm','genesis');const genesis=git(root,'rev-parse','HEAD');
  await cp(source,path.join(root,path.dirname(ref)),{recursive:true});const manifestPath=path.join(root,ref);
  const manifest=JSON.parse(await readFile(manifestPath,'utf8')),proof=await writePassingClaimProof({repoRoot:root,manifestPath});
  manifest.translationCheckpoint.accepted=proof.translationFingerprints;manifest.readiness.checkpoint.sourceFingerprint=proof.articleSourceFingerprint;manifest.readiness.checkpoint.claimProofFingerprint=proof.fingerprint;
  await writeFile(manifestPath,JSON.stringify(manifest)+'\n');git(root,'add','.');git(root,'commit','-qm','first reviewed Article');const first=git(root,'rev-parse','HEAD');
  const ghost=fixtureGhost(),common={repoRoot:root,repository:'fixture/ox0',client:ghost.client,hostRuntime:{},planningOnly:false,assertFreshAuthority:async()=>{}};
  assert.equal((await runPublishedWorkflow({...common,context:{sourceSha:first,manifestRef:ref},priorSha:genesis,authorizedFirst:true})).status,'VERIFIED');
  await mkdir(path.join(root,'posts','unrelated case'));await writeFile(path.join(root,'posts','unrelated case','ARTICLE.JSON'),'not an Article manifest');
  await mkdir(path.join(root,'posts','unrelated group','child'),{recursive:true});
  await writeFile(path.join(root,'posts','unrelated group','article.json'),JSON.stringify({articleId:'other-outer'}));
  await writeFile(path.join(root,'posts','unrelated group','child','article.json'),JSON.stringify({articleId:'other-inner'}));
  git(root,'add','.');git(root,'commit','-qm','unrelated historical malformed inventory');const historical=git(root,'rev-parse','HEAD');
  await rm(path.join(root,'posts','unrelated case'),{recursive:true,force:true});await rm(path.join(root,'posts','unrelated group'),{recursive:true,force:true});
  await writeFile(path.join(root,'published-bindings.json'),JSON.stringify({version:1,entries:manifest.variants.map(v=>fixturePublicBinding(ghost,manifest,v))})+'\n');
  git(root,'add','.');git(root,'commit','-qm','correct current inventory and public binding');const current=git(root,'rev-parse','HEAD');
  const planned=await runPublishedWorkflow({...common,planningOnly:true,context:{sourceSha:current,manifestRef:ref},priorSha:historical,authorizedFirst:false});
  assert.equal(planned.status,'PLANNED');assert(planned.variants.every(v=>v.operation==='noop'));assert.equal(ghost.calls.length,4);
  await mkdir(path.join(root,'posts','duplicate prior'));await writeFile(path.join(root,'posts','duplicate prior','article.json'),JSON.stringify({articleId:manifest.articleId}));
  git(root,'add','.');git(root,'commit','-qm','ambiguous historical selected identity');const duplicate=git(root,'rev-parse','HEAD');
  await rm(path.join(root,'posts','duplicate prior'),{recursive:true,force:true});git(root,'add','.');git(root,'commit','-qm','remove duplicate current');const after=git(root,'rev-parse','HEAD');
  await assert.rejects(()=>runPublishedWorkflow({...common,planningOnly:true,context:{sourceSha:after,manifestRef:ref},priorSha:duplicate,authorizedFirst:false}),/prior article identity is ambiguous/);
  assert.equal(ghost.calls.length,4);
 }finally{await rm(root,{recursive:true,force:true});}
});

// The fallback serves exact bytes from the reviewed immutable Git object,
// never current worktree bytes or an arbitrary URL. All requests are mocked.
function reviewedRawGet(root,carrier,reads,condition=()=>null){
 return async(input,opts)=>{
  const u=new URL(input),prefix='/fixture/ox0/'+carrier+'/';
  assert.equal(u.origin,'https://raw.githubusercontent.com');
  assert(u.pathname.startsWith(prefix));assert.equal(u.search,'');assert.equal(u.hash,'');
  assert.equal(opts.method,'GET');assert.equal(opts.credentials,'omit');assert.equal(opts.redirect,'error');
  assert.equal(opts.cache,'no-store');assert(opts.signal instanceof AbortSignal);
  assert.equal(opts.headers?.Authorization,undefined);assert.equal(opts.headers?.authorization,undefined);
  const ref=decodeURIComponent(u.pathname.slice(prefix.length));
  assert(ref.startsWith('assets/'));reads.push({url:u.href,ref});
  const bytes=execFileSync('/usr/bin/git',['-C',root,'show',carrier+':'+ref]);
  const fault=condition();let body=Buffer.from(bytes);
  if(fault==='bytes')body[0]^=1;
  if(fault==='size')body=Buffer.concat([body,Buffer.from([0])]);
  const response=new Response(fault==='missing'||fault==='no-body'?null:body,{
   status:fault==='missing'?404:fault==='partial'?206:200,
   headers:{'content-type':fault==='mime'?'text/plain':'image/svg+xml',
    'content-length':String(fault==='declared-size'?999999999:body.length),...(fault==='range'?{'content-range':'bytes 0-0/1'}:{})}
  });
  Object.defineProperty(response,'url',{value:fault==='url'?'https://other.example/raw.svg':u.href});
  if(fault==='redirect')Object.defineProperty(response,'redirected',{value:true});
  return response;
 };
}

test('known Article preserves exact committed images despite export exclusions and safely changes or adds GitHub Raw assets',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'ox0-pub-image-proof-'));
 const repo=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
 const ref='posts/rust-custom-allocators-oxidebatch-benchmark/article.json';
 try{
  git(root,'init','-q','-b','main');
  await mkdir(path.join(root,'posts'));await mkdir(path.join(root,'assets'));
  await writeFile(path.join(root,'posts','.gitkeep'),'');
  await writeFile(path.join(root,'assets','.gitkeep'),'');
  git(root,'add','.');git(root,'commit','-qm','fixture without Article');
  const genesis=git(root,'rev-parse','HEAD');
  await cp(path.join(repo,path.dirname(ref)),path.join(root,path.dirname(ref)),{recursive:true});
  await cp(path.join(repo,'assets/articles/rust-custom-allocators-oxidebatch-benchmark'),
    path.join(root,'assets/articles/rust-custom-allocators-oxidebatch-benchmark'),{recursive:true});
  // A normal distribution export excludes authoring assets; historical source
  // compilation must still recover their reviewed exact Git bytes.
  await writeFile(path.join(root,'.gitattributes'),'assets export-ignore\n');
  git(root,'add','.');git(root,'commit','-qm','first Article with data assets');
  const first=git(root,'rev-parse','HEAD');
  const ghost=fixtureGhost();
  let plannedSource=first,hostPlans=0;
  const hostRuntime={assetPublisher:{async planAsset(a){
   hostPlans++;
   return {action:'reuse',url:'https://raw.githubusercontent.com/fixture/ox0/'+plannedSource+'/'+a.ref,ref:a.ref,fingerprint:a.fingerprint};
  }}};
  const rawFallbackReads=[];
  const common={repoRoot:root,repository:'fixture/ox0',client:ghost.client,hostRuntime,planningOnly:false,assertFreshAuthority:async()=>{},
   fetchImpl:reviewedRawGet(root,first,rawFallbackReads)};
  const created=await runPublishedWorkflow({...common,context:{sourceSha:first,manifestRef:ref},priorSha:genesis,authorizedFirst:true});
  assert.equal(created.status,'VERIFIED');
  assert.ok(hostPlans>0);
  const originalBodies=new Map([...ghost.posts.values()].map(p=>[p.id,p.lexical]));
  assert.ok([...originalBodies.values()].every(x=>x.includes(first)));
  const manifest=JSON.parse(await readFile(path.join(root,ref),'utf8'));
  const entries=manifest.variants.map(v=>({...fixturePublicBinding(ghost,manifest,v),priorAssetCarrier:first}));
  await writeFile(path.join(root,'published-bindings.json'),JSON.stringify({version:1,entries})+'\n');
  for(const v of manifest.variants)v.publication.tags.push('Fixture subject');
  await writeFile(path.join(root,ref),JSON.stringify(manifest)+'\n');
  git(root,'add','.');git(root,'commit','-qm','metadata revision with stable images');
  const second=git(root,'rev-parse','HEAD');plannedSource=second;hostPlans=0;
  assert.equal((await runPublishedWorkflow({...common,context:{sourceSha:second,manifestRef:ref},priorSha:first,authorizedFirst:false})).status,'VERIFIED');
  assert.equal(hostPlans,0);
  assert.ok([...ghost.posts.values()].every(p=>p.lexical===originalBodies.get(p.id)&&p.tags.includes('Fixture subject')));
  await writeFile(path.join(root,'README.md'),'unrelated');
  git(root,'add','.');git(root,'commit','-qm','unrelated follow-up');
  const third=git(root,'rev-parse','HEAD');plannedSource=third;
  const plan=await runPublishedWorkflow({...common,planningOnly:true,context:{sourceSha:third,manifestRef:ref},priorSha:second,authorizedFirst:false});
  assert.equal(hostPlans,0);
  assert.equal(plan.variants.filter(v=>v.operation==='noop').length,2);

  const assetDir='assets/articles/rust-custom-allocators-oxidebatch-benchmark';
  const edited=assetDir+'/allocator-tradeoff.svg',added=assetDir+'/fixture-new.svg';
  const svg='<svg xmlns="http://www.w3.org/2000/svg"><title>fixture</title></svg>';
  await writeFile(path.join(root,edited),svg);
  await writeFile(path.join(root,added),svg+'<!-- new -->');
  for(const v of manifest.variants){
   const md=path.join(root,path.dirname(ref),v.source);
   await writeFile(md,await readFile(md,'utf8')+'\n![New fixture image](../../'+added+')\n');
  }
  const manifestPath=path.join(root,ref);
  const proof=await writePassingClaimProof({repoRoot:root,manifestPath});
  manifest.translationCheckpoint.accepted=proof.translationFingerprints;
  manifest.readiness.checkpoint.sourceFingerprint=proof.articleSourceFingerprint;
  manifest.readiness.checkpoint.claimProofFingerprint=proof.fingerprint;
  await writeFile(manifestPath,JSON.stringify(manifest)+'\n');
  git(root,'add','.');git(root,'commit','-qm','reviewed attachment addition and replacement');
  const fourth=git(root,'rev-parse','HEAD');
  const githubReads=[];let wrongBlob=false,wrongOrigin=false,unavailable=false,priorFault=null;
  const retained=assetDir+'/allocator-retention.svg';
  const publisher=createGitHubRawAssetPublisher({
   repository:'fixture/ox0',sourceSha:fourth,token:'fixture-only',apiBaseUrl:'https://api.github.com',
   async fetchImpl(input,opts){
    const u=new URL(input);githubReads.push([u.pathname,opts.method??'GET',u.searchParams.get('ref')]);
    assert.equal(opts.redirect,'error');
    if(u.hostname==='api.github.com'){
     const file=decodeURIComponent(u.pathname.replace(/^\/repos\/fixture\/ox0\/contents\//,''));
     const carrier=u.searchParams.get('ref');
     assert([first,fourth].includes(carrier));assert(file.startsWith(assetDir+'/'));
     if(carrier===fourth)assert([edited,added].includes(file));
     const blob=git(root,'rev-parse',carrier+':'+file);
     const original=execFileSync('/usr/bin/git',['-C',root,'show',carrier+':'+file]);
     const failBlob=carrier===first&&file===retained?priorFault==='blob':carrier===fourth&&wrongBlob;
     const failOrigin=carrier===first&&file===retained?priorFault==='url':carrier===fourth&&wrongOrigin;
     return Response.json({type:'file',path:file,name:path.basename(file),size:original.length,
      sha:failBlob?'0'.repeat(40):blob,
      download_url:'https://'+(failOrigin?'other.example':'raw.githubusercontent.com')+'/fixture/ox0/'+carrier+'/'+file});
    }
    assert.equal(u.hostname,'raw.githubusercontent.com');
    assert.equal(opts.method,'HEAD');assert.equal(opts.headers.Authorization,undefined);
    const missing=(u.pathname.endsWith(retained)&&u.pathname.includes('/'+first+'/')&&priorFault==='missing')||
      (u.pathname.includes('/'+fourth+'/')&&unavailable);
    return new Response(null,{status:missing?404:200,headers:{'content-type':'image/svg+xml'}});
   },
  });
  hostRuntime.assetPublisher={...publisher,async planAssetAtSource(asset,carrier,blob){
   const result=await publisher.planAssetAtSource(asset,carrier,blob);
   return carrier===first&&asset.ref===retained&&priorFault==='fingerprint'?
    {...result,fingerprint:'sha256:'+'0'.repeat(64)}:result;
  }};
  const current={...common,context:{sourceSha:fourth,manifestRef:ref},priorSha:third,authorizedFirst:false};
  const beforeWrites=ghost.calls.length,beforePosts=structuredClone([...ghost.posts]);
  // Only a historical retained URL is unavailable. Current changed/new asset
  // carriers still answer normally. A bypass must not permit either Ghost write.
  for(const [fault,expected] of [['missing',/probe failed with HTTP 404/],['blob',/exact trusted Git asset blob/],
   ['url',/exact trusted repository and asset carrier/],['fingerprint',/fingerprint/]]){
   priorFault=fault;githubReads.length=0;let failure=null;
   try{await runPublishedWorkflow(current);}catch(error){failure=error;}
   assert.equal(ghost.calls.length,beforeWrites,'prior Raw '+fault+' must not write either locale');
   assert.deepEqual([...ghost.posts],beforePosts);
   assert.match(failure?.message??'',expected);
   assert(githubReads.some(([p,m,carrier])=>p.endsWith(retained)&&m==='GET'&&carrier===first));
  }
  priorFault=null;wrongBlob=true;
  await assert.rejects(()=>runPublishedWorkflow(current),/exact trusted Git asset blob/);
  assert.equal(ghost.calls.length,beforeWrites);
  wrongBlob=false;wrongOrigin=true;
  await assert.rejects(()=>runPublishedWorkflow(current),/exact trusted repository and asset carrier/);
  assert.equal(ghost.calls.length,beforeWrites);
  wrongOrigin=false;unavailable=true;
  await assert.rejects(()=>runPublishedWorkflow(current),/probe failed with HTTP 404/);
  assert.equal(ghost.calls.length,beforeWrites);
  unavailable=false;githubReads.length=0;rawFallbackReads.length=0;
  assert.equal((await runPublishedWorkflow(current)).status,'VERIFIED');
  assert.equal(ghost.calls.length,beforeWrites+2);
  assert.ok(githubReads.some(([p,m])=>m==='HEAD'&&p.endsWith(edited)));
  assert.ok(githubReads.some(([p,m])=>m==='HEAD'&&p.endsWith(added)));
  assert.ok(githubReads.some(([p,m])=>m==='HEAD'&&p.includes('/'+first+'/')&&p.endsWith(retained)));
  assert.deepEqual(rawFallbackReads,[],'source-aware prior verification must not use anonymous fallback');
  for(const p of ghost.posts.values()){
   assert.ok(p.lexical.includes(fourth+'/'+edited));
   assert.ok(p.lexical.includes(fourth+'/'+added));
   assert.ok(p.lexical.includes(first+'/'+assetDir+'/allocator-retention.svg'));
  }
  await writeFile(path.join(root,'README.md'),'unrelated again');
  git(root,'add','.');git(root,'commit','-qm','another unrelated follow-up');
  const fifth=git(root,'rev-parse','HEAD');githubReads.length=0;
  const later=await runPublishedWorkflow({...current,planningOnly:true,context:{sourceSha:fifth,manifestRef:ref},priorSha:fourth});
  assert.equal(later.variants.filter(v=>v.operation==='noop').length,2);
  assert(githubReads.some(([p,m])=>m==='HEAD'&&p.includes('/'+first+'/')&&p.endsWith(retained)));
  assert(githubReads.some(([p,m])=>m==='HEAD'&&p.includes('/'+fourth+'/')&&p.endsWith(edited)));
  assert(!githubReads.some(([p,,carrier])=>carrier===fifth||p.includes('/'+fifth+'/')));
 } finally{await rm(root,{recursive:true,force:true});}
});

test('reviewed explicit Raw carrier fallback proves historical bytes without generic host plans or Ghost writes on drift',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'ox0-raw-fallback-proof-'));
 const repo=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
 const ref='posts/rust-custom-allocators-oxidebatch-benchmark/article.json';
 try{
  git(root,'init','-q','-b','main');
  for(const dir of ['posts','assets']){await mkdir(path.join(root,dir));await writeFile(path.join(root,dir,'.gitkeep'),'');}
  git(root,'add','.');git(root,'commit','-qm','baseline without Article');const genesis=git(root,'rev-parse','HEAD');
  await cp(path.join(repo,path.dirname(ref)),path.join(root,path.dirname(ref)),{recursive:true});
  const assets='assets/articles/rust-custom-allocators-oxidebatch-benchmark';
  await cp(path.join(repo,assets),path.join(root,assets),{recursive:true});
  git(root,'add','.');git(root,'commit','-qm','reviewed first Article');const first=git(root,'rev-parse','HEAD');
  const ghost=fixtureGhost(),reads=[];let fault=null,hostPlans=0,uploads=0;
  const hostPublisher={async planAsset(a){hostPlans++;return {action:'reuse',url:'https://raw.githubusercontent.com/fixture/ox0/'+first+'/'+a.ref,ref:a.ref,fingerprint:a.fingerprint}},
   async publishAsset(){uploads++;throw Error('unexpected known upload')}};
  const common={repoRoot:root,repository:'fixture/ox0',client:ghost.client,hostRuntime:{assetPublisher:hostPublisher},planningOnly:false,
   assertFreshAuthority:async()=>{},fetchImpl:reviewedRawGet(root,first,reads,()=>fault)};
  assert.equal((await runPublishedWorkflow({...common,context:{sourceSha:first,manifestRef:ref},priorSha:genesis,authorizedFirst:true})).status,'VERIFIED');
  const manifest=JSON.parse(await readFile(path.join(root,ref),'utf8'));
  const entries=manifest.variants.map(v=>({...fixturePublicBinding(ghost,manifest,v),priorAssetCarrier:first}));
  await writeFile(path.join(root,'published-bindings.json'),JSON.stringify({version:1,entries})+'\n');
  for(const v of manifest.variants)v.publication.tags.push('Reviewed metadata revision');
  await writeFile(path.join(root,ref),JSON.stringify(manifest)+'\n');
  git(root,'add','.');git(root,'commit','-qm','known revision bound to prior Raw content');const second=git(root,'rev-parse','HEAD');
  const current={...common,context:{sourceSha:second,manifestRef:ref},priorSha:first,authorizedFirst:false};
  const before=ghost.calls.length,beforePosts=structuredClone([...ghost.posts]);hostPlans=0;
  // Direct helper callers cannot induce a normalized dot-segment URL
  // request: even with matching input prior metadata, reject before fetch.
  const probeRef=assets+'/allocator-retention.svg',probeBytes=execFileSync('/usr/bin/git',['-C',root,'show',first+':'+probeRef]);
  const unsafePrior={action:'reuse',ref:probeRef,filename:path.basename(probeRef),size:probeBytes.length,
   fingerprint:'sha256:'+createHash('sha256').update(probeBytes).digest('hex'),
   url:'https://raw.githubusercontent.com/../fixture/'+first+'/'+probeRef};
  let unsafeFetches=0;
  const unsafeDelivery=verifiedAssetDelivery({priorPlans:[unsafePrior],known:true,
   priorCarrierContext:{repoRoot:root,repository:'../fixture',sourceSha:first,legacyCarrier:first},
   fetchImpl:async()=>{unsafeFetches++;throw Error('unexpected fetch');}});
  await assert.rejects(()=>unsafeDelivery.planAsset(unsafePrior),/carrier URL is not canonical/);
  assert.equal(unsafeFetches,0);
  for(const condition of ['missing','bytes','size','declared-size','mime','partial','range','url','redirect','no-body']){
   fault=condition;reads.length=0;let failure=null;
   try{await runPublishedWorkflow(current);}catch(error){failure=error;}
   assert.equal(ghost.calls.length,before,'explicit prior Raw '+condition+' must not write either locale');
   assert.deepEqual([...ghost.posts],beforePosts);
   const expected=condition==='bytes'?/fingerprint mismatch/:condition==='size'?/exceeds exact size/:/delivery unavailable or unsafe/;
   assert.match(failure?.message??'',expected,condition);
   assert(reads.length>0,condition+' must actually inspect the historical bytes');
   assert(reads.every(r=>r.url.includes('/'+first+'/')));assert.equal(hostPlans,0);assert.equal(uploads,0);
  }
  fault=null;reads.length=0;
  const stable=await runPublishedWorkflow(current);
  assert.equal(stable.status,'VERIFIED');assert.equal(ghost.calls.length,before+2);
  assert(reads.length>0);assert(reads.every(r=>r.url.includes('/'+first+'/')));assert.equal(hostPlans,0);assert.equal(uploads,0);
  assert([...ghost.posts.values()].every(p=>p.tags.includes('Reviewed metadata revision')&&p.lexical.includes('/'+first+'/')));
 }finally{await rm(root,{recursive:true,force:true});}
});

test('prior generic stable asset delivery is reconstructed read-only against the accepted public projection',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'ox0-generic-prior-proof-'));
 const repo=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
 const ref='posts/rust-custom-allocators-oxidebatch-benchmark/article.json';
 try{
  git(root,'init','-q','-b','main');
  for(const dir of ['posts','assets']){
   await mkdir(path.join(root,dir));await writeFile(path.join(root,dir,'.gitkeep'),'');
  }
  git(root,'add','.');git(root,'commit','-qm','fixture without Article');
  const genesis=git(root,'rev-parse','HEAD');
  await cp(path.join(repo,path.dirname(ref)),path.join(root,path.dirname(ref)),{recursive:true});
  const assets='assets/articles/rust-custom-allocators-oxidebatch-benchmark';
  await cp(path.join(repo,assets),path.join(root,assets),{recursive:true});
  git(root,'add','.');git(root,'commit','-qm','first Article with generic asset provider');
  const first=git(root,'rev-parse','HEAD');
  const ghost=fixtureGhost();
  let missing=false,changedUrl=false,badFingerprint=false,uploads=0;
  let lateChange=null,authorityChecks=0,afterWriteChange=null,writeBaseline=0;
  const postWriteRefs=new Set();
  const urls=new Map();
  const hostPublisher={
   async planAsset(asset){
    // The fake provider has an immutable URL determined by exact content.
    // No network or provider write is needed to reconstruct historical bytes.
    assert.equal(this,hostPublisher);
    const original='https://assets.example.invalid/'+asset.fingerprint.slice(7)+'/'+asset.filename;
    urls.set(asset.fingerprint,original);
    let late=authorityChecks>=3?lateChange:null;
    if(afterWriteChange&&ghost.calls.length>writeBaseline){
     if(afterWriteChange==='before-sibling'){
      if(postWriteRefs.has(asset.ref))late='missing';
      postWriteRefs.add(asset.ref);
     }else late=afterWriteChange;
    }
    if(late==='unavailable')throw Error('fixture provider unavailable');
    return {action:missing||late==='missing'?'publish':'reuse',
     url:changedUrl||late==='url'?original.replace('assets.example.invalid','different.example.invalid'):original,
     ref:asset.ref,fingerprint:badFingerprint||late==='fingerprint'?'sha256:'+'0'.repeat(64):asset.fingerprint};
   },
   async publishAsset(){uploads++;throw Error('unexpected generic prior upload');}
  };
  const common={repoRoot:root,repository:'fixture/ox0',client:ghost.client,
   hostRuntime:{assetPublisher:hostPublisher},planningOnly:false,assertFreshAuthority:async()=>{authorityChecks++;}};
  assert.equal((await runPublishedWorkflow({...common,context:{sourceSha:first,manifestRef:ref},
   priorSha:genesis,authorizedFirst:true})).status,'VERIFIED');
  const originalBodies=new Map([...ghost.posts.values()].map(p=>[p.id,p.lexical]));
  assert.ok(urls.size>0);
  assert.ok([...originalBodies.values()].every(body=>body.includes('https://assets.example.invalid/')));
  assert.equal(uploads,0);

  const manifest=JSON.parse(await readFile(path.join(root,ref),'utf8'));
  // No Raw carrier: the accepted generic content URL is reconstructed using
  // exact prior asset metadata, not a live Ghost body's claims or a new URL.
  const entries=manifest.variants.map(v=>fixturePublicBinding(ghost,manifest,v));
  await writeFile(path.join(root,'published-bindings.json'),JSON.stringify({version:1,entries})+'\n');
  for(const v of manifest.variants)v.publication.tags.push('Fixture subject');
  await writeFile(path.join(root,ref),JSON.stringify(manifest)+'\n');
  git(root,'add','.');git(root,'commit','-qm','reviewed metadata-only revision');
  const second=git(root,'rev-parse','HEAD');
  const current={...common,context:{sourceSha:second,manifestRef:ref},priorSha:first,authorizedFirst:false};
  const before=ghost.calls.length;
  const beforePosts=structuredClone([...ghost.posts]);
  missing=true;
  await assert.rejects(()=>runPublishedWorkflow(current),/prior body asset is not proven reusable/);
  missing=false;changedUrl=true;
  await assert.rejects(()=>runPublishedWorkflow(current),{reason:'MANUAL_DRIFT_OR_BASELINE_MISMATCH'});
  changedUrl=false;badFingerprint=true;
  await assert.rejects(()=>runPublishedWorkflow(current),/does not cover the exact asset ref\/fingerprint/);
  badFingerprint=false;
  assert.equal(ghost.calls.length,before);
  assert.deepEqual([...ghost.posts],beforePosts);
  assert.equal(uploads,0);

  // Historical/source preparation remains valid; only the final provider
  // recheck changes. A known revision cannot upload or silently retain a
  // disappeared or changed generic delivery URL.
  for(const condition of ['missing','url','fingerprint','unavailable']){
   authorityChecks=0;lateChange=condition;
   let failure=null;
   try{await runPublishedWorkflow(current);}catch(error){failure=error;}
   assert.equal(ghost.calls.length,before,'generic final '+condition+' must not write either locale');
   assert.deepEqual([...ghost.posts],beforePosts);
   assert.equal(uploads,0);
   const expected={missing:/known prior body asset reuse evidence changed/,url:/known prior body asset reuse evidence changed/,
    fingerprint:/does not cover the exact asset ref\/fingerprint/,unavailable:/fixture provider unavailable/};
   assert.equal(failure?.reason,'ASSET_SOURCE_REVALIDATION_FAILED');
   assert.match(failure?.cause?.message??'',expected[condition]);
   assert(failure.completedAssets.length>0&&failure.completedAssets.every(receipt=>receipt.action==='reuse'));
  }
  lateChange=null;authorityChecks=0;
  // Even after all current-source preparations, generic body evidence can
  // drift during the first known publication. Confirm read-only rechecks
  // after the first write and immediately before a later sibling write.
  for(const condition of ['missing','url','fingerprint','unavailable','before-sibling']){
   authorityChecks=0;writeBaseline=ghost.calls.length;afterWriteChange=condition;postWriteRefs.clear();
   const result=await runPublishedWorkflow(current);
   assert.equal(ghost.calls.length,before+1,'generic post-write '+condition+' must stop the sibling write');
   assert.equal(result.status,'RECONCILIATION_REQUIRED');
   assert.equal(result.variants[0].state,'RECONCILIATION_REQUIRED');
   assert.equal(result.variants[0].reason,'FINAL_ASSET_READBACK_NOT_VERIFIED');
   assert.equal(result.variants[1].state,'NOT_ATTEMPTED');
   if(condition==='before-sibling')assert.equal(result.variants[1].reason,'PRE_WRITE_ASSET_READBACK_NOT_VERIFIED');
   assert.deepEqual([...ghost.posts][1],beforePosts[1]);
   assert.equal(uploads,0);
   ghost.posts.clear();for(const [id,post] of beforePosts)ghost.posts.set(id,structuredClone(post));
   ghost.calls.length=before;
  }
  afterWriteChange=null;authorityChecks=0;
  const plan=await runPublishedWorkflow({...current,planningOnly:true});
  assert.equal(plan.variants.filter(v=>v.operation==='revision').length,2);
  assert.equal(ghost.calls.length,before);
  assert.equal((await runPublishedWorkflow(current)).status,'VERIFIED');
  assert.ok([...ghost.posts.values()].every(p=>p.lexical===originalBodies.get(p.id)&&p.tags.includes('Fixture subject')));
  assert.equal(ghost.calls.length,before+2);
  assert.equal(uploads,0);
  const already=await runPublishedWorkflow(current);
  assert.equal(already.variants.filter(v=>v.state==='ALREADY_MATCHING').length,2);
  assert.equal(ghost.calls.length,before+2);
  assert.equal(uploads,0);
 } finally{await rm(root,{recursive:true,force:true});}
});

test('known post with no source-aware host cannot switch to unverified image bytes',async()=>{
 const prior={action:'reuse',ref:'assets/fixture.svg',url:'https://assets.example/immutable.svg',filename:'fixture.svg',size:145,fingerprint:'sha256:'+'1'.repeat(64)};
 let reads=0;
 const generic={async planAsset(asset){reads++;return {action:'reuse',url:prior.url,ref:asset.ref,fingerprint:asset.fingerprint}},
  async publishAsset(){assert.fail('known body assets must never upload')}};
 const fromPrior=verifiedAssetDelivery({priorPlans:[prior],hostPublisher:generic,known:true});
 assert.deepEqual(await fromPrior.planAsset(prior),prior);assert.equal(reads,1);
 assert.equal(fromPrior.publishAsset,undefined);
 await assert.rejects(()=>fromPrior.planAsset({...prior,fingerprint:'sha256:'+'2'.repeat(64)}),{reason:'LOCAL_BODY_ASSET_CHANGE_REQUIRES_PROVENANCE'});
 await assert.rejects(()=>fromPrior.planAsset({...prior,ref:'assets/new.svg'}),{reason:'LOCAL_BODY_ASSET_CHANGE_REQUIRES_PROVENANCE'});
 assert.equal(reads,1);
 const noProof=verifiedAssetDelivery({priorPlans:[prior],known:true});
 await assert.rejects(()=>noProof.planAsset(prior),/carrier evidence is missing/);
});

test('first publication dispatches the approved new asset to the original generic host receiver',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'ox0-first-asset-proof-'));
 try {
  const bytes=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>');
  const asset={ref:'assets/fixture.svg',filename:'fixture.svg',size:bytes.length,
    fingerprint:'sha256:'+createHash('sha256').update(bytes).digest('hex')};
  await mkdir(path.join(root,'assets'));
  await writeFile(path.join(root,asset.ref),bytes);
  const url='https://assets.example.invalid/fixture.svg';
  const host={
   writes:0,
   async planAsset(a) {
    assert.equal(this,host);
    return {action:'publish',url,ref:a.ref,fingerprint:a.fingerprint};
   },
   async publishAsset(a,data,p) {
    assert.equal(this,host);
    assert.deepEqual(a,asset);
    assert.deepEqual(data,bytes);
    assert.equal(p.url,url);
    this.writes++;
    return {url};
   }
  };
  const delivery=verifiedAssetDelivery({priorPlans:[],hostPublisher:host,known:false});
  const {plan}=await planAssetDelivery(delivery,asset);
  assert.equal(host.writes,0);
  assert.deepEqual(await publishPlannedMaterialAssets({
   plans:[{...asset,...plan}],repoRoot:root,assetPublisher:delivery
  }),[{ref:asset.ref,url,fingerprint:asset.fingerprint,action:'publish'}]);
  assert.equal(host.writes,1);
  const known=verifiedAssetDelivery({priorPlans:[],hostPublisher:host,known:true});
  assert.equal(known.publishAsset,undefined);
  await assert.rejects(()=>known.planAsset(asset),{reason:'LOCAL_BODY_ASSET_CHANGE_REQUIRES_PROVENANCE'});
  const sourceAware=verifiedAssetDelivery({priorPlans:[],hostPublisher:{
   ...host,async planAssetAtSource(){throw Error('unexpected source lookup')}
  },known:false});
  assert.equal(sourceAware.publishAsset,undefined);
  assert.equal(host.writes,1);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('known published revision preserves reviewed unchanged local covers and verifies delivery before any write',async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'ox0-pub-cover-proof-'));
 try {
  git(root,'init','-q','-b','main');
  await mkdir(path.join(root,'posts'));await mkdir(path.join(root,'assets'));
  await cp(source,path.join(root,path.dirname(ref)),{recursive:true});
  const coverRef='assets/cover.png';
  const cover=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/uioAAAAASUVORK5CYII=','base64');
  await writeFile(path.join(root,coverRef),cover);
  const fingerprint='sha256:'+createHash('sha256').update(cover).digest('hex');
  const manifestPath=path.join(root,ref);
  const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  async function rebind(){
   await writeFile(manifestPath,JSON.stringify(manifest)+'\n');
   const proof=await writePassingClaimProof({repoRoot:root,manifestPath});
   manifest.translationCheckpoint.accepted=proof.translationFingerprints;
   manifest.readiness.checkpoint.sourceFingerprint=proof.articleSourceFingerprint;
   manifest.readiness.checkpoint.claimProofFingerprint=proof.fingerprint;
   await writeFile(manifestPath,JSON.stringify(manifest)+'\n');
  }
  for(const v of manifest.variants){v.publication.featureImage=coverRef;v.publication.featureImageAlt='Reviewed local cover';}
  await rebind();git(root,'add','.');git(root,'commit','-qm','reviewed prior Article with local cover');
  const first=git(root,'rev-parse','HEAD'),ghost=fixtureGhost();
  const {prepareArticlePublicationSource}=await import('../src/article-planning.mjs');
  const {desiredPublishedPayload}=await import('../src/published-lifecycle.mjs');
  const prepared=await prepareArticlePublicationSource({repoRoot:root,manifestPath,action:'draft',client:ghost.client});
  // Seed a known, previously reviewed public post. This is not a migration or
  // first-create implementation; the test's prior URL and source digest are bound.
  const entries=[];
  for(const [i,v] of prepared.prepared.entries()){
   const publicUrl='https://fixture.invalid/'+v.projection.slug+'/';
   const url='https://fixture.invalid/content/images/2026/12/cover-'+i+'.png';
   const ghostPostId=(200+i).toString(16).padStart(24,'0');
   const payload=desiredPublishedPayload({...v,projection:{...v.projection,featureImage:url}});
   ghost.posts.set(ghostPostId,{...payload,id:ghostPostId,url:publicUrl,published_at:'2026-12-21T13:45:00.000Z',updated_at:'prior-'+i});
   entries.push({articleId:manifest.articleId,variantId:v.variant.variantId,locale:v.variant.locale,ghostPostId,publicUrl,publishedAt:'2026-12-21T13:45:00.000Z',
     featureImage:{ref:coverRef,sourceFingerprint:fingerprint,publicUrl:url,deliveryFingerprint:fingerprint}});
  }
  await writeFile(path.join(root,'published-bindings.json'),JSON.stringify({version:1,entries})+'\n');
  for(const v of manifest.variants){
   const file=path.join(root,path.dirname(ref),v.source);
   await writeFile(file,(await readFile(file,'utf8'))+'\nRelated reading.\n');
  }
  await rebind();git(root,'add','.');git(root,'commit','-qm','reviewed body-only revision with identical cover');
  const second=git(root,'rev-parse','HEAD');
  const reads=[];let delivered=cover,flipAfter=null,failSiblingCover=false;
  const oldUpdate=ghost.client.updatePost;
  ghost.client.updatePost=async(id,payload)=>{assert(!Object.hasOwn(payload,'feature_image'));return oldUpdate(id,payload);};
  const fetchImpl=async (url,options)=>{
   assert(entries.some(e=>e.featureImage.publicUrl===url));assert.equal(options.redirect,'error');
   assert.equal(options.credentials,'omit');assert(!('Authorization' in (options.headers??{})));
   reads.push(url);const current=(flipAfter!=null&&reads.length>flipAfter)||(failSiblingCover&&ghost.calls.length>0&&url===entries[1].featureImage.publicUrl)?Buffer.from('changed after preflight'):delivered;
   const response=new Response(current,{headers:{'Content-Type':'image/png'}});
   Object.defineProperty(response,'url',{value:url});return response;
  };
  const common={repoRoot:root,repository:'fixture/ox0',client:ghost.client,hostRuntime:{},planningOnly:true,assertFreshAuthority:async()=>{},fetchImpl,
   context:{sourceSha:second,manifestRef:ref},priorSha:first,authorizedFirst:false};
  const plan=await runPublishedWorkflow(common);
  assert.equal(plan.status,'PLANNED');assert(plan.variants.every(v=>v.operation==='revision'));
  assert.equal(ghost.calls.length,0);assert.equal(reads.length,2);
  delivered=Buffer.from('changed delivery');
  await assert.rejects(()=>runPublishedWorkflow(common),/cover delivery fingerprint mismatch/i);
  assert.equal(ghost.calls.length,0);delivered=cover;
  reads.length=0;flipAfter=2;
  await assert.rejects(()=>runPublishedWorkflow({...common,planningOnly:false}),error=>{
   assert.equal(error.reason,'ASSET_SOURCE_REVALIDATION_FAILED');
   assert.match(error.cause?.message??'',/cover delivery fingerprint mismatch/i);
   assert.deepEqual(error.completedAssets,[]);
   return true;
  });
  assert.equal(ghost.calls.length,0);flipAfter=null;
  const original=[...ghost.posts.values()].map(p=>({id:p.id,url:p.url,published_at:p.published_at,feature_image:p.feature_image}));
  const beforeWrites=structuredClone([...ghost.posts]);
  reads.length=0;flipAfter=5;
  const partial=await runPublishedWorkflow({...common,planningOnly:false});
  assert.deepEqual(ghost.calls,['put:published'],'first cover failure must prevent the sibling mutation');
  assert.deepEqual(partial.variants.map(v=>[v.state,v.reason??null]),[
   ['RECONCILIATION_REQUIRED','FINAL_ASSET_READBACK_NOT_VERIFIED'],['NOT_ATTEMPTED',null]
  ]);
  assert.equal(ghost.posts.get(entries[1].ghostPostId).lexical,beforeWrites[1][1].lexical);
  // Reset the isolated mock only, to exercise a separate successful revision.
  ghost.posts.clear();for(const [id,post] of beforeWrites)ghost.posts.set(id,post);
  ghost.calls.length=0;reads.length=0;flipAfter=null;failSiblingCover=true;
  const stopped=await runPublishedWorkflow({...common,planningOnly:false});
  assert.deepEqual(ghost.calls,['put:published'],'unavailable sibling cover must stop before sibling write');
  assert.deepEqual(stopped.variants.map(v=>[v.state,v.reason??null]),[
   ['PUBLISHED_REVISION',null],['NOT_ATTEMPTED','PRE_WRITE_ASSET_READBACK_NOT_VERIFIED']
  ]);
  assert.equal(stopped.status,'STOPPED');
  assert.equal(ghost.posts.get(entries[1].ghostPostId).lexical,beforeWrites[1][1].lexical);
  ghost.posts.clear();for(const [id,post] of beforeWrites)ghost.posts.set(id,post);
  ghost.calls.length=0;reads.length=0;failSiblingCover=false;
  const result=await runPublishedWorkflow({...common,planningOnly:false});
  assert.equal(result.status,'VERIFIED');assert(result.variants.every(v=>v.state==='PUBLISHED_REVISION'));
  assert.deepEqual([...ghost.posts.values()].map(p=>({id:p.id,url:p.url,published_at:p.published_at,feature_image:p.feature_image})),original);
  assert.deepEqual(ghost.calls,['put:published','put:published']);
  // A later no-op planning/publish is still bound to the exact prior approved
  // source; changed delivery during the final readback never causes a replay.
  reads.length=0;flipAfter=8;
  const after=await runPublishedWorkflow({...common,planningOnly:false});
  assert.equal(after.status,'RECONCILIATION_REQUIRED');
  assert(after.variants.every(v=>v.state==='RECONCILIATION_REQUIRED'&&v.reason==='FINAL_ASSET_READBACK_NOT_VERIFIED'));
  assert.deepEqual(ghost.calls,['put:published','put:published']);
 } finally { await rm(root,{recursive:true,force:true}); }
});

test('first publication rejects a reused asset becoming unavailable during final asset revalidation', async () => {
 const root=await mkdtemp(path.join(tmpdir(),'ox0-asset-transition-proof-'));
 const repo=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
 const manifestRef='posts/rust-custom-allocators-oxidebatch-benchmark/article.json';
 try {
  git(root,'init','-q','-b','main');
  for(const dir of ['posts','assets']){
   await mkdir(path.join(root,dir));await writeFile(path.join(root,dir,'.gitkeep'),'');
  }
  git(root,'add','.');git(root,'commit','-qm','baseline without Article');
  const priorSha=git(root,'rev-parse','HEAD');
  await cp(path.join(repo,path.dirname(manifestRef)),path.join(root,path.dirname(manifestRef)),{recursive:true});
  const assets='assets/articles/rust-custom-allocators-oxidebatch-benchmark';
  await cp(path.join(repo,assets),path.join(root,assets),{recursive:true});
  git(root,'add','.');git(root,'commit','-qm','reviewed first Article with assets');
  const sourceSha=git(root,'rev-parse','HEAD');
  for (const [initialAction,finalAction,changeUrl,shouldReject] of [
   ['reuse','publish',false,true],
   ['reuse','reuse',false,false],
   ['publish','reuse',false,false],
   ['publish','publish',false,false],
   ['publish','reuse',true,true],
   ['publish','mixed',false,true],
   ['publish','late-regression',false,false]
  ]) {
   const ghost=fixtureGhost(),planned=new Set(),uploaded=new Set(),rechecked=new Set(),readCounts=new Map();
   let authorityChecks=0;
   const hostPublisher={
    async planAsset(asset){
     const revalidation=authorityChecks>=3;
     planned.add(asset.ref);
     const url='https://assets.example.invalid/'+asset.fingerprint.slice(7)+'/'+asset.filename;
     if(revalidation)readCounts.set(asset.ref,(readCounts.get(asset.ref)??0)+1);
     const resultAction=finalAction==='mixed'?(rechecked.has(asset.ref)?'publish':'reuse'):
      finalAction==='late-regression'?((readCounts.get(asset.ref)??0)>2?'publish':'reuse'):finalAction;
     if(revalidation)rechecked.add(asset.ref);
     return {action:revalidation?resultAction:initialAction,
      url:revalidation&&changeUrl?url.replace('assets.example.invalid','changed.example.invalid'):url,
      ref:asset.ref,fingerprint:asset.fingerprint};
    },
    async publishAsset(asset,bytes,plan){
     assert.equal(initialAction,'publish');
     assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.fingerprint.slice(7));
     assert(!uploaded.has(asset.ref));
     uploaded.add(asset.ref);
     return {url:plan.url};
    }
   };
   const input={repoRoot:root,repository:'fixture/ox0',client:ghost.client,
    hostRuntime:{assetPublisher:hostPublisher},planningOnly:false,
    assertFreshAuthority:async()=>{authorityChecks++;},
    context:{sourceSha,manifestRef},priorSha,authorizedFirst:true};
   if(shouldReject){
    // A rejected verification must never mutate either locale in Ghost.
    // Observe actual writes even if the old implementation returned success.
    let rejected=null;
    try { await runPublishedWorkflow(input); } catch(error) { rejected=error; }
    assert.deepEqual(ghost.calls,[],initialAction+' -> '+finalAction+' must never write Ghost');
    assert.equal(rejected?.reason,'ASSET_SOURCE_REVALIDATION_FAILED');
    assert.match(rejected?.cause?.message??'',/authorized source\/output or asset target changed after preflight|asset action changed after preflight|conflicting article asset plan/);
    assert.deepEqual(new Set(rejected.completedAssets.map(receipt=>receipt.ref)),planned);
    assert(rejected.completedAssets.every(receipt=>receipt.action===initialAction));
   }else if(finalAction==='late-regression'){
    // The uploaded asset converged to reuse during repeated source
    // preparation and then regressed before the first locale write.
    const result=await runPublishedWorkflow(input);
    assert.equal(result.status,'STOPPED');
    assert.equal(result.variants[0].reason,'PRE_WRITE_ASSET_READBACK_NOT_VERIFIED');
    assert.deepEqual(new Set(result.completedAssets.map(receipt=>receipt.ref)),uploaded);
    assert(result.completedAssets.every(receipt=>receipt.action==='publish'));
    assert.deepEqual(ghost.calls,[]);
   }else{
    const result=await runPublishedWorkflow(input);
    assert.equal(result.status,'VERIFIED',initialAction+' -> '+finalAction);
    assert.deepEqual(ghost.calls,['post:draft','put:published','post:draft','put:published']);
   }
   assert(planned.size>0);
   assert.equal(uploaded.size,initialAction==='publish'?planned.size:0);
  }
 }finally{await rm(root,{recursive:true,force:true});}
});

// The actual first-publication engine must preserve only confirmed asset
// preparation, distinguishing existing reuse from acknowledged storage writes.
for (const scenario of [
 {label:'later upload failure',first:'publish',second:'publish',failAt:1,reason:'ASSET_PUBLICATION_FAILED',confirmed:[0],attempted:[0,1],prepared:[0]},
 {label:'reused first asset then upload failure',first:'reuse',second:'publish',failAt:1,reason:'ASSET_PUBLICATION_FAILED',confirmed:[],attempted:[1],prepared:[0]},
 {label:'first upload failure',first:'publish',second:'publish',failAt:0,reason:'ASSET_PUBLICATION_FAILED',confirmed:[],attempted:[0],prepared:[]},
 {label:'post-storage source revalidation failure',first:'publish',second:'reuse',reason:'ASSET_SOURCE_REVALIDATION_FAILED',confirmed:[0],attempted:[0],prepared:[0,1]},
 {label:'later prewrite authority stop',first:'publish',second:'reuse',stopBeforeWrite:true,status:'STOPPED',confirmed:[0],attempted:[0],prepared:[0,1]},
 {label:'later Ghost promotion reconciliation',first:'publish',second:'reuse',stopPromotion:true,status:'RECONCILIATION_REQUIRED',confirmed:[0],attempted:[0],prepared:[0,1],ghostCalls:['post:draft']},
 {label:'successful publication',first:'publish',second:'reuse',status:'VERIFIED',confirmed:[0],attempted:[0],prepared:[0,1],ghostCalls:['post:draft','put:published','post:draft','put:published']},
 {label:'read-only plan',first:'publish',second:'reuse',planningOnly:true,status:'PLANNED',confirmed:[],attempted:[],prepared:[]},
 {label:'preflight provider diagnostics stay private',first:'publish',second:'reuse',planFail:true,confirmed:[],attempted:[],prepared:[]},

]) test('asset preparation reports confirmed receipts: '+scenario.label,async()=>{
 const root=await mkdtemp(path.join(tmpdir(),'ox0-asset-preparation-receipts-'));
 try{
  git(root,'init','-q','-b','main');
  for(const dir of ['posts','assets']){await mkdir(path.join(root,dir));await writeFile(path.join(root,dir,'.gitkeep'),'');}
  git(root,'add','.');git(root,'commit','-qm','baseline without Article');const priorSha=git(root,'rev-parse','HEAD');
  await cp(source,path.join(root,path.dirname(ref)),{recursive:true});
  const assetRefs=['assets/fixture/01-first.svg','assets/fixture/02-second.svg'];
  const bytes=assetRefs.map((_,index)=>Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><title>Fixture '+index+'</title></svg>'));
  await mkdir(path.join(root,'assets/fixture'));
  for(const [index,assetRef] of assetRefs.entries())await writeFile(path.join(root,assetRef),bytes[index]);
  const manifestPath=path.join(root,ref),manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  for(const v of manifest.variants){
   const md=path.join(root,path.dirname(ref),v.source);
   await writeFile(md,await readFile(md,'utf8')+'\n![First reviewed fixture](../../'+assetRefs[0]+')\n\n![Second reviewed fixture](../../'+assetRefs[1]+')\n');
  }
  const proof=await writePassingClaimProof({repoRoot:root,manifestPath});
  manifest.translationCheckpoint.accepted=proof.translationFingerprints;
  manifest.readiness.checkpoint.sourceFingerprint=proof.articleSourceFingerprint;
  manifest.readiness.checkpoint.claimProofFingerprint=proof.fingerprint;
  await writeFile(manifestPath,JSON.stringify(manifest)+'\n');
  git(root,'add','.');git(root,'commit','-qm','reviewed first Article with two fixture SVGs');
  const sourceSha=git(root,'rev-parse','HEAD'),ghost=fixtureGhost();
  const fingerprints=bytes.map(value=>'sha256:'+createHash('sha256').update(value).digest('hex'));
  const attempted=[],confirmed=[];
  const actions=[scenario.first,scenario.second];
  const privateDetail='https://assets.example.invalid/fixture-only?private=diagnostic';
  const hostPublisher={
   async planAsset(asset){
    const i=assetRefs.indexOf(asset.ref);assert(i>=0);
    assert.equal(asset.fingerprint,fingerprints[i]);assert.equal(asset.size,bytes[i].length);
    if(scenario.planFail)throw Object.assign(Error('Article '+privateDetail+' requires provider recovery'),{reason:privateDetail});
    return {action:actions[i],url:'https://assets.example.invalid/'+asset.filename,ref:asset.ref,fingerprint:asset.fingerprint};
   },
   async publishAsset(asset,data,plan){
    const i=assetRefs.indexOf(asset.ref);assert(i>=0);attempted.push(i);
    assert.equal(actions[i],'publish');assert.deepEqual(data,bytes[i]);assert.equal(plan.fingerprint,fingerprints[i]);
    if(i===scenario.failAt)throw Error('fixture provider failure: '+privateDetail);
    confirmed.push(i);return {url:plan.url};
   }
  };
  let failure=null,result=null,authorityChecks=0;
  if(scenario.stopPromotion)ghost.client.updatePost=async()=>{throw Error('fixture promotion failed')};
  try{
   result=await runPublishedWorkflow({repoRoot:root,repository:'fixture/ox0',client:ghost.client,
    hostRuntime:{assetPublisher:hostPublisher},planningOnly:Boolean(scenario.planningOnly),authorizedFirst:true,
    context:{sourceSha,manifestRef:ref},priorSha,
    assertFreshAuthority:async()=>{
     authorityChecks++;
     if((scenario.reason==='ASSET_SOURCE_REVALIDATION_FAILED'&&confirmed.length)||
        (scenario.stopBeforeWrite&&authorityChecks===4))throw Error('fixture source authority changed: '+privateDetail);
    }});
  }catch(error){failure=error;}
  assert.deepEqual(attempted,scenario.attempted,'no implicit retries or uploads for reuse plans');
  assert.deepEqual(confirmed,scenario.confirmed,'only successful storage acknowledgments count');
  assert.deepEqual(ghost.calls,scenario.ghostCalls??[]);
  if(!scenario.ghostCalls)assert.equal(ghost.posts.size,0);
  if(scenario.planFail){
   assert(failure instanceof Error);
   assert(failure.message.includes(privateDetail));
   assert.deepEqual(publishedCliStopDiagnostic(failure),{name:'PublicationStopped',
    message:'PRECONDITION_FAILED; no automatic retry',reason:null});
   return;
  }
  if(scenario.reason){
   assert.equal(failure?.name,'AssetPreparationFailure');assert.equal(failure?.reason,scenario.reason);
   // Internal error cause may be retained for local diagnosis, but the typed
   // summary and returned receipts must never carry provider details.
   assert(!failure.message.includes(privateDetail));
  }else{
   assert.equal(failure,null);assert.equal(result?.status,scenario.status);
   if(scenario.stopBeforeWrite)assert.equal(result.variants[0].reason,'PROTECTED_MAIN_NOT_VERIFIED');
   if(scenario.stopPromotion)assert.equal(result.variants[0].reason,'FIRST_PROMOTION_OUTCOME_OR_CONFLICT');
  }
  const completedAssets=(failure??result).completedAssets;
  assert.deepEqual(completedAssets,scenario.prepared.map(i=>({ref:assetRefs[i],fingerprint:fingerprints[i],action:actions[i]})));
  assert(!JSON.stringify(completedAssets).includes('https://'));
 }finally{await rm(root,{recursive:true,force:true});}
});

// A generic host can reconstruct the accepted Raw URL without a special
// carrier binding or source-aware planner. The URL still needs independent
// exact-byte evidence; re-planning the same URL is not a delivery proof.
test('known generic Raw delivery proves the exact accepted ancestor bytes without rewriting the URL',async t=>{
 for(const condition of ['missing','bytes','stable','owner','ref','nonancestor','dotted'])await t.test(condition,async()=>{
  const root=await mkdtemp(path.join(tmpdir(),'ox0-generic-raw-ancestor-'));
  const repo=path.join(path.dirname(fileURLToPath(import.meta.url)),'..');
  const ref='posts/rust-custom-allocators-oxidebatch-benchmark/article.json';
  try{
   git(root,'init','-q','-b','main');
   for(const dir of ['posts','assets']){await mkdir(path.join(root,dir));await writeFile(path.join(root,dir,'.gitkeep'),'');}
   git(root,'add','.');git(root,'commit','-qm','baseline without Article');const genesis=git(root,'rev-parse','HEAD');
   // This valid carrier is a reachable second-parent commit. It is not the
   // deterministic last-change first-parent commit, and rewriting its URL
   // would change the public projection without a source change.
   const assets='assets/articles/rust-custom-allocators-oxidebatch-benchmark';
   git(root,'switch','-qc','fixture-carrier');
   await cp(path.join(repo,assets),path.join(root,assets),{recursive:true});
   git(root,'add','.');git(root,'commit','-qm','immutable reviewed asset blobs');const carrier=git(root,'rev-parse','HEAD');
   git(root,'switch','-qc','fixture-unrelated-carrier');git(root,'commit','--allow-empty','-qm','same blobs outside approved ancestry');
   const nonancestor=git(root,'rev-parse','HEAD');
   git(root,'switch','-q','main');git(root,'merge','--no-ff','-qm','integrate reviewed assets','fixture-carrier');
   await cp(path.join(repo,path.dirname(ref)),path.join(root,path.dirname(ref)),{recursive:true});
   git(root,'add','.');git(root,'commit','-qm','reviewed first Article');const first=git(root,'rev-parse','HEAD');
   const probeRef=assets+'/allocator-retention.svg';
   git(root,'merge-base','--is-ancestor',carrier,first);
   assert.notEqual(git(root,'log','--first-parent','-1','--format=%H',first,'--',probeRef),carrier);
   assert.throws(()=>git(root,'merge-base','--is-ancestor',nonancestor,first));
   const ghost=fixtureGhost(),reads=[];let fault=null,plans=0,uploads=0;
   const hostPublisher={async planAsset(a){plans++;return {action:'reuse',
    url:'https://raw.githubusercontent.com/fixture/ox0/'+carrier+'/'+a.ref,ref:a.ref,fingerprint:a.fingerprint}},
    async publishAsset(){uploads++;throw Error('unexpected generic Raw upload')}};
   const common={repoRoot:root,repository:'fixture/ox0',client:ghost.client,hostRuntime:{assetPublisher:hostPublisher},
    planningOnly:false,assertFreshAuthority:async()=>{},fetchImpl:reviewedRawGet(root,carrier,reads,()=>fault)};
   assert.equal((await runPublishedWorkflow({...common,context:{sourceSha:first,manifestRef:ref},priorSha:genesis,authorizedFirst:true})).status,'VERIFIED');
   const manifest=JSON.parse(await readFile(path.join(root,ref),'utf8'));
   await writeFile(path.join(root,'published-bindings.json'),JSON.stringify({version:1,entries:manifest.variants.map(v=>fixturePublicBinding(ghost,manifest,v))})+'\n');
   for(const v of manifest.variants)v.publication.tags.push('Reviewed metadata revision');
   await writeFile(path.join(root,ref),JSON.stringify(manifest)+'\n');
   git(root,'add','.');git(root,'commit','-qm','known metadata-only revision');const second=git(root,'rev-parse','HEAD');
   const current={...common,context:{sourceSha:second,manifestRef:ref},priorSha:first,authorizedFirst:false};
   const before=ghost.calls.length,beforePosts=structuredClone([...ghost.posts]);reads.length=0;plans=0;
   assert.equal(before,4);assert(beforePosts.every(([,p])=>p.lexical.includes('/'+carrier+'/')));
   if(['owner','ref','nonancestor','dotted'].includes(condition)){
    // Exercise exact accepted prior plans directly. Even a cooperating
    // generic adapter cannot bless a different owner/ref or nonancestor
    // commit, and malformed authority must be denied before any GET.
    const bytes=execFileSync('/usr/bin/git',['-C',root,'show',carrier+':'+probeRef]);
    const prior={action:'reuse',ref:probeRef,filename:path.basename(probeRef),size:bytes.length,
     fingerprint:'sha256:'+createHash('sha256').update(bytes).digest('hex'),
     url:'https://raw.githubusercontent.com'+(condition==='dotted'?'.':'')+'/'+(condition==='owner'?'other/ox0':'fixture/ox0')+'/'+
      (condition==='nonancestor'?nonancestor:carrier)+'/'+(condition==='ref'?assets+'/allocator-tradeoff.svg':probeRef)};
    let unsafeFetches=0;
    const delivery=verifiedAssetDelivery({priorPlans:[prior],known:true,
     hostPublisher:{async planAsset(){return prior}},priorCarrierContext:{repoRoot:root,repository:'fixture/ox0',sourceSha:first},
     fetchImpl:async()=>{unsafeFetches++;throw Error('unexpected unsafe Raw fetch')}});
    await assert.rejects(()=>delivery.planAsset(prior),/carrier|ancestor|repository|ref|Raw/);
    assert.equal(unsafeFetches,0);assert.equal(delivery.publishAsset,undefined);return;
   }
   if(condition!=='stable'){
    fault=condition;let failure=null;
    try{await runPublishedWorkflow(current);}catch(error){failure=error;}
    assert.equal(ghost.calls.length,before,'generic prior Raw '+condition+' must not write either locale');
    assert.deepEqual([...ghost.posts],beforePosts);
    const expected=condition==='missing'?/delivery unavailable or unsafe/:/fingerprint mismatch/;
    assert.match(failure?.cause?.message??failure?.message??'',expected);
   }else{
    const result=await runPublishedWorkflow(current);
    assert.equal(result.status,'VERIFIED');assert.equal(ghost.calls.length,before+2);
    for(const [id,post] of beforePosts){const actual=ghost.posts.get(id);
     assert.equal(actual.lexical,post.lexical);assert(actual.tags.includes('Reviewed metadata revision'));}
   }
   assert(reads.length>0,condition+' must actually inspect the exact accepted historical bytes');
   assert(reads.every(r=>r.url.includes('/'+carrier+'/')));assert(plans>0);assert.equal(uploads,0);
  }finally{await rm(root,{recursive:true,force:true});}
 });
});

// Forty lowercase hexadecimal characters can name an annotated Git tag,
// not only a commit. A tag peeling to current HEAD must never let the
// desired source serve as its own accepted previous publication baseline.
test('known Article previous source is a distinct direct Git commit, not an annotated tag alias',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'ox0-direct-prior-commit-'));
 try{
  git(root,'init','-q','-b','main');
  for(const dir of ['posts','assets']){await mkdir(path.join(root,dir));await writeFile(path.join(root,dir,'.gitkeep'),'');}
  git(root,'add','.');git(root,'commit','-qm','baseline without Article');const genesis=git(root,'rev-parse','HEAD');
  await cp(source,path.join(root,path.dirname(ref)),{recursive:true});
  const manifestPath=path.join(root,ref),manifest=JSON.parse(await readFile(manifestPath,'utf8'));
  const proof=await writePassingClaimProof({repoRoot:root,manifestPath});
  manifest.translationCheckpoint.accepted=proof.translationFingerprints;
  manifest.readiness.checkpoint.sourceFingerprint=proof.articleSourceFingerprint;
  manifest.readiness.checkpoint.claimProofFingerprint=proof.fingerprint;
  await writeFile(manifestPath,JSON.stringify(manifest)+'\n');
  git(root,'add','.');git(root,'commit','-qm','reviewed first Article');const first=git(root,'rev-parse','HEAD');
  const ghost=fixtureGhost();let authorityChecks=0,ghostReads=0;
  for(const name of ['getPublicationSiteOrigin','getPostBySlug','getPageBySlug','getPostById']){
   const method=ghost.client[name];ghost.client[name]=async function(...args){ghostReads++;return method.apply(this,args);};
  }
  const common={repoRoot:root,repository:'fixture/ox0',client:ghost.client,hostRuntime:{},planningOnly:false,
   assertFreshAuthority:async()=>{authorityChecks++;}};
  assert.equal((await runPublishedWorkflow({...common,context:{sourceSha:first,manifestRef:ref},priorSha:genesis,authorizedFirst:true})).status,'VERIFIED');
  await writeFile(path.join(root,'published-bindings.json'),JSON.stringify({version:1,entries:manifest.variants.map(v=>fixturePublicBinding(ghost,manifest,v))})+'\n');
  git(root,'add','.');git(root,'commit','-qm','bind known Article without changing publication content');const current=git(root,'rev-parse','HEAD');
  git(root,'-c','tag.gpgSign=false','tag','-a','-m','current alias','fixture-current',current);
  git(root,'-c','tag.gpgSign=false','tag','-a','-m','prior alias','fixture-prior',first);
  const currentTag=git(root,'rev-parse','fixture-current'),priorTag=git(root,'rev-parse','fixture-prior');
  assert.equal(git(root,'cat-file','-t',currentTag),'tag');assert.equal(git(root,'cat-file','-t',priorTag),'tag');
  assert.equal(git(root,'rev-parse','fixture-current^{commit}'),current);assert.equal(git(root,'rev-parse','fixture-prior^{commit}'),first);
  const before=ghost.calls.length,beforePosts=structuredClone([...ghost.posts]);
  const run=priorSha=>runPublishedWorkflow({...common,planningOnly:true,context:{sourceSha:current,manifestRef:ref},priorSha,authorizedFirst:false});
  await t.test('true earlier direct commit still proves the accepted no-op',async()=>{
   const result=await run(first);assert.equal(result.status,'PLANNED');assert(result.variants.every(v=>v.operation==='noop'));
   assert.equal(ghost.calls.length,before);assert.deepEqual([...ghost.posts],beforePosts);
  });
  for(const [label,sha,expected] of [
   ['annotated tag peeling to current HEAD',currentTag,/previous source.*direct Git commit/],
   ['annotated tag peeling to the actual prior commit',priorTag,/previous source.*direct Git commit/],
   ['same direct source commit',current,/previous source must precede approved source/],
   ['raw tree object',git(root,'rev-parse',first+'^{tree}'),/previous source.*direct Git commit/],
   ['raw manifest blob object',git(root,'rev-parse',first+':'+ref),/previous source.*direct Git commit/]
  ])await t.test(label,async()=>{
   authorityChecks=0;ghostReads=0;let result=null,failure=null;
   try{result=await run(sha);}catch(error){failure=error;}
   assert.match(failure?.message??'',expected,`${label}: result=${result?.status} authorityChecks=${authorityChecks} ghostReads=${ghostReads}`);
   assert.equal(authorityChecks,0);assert.equal(ghostReads,0);assert.equal(ghost.calls.length,before);
   assert.deepEqual([...ghost.posts],beforePosts);
  });
  await t.test('current source tag alias is not a direct checkout commit',async()=>{
   authorityChecks=0;ghostReads=0;
   await assert.rejects(()=>runPublishedWorkflow({...common,planningOnly:true,context:{sourceSha:currentTag,manifestRef:ref},
    priorSha:first,authorizedFirst:false}),/source.*direct Git commit/);
   assert.equal(authorityChecks,0);assert.equal(ghostReads,0);assert.equal(ghost.calls.length,before);
   assert.deepEqual([...ghost.posts],beforePosts);
  });
 }finally{await rm(root,{recursive:true,force:true});}
});

test('known historical Raw carrier proof rejects annotated tag objects before delivery',async t=>{
 const root=await mkdtemp(path.join(tmpdir(),'ox0-direct-raw-commit-'));
 try{
  git(root,'init','-q','-b','main');await mkdir(path.join(root,'assets'));
  const ref='assets/fixture.svg',bytes=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"/>');
  await writeFile(path.join(root,ref),bytes);git(root,'add','.');git(root,'commit','-qm','reviewed immutable bytes');
  const carrier=git(root,'rev-parse','HEAD');
  git(root,'-c','tag.gpgSign=false','tag','-a','-m','carrier alias','fixture-carrier',carrier);
  const tag=git(root,'rev-parse','fixture-carrier');assert.equal(git(root,'cat-file','-t',tag),'tag');
  git(root,'commit','--allow-empty','-qm','approved historical Article source');const sourceSha=git(root,'rev-parse','HEAD');
  for(const mode of ['explicit','generic','source-aware'])for(const sha of [carrier,tag])await t.test(`${mode} ${sha===carrier?'direct commit':'annotated tag'}`,async()=>{
   const prior={action:'reuse',ref,filename:path.basename(ref),size:bytes.length,
    fingerprint:'sha256:'+createHash('sha256').update(bytes).digest('hex'),url:'https://raw.githubusercontent.com/fixture/ox0/'+sha+'/'+ref};
   const reads=[];let sourceCalls=0;
   const hostPublisher={async planAsset(){return prior}};
   if(mode==='source-aware')hostPublisher.planAssetAtSource=async(asset,actualCarrier,actualBlob)=>{
    sourceCalls++;assert.equal(asset.ref,ref);assert.equal(actualCarrier,carrier);
    assert.equal(actualBlob,git(root,'rev-parse',carrier+':'+ref));return prior;
   };
   const delivery=verifiedAssetDelivery({priorPlans:[prior],known:true,hostPublisher,
    priorCarrierContext:{repoRoot:root,repository:'fixture/ox0',sourceSha,...(mode!=='generic'?{legacyCarrier:sha}:{})},
    fetchImpl:reviewedRawGet(root,sha,reads)});
   if(sha===carrier){
    assert.deepEqual(await delivery.planAsset(prior),prior);
    assert.equal(reads.length,mode==='source-aware'?0:1);
    assert.equal(sourceCalls,mode==='source-aware'?1:0);
   }else{
    let result=null,failure=null;try{result=await delivery.planAsset(prior);}catch(error){failure=error;}
    assert.match(failure?.message??'',/direct Git commit/,`tag carrier: result=${result?.action} rawGETs=${reads.length} sourceCalls=${sourceCalls}`);
    assert.equal(reads.length,0);assert.equal(sourceCalls,0);
   }
   assert.equal(delivery.publishAsset,undefined);
  });
 }finally{await rm(root,{recursive:true,force:true});}
});
