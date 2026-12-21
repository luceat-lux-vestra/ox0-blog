import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {cp,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {runPublishedWorkflow} from '../src/published-workflow.mjs';
import {MarkedCompiler} from '../src/compiler/marked-compiler.mjs';

const ref='posts/request-scope-bean-context-boundary/article.json';
const source=path.join(path.dirname(fileURLToPath(import.meta.url)),'..',path.dirname(ref));
function git(cwd,...args){return execFileSync('git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid',
 '-c','core.hooksPath=/dev/null',...args],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();}
function fixtureGhost(){
 let time=0,nextId=100;const posts=new Map(), calls=[];
 const client={
  async getPostBySlug(slug){return [...posts.values()].find(x=>x.slug===slug)??null},
  async getPageBySlug(){return null},
  async getPostById(id){return structuredClone(posts.get(id))},
  async createPost(p){calls.push('post:'+p.status);const id=(nextId++).toString(16).padStart(24,'0');
   const v={...p,id,updated_at:'version-'+(++time)};posts.set(id,v);return structuredClone(v);},
  async updatePost(id,p){calls.push('put:'+p.status);const old=posts.get(id);assert.equal(old.updated_at,p.updated_at);
   const v={...old,...p,updated_at:'version-'+(++time),published_at:'published-date',url:'https://fixture.invalid/'+old.slug+'/'};
   posts.set(id,v);return structuredClone(v);}
 };
 return {posts,calls,client};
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
  git(root,'add','.');git(root,'commit','-qm','reviewed first Article');
  const first=git(root,'rev-parse','HEAD');
  const compiler=new MarkedCompiler();
 const hostRuntime={projectContext:v=>({marker:v.locale}),compiler:{async compile(v,p){
   const document=await compiler.compile(v,p);
   assert.equal(p.marker,v.locale);
   return {...document,htmlFragment:document.htmlFragment+'<p>fixture-renderer-'+p.marker+'</p>'};
 }}};
 const ghost=fixtureGhost();const common={repoRoot:root,repository:'fixture/ox0',client:ghost.client,hostRuntime,
    planningOnly:false,assertFreshAuthority:async()=>{}};
  const r=await runPublishedWorkflow({...common,context:{sourceSha:first,manifestRef:ref},priorSha:genesis,authorizedFirst:true});
  assert.equal(r.status,'VERIFIED');assert.equal(r.variants.length,2);
  assert.deepEqual(ghost.calls,['post:draft','put:published','post:draft','put:published']);
  const manifest=JSON.parse(await readFile(path.join(root,ref),'utf8'));
  const entries=manifest.variants.map(v=>({
   articleId:manifest.articleId,variantId:v.variantId,locale:v.locale,
   ghostPostId:[...ghost.posts.values()].find(p=>p.slug===v.slug).id
  }));
  await writeFile(path.join(root,'published-bindings.json'),JSON.stringify({version:1,entries})+'\n');
  for(const v of manifest.variants)v.publication.tags.push('Fixture subject');
  await writeFile(path.join(root,ref),JSON.stringify(manifest)+'\n');
  git(root,'add','.');git(root,'commit','-qm','reviewed metadata revision and fixture public map');
  const newer=git(root,'rev-parse','HEAD');
  const revised=await runPublishedWorkflow({...common,context:{sourceSha:newer,manifestRef:ref},priorSha:first,authorizedFirst:false});
  assert.equal(revised.status,'VERIFIED');assert.equal(revised.variants.filter(v=>v.state==='PUBLISHED_REVISION').length,2);
  assert.equal(ghost.posts.size,2);assert.equal(ghost.calls.length,6);
  const no=await runPublishedWorkflow({...common,context:{sourceSha:newer,manifestRef:ref},priorSha:first,authorizedFirst:false});
  assert.equal(no.variants.filter(v=>v.state==='ALREADY_MATCHING').length,2);assert.equal(ghost.calls.length,6);
  await writeFile(path.join(root,'published-bindings.json'),'informal attempt to alter bindings');
  await assert.rejects(()=>runPublishedWorkflow({...common,context:{sourceSha:newer,manifestRef:ref},priorSha:first,authorizedFirst:false}));
  assert.equal(ghost.calls.length,6);
 }finally{await rm(root,{recursive:true,force:true});}
});
