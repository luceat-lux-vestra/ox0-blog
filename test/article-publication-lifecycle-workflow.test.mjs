import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir, mkdtemp, rm, rename, writeFile, cp, symlink } from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WORKFLOW = fileURLToPath(new URL('../.github/workflows/article-publication-lifecycle.yml', import.meta.url));

test('publication lifecycle is protected-main push only and never uses PR Ghost authority', async () => {
  const source = await readFile(WORKFLOW, 'utf8');
  const preview = await readFile(new URL('../.github/workflows/validate.yml', import.meta.url), 'utf8');
  assert.match(source, /^name: Article Publication Lifecycle$/m);
  assert.match(source, /^  push:\n    branches: \[main\]/m);
  assert.doesNotMatch(source, /^  pull_request(?:_target)?:|^  schedule:|pr-drafts|head.repo.full_name/m);
  assert.match(source, /github\.event_name == 'push' &&\n      github\.ref == 'refs\/heads\/main' &&\n      github\.event\.forced == false &&\n      github\.event\.deleted == false/);
  assert.match(source, /OX0_ARTICLE_PREVIOUS_SHA: \$\{\{ github.event.before \}\}/);
  assert.match(source, /group: ox0-blog-ghost-control/);
  assert.match(source, /cancel-in-progress: false/);
  assert.match(preview, /npm run preview:articles/);
  assert.doesNotMatch(preview, /environment: ox0-blog|GHOST_ADMIN_API_KEY/);
});

test('main publication requires a reviewed PR merge, selects affected Articles or all Articles after trusted host changes, and proves source stability', async () => {
  const source = await readFile(WORKFLOW, 'utf8');
  assert.ok(source.includes('Prove source is a reviewed PR merge to main'));
  assert.ok(source.includes('commits/$SOURCE_SHA/pulls'));
  assert.ok(source.includes('pr.get("merge_commit_sha") == sha'));
  assert.ok(source.includes('/usr/bin/python3 -I scripts/discover-article-publication.py "$BEFORE_SHA" "$SOURCE_SHA" > "$output"'));
  assert.ok(source.indexOf('- name: Verify exact merged source') < source.indexOf('- name: Discover Articles affected by this main push'));
  assert.ok(source.indexOf('- name: Discover Articles affected by this main push') < source.indexOf('- name: Preflight every selected production transition'));
  assert.ok(source.includes('git merge-base --is-ancestor "$SOURCE_SHA" "$CURRENT_MAIN_SHA"'));
  assert.ok(source.includes('git diff --quiet "$SOURCE_SHA" "$CURRENT_MAIN_SHA" -- "$article_dir"'));
  assert.ok(source.includes('node scripts/main-push-article.mjs "$manifest" plan-publish'));
  assert.ok(source.includes('node scripts/main-push-article.mjs "$manifest" publish'));
  assert.ok(source.indexOf('- name: Preflight every selected production transition') < source.indexOf('- name: Publish exact merged Articles'));
  assert.ok(!source.includes('contents: write'));
});

test('profile refresh happens only after successful publication', async () => {
  const source = await readFile(WORKFLOW, 'utf8');
  assert.ok(source.includes('Trigger profile Publications refresh'));
  assert.ok(source.includes('PROFILE_REPO_DISPATCH_TOKEN'));
  assert.ok(source.includes('"event_type":"blog-publication"'));
  assert.ok(source.includes('repos/luceat-lux-vestra/luceat-lux-vestra/dispatches'));
  assert.ok(source.includes('Profile Publications refresh: hourly fallback (dispatch token not configured).'));
  assert.ok(source.includes('Profile Publications refresh: dispatch failed; hourly refresh remains the recovery path.'));
  assert.ok(source.includes('Profile Publications refresh: repository dispatch accepted.'));
  assert.ok(source.indexOf('Publish exact merged Articles') < source.indexOf('Trigger profile Publications refresh'));
});

test('profile dispatch payload stays inside the YAML run block', async () => {
  const source = await readFile(WORKFLOW, 'utf8');
  assert.ok(source.includes("python3 -c 'import json, pathlib, sys;"));
  assert.ok(!source.includes("\nimport json, pathlib, sys\n"));
  assert.ok(!source.includes("\nPY\n"));
});

// Execute the actual workflow discovery shell in an isolated Git repository.
// No Ghost credentials, runner dispatch, or production operation is involved.
const DISCOVERY_HELPER = fileURLToPath(new URL('../scripts/discover-article-publication.py', import.meta.url));
function fixtureGit(cwd,...args){return execFileSync('/usr/bin/git',['-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','core.quotePath=true','-c','core.hooksPath=/dev/null',...args],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim()}
async function discoveryFixture(run){
 const root=await mkdtemp(path.join(tmpdir(),'ox0-discovery-'));
 try{
  fixtureGit(root,'init','-q','-b','main');
  await mkdir(path.join(root,'scripts'));try{await cp(DISCOVERY_HELPER,path.join(root,'scripts','discover-article-publication.py'))}catch(error){if(error.code!=='ENOENT')throw error;}
  const put=async(ref,value='fixture')=>{const file=path.join(root,ref);await mkdir(path.dirname(file),{recursive:true});await writeFile(file,value)};
  const commit=()=>{fixtureGit(root,'add','.');fixtureGit(root,'commit','-qm','fixture');return fixtureGit(root,'rev-parse','HEAD')};
  const workflow=await readFile(WORKFLOW,'utf8');const section=workflow.split('      - name: Discover Articles affected by this main push\n')[1].split('\n      - name: Set up')[0].split('        run: |\n')[1];
  const shell=section.split('\n').map(line=>line.slice(10)).join('\n');
  async function discover(before,after){
   const temp=await mkdtemp(path.join(tmpdir(),'ox0-discovery-output-'));
   try{
    const result=spawnSync('bash',['-c',shell],{cwd:root,env:{...process.env,BEFORE_SHA:before,SOURCE_SHA:after,RUNNER_TEMP:temp,GITHUB_OUTPUT:path.join(temp,'output')},encoding:'utf8'});
    const file=async name=>{try{return await readFile(path.join(temp,name),'utf8')}catch(error){if(error.code==='ENOENT')return null;throw error}};
    return {status:result.status,manifests:await file('publish-article-manifests.txt'),output:await file('output'),stderr:result.stderr};
   }finally{await rm(temp,{recursive:true,force:true})}
  }
  await run({root,put,commit,discover});
 }finally{await rm(root,{recursive:true,force:true})}
}

function assertDiscovery(result,expected){assert.equal(result.status,0,result.stderr);assert.deepEqual(result.manifests?.split('\n').filter(Boolean),expected);assert.equal(result.output,`has_articles=${expected.length>0}\n`)}
test('actual posts-only discovery handles NUL-safe Unicode, nested grouping, renames, deletion and deduplication',async()=>{
 await discoveryFixture(async({root,put,commit,discover})=>{
  const direct='posts/한글 공간',grouped='posts/category/example',ascii='posts/safe';
  for(const dir of [direct,grouped,ascii]){await put(dir+'/article.json','{}');await put(dir+'/body.md');}
  await put('host/runtime.mjs');const before=commit();
  await put(direct+'/body.md','changed');await put(direct+'/other.md');await put(grouped+'/body.md','changed');const after=commit();
  assertDiscovery(await discover(before,after),[grouped+'/article.json',direct+'/article.json']);
  await rename(path.join(root,direct,'other.md'),path.join(root,grouped,'moved.md'));const moved=commit();
  assertDiscovery(await discover(after,moved),[grouped+'/article.json',direct+'/article.json']);
  await rename(path.join(root,grouped),path.join(root,'posts','category','renamed'));
  await rm(path.join(root,ascii),{recursive:true});const renamed=commit();
  assertDiscovery(await discover(moved,renamed),['posts/category/renamed/article.json']);
  await put('posts/unrelated notes/note.txt');const notes=commit();assertDiscovery(await discover(renamed,notes),[]);
 });
});

test('actual host-wide discovery includes grouped and Unicode current manifests, excludes removed bundles',async()=>{
 await discoveryFixture(async({root,put,commit,discover})=>{
  const grouped='posts/category/example/article.json',unicode='posts/한글 공간/article.json';
  for(const ref of [grouped,unicode,'posts/deleted/article.json'])await put(ref,'{}');
  await put('host/runtime.mjs');const before=commit();await rm(path.join(root,'posts/deleted'),{recursive:true});await put('host/runtime.mjs','changed');const after=commit();
  assertDiscovery(await discover(before,after),[grouped,unicode]);
 });
});

test('actual discovery fails closed on nonregular, control-character or overlapping manifest identity and invalid source SHA',async()=>{
 for(const unsafe of ['newline','symlink','overlap','uppercase']) await discoveryFixture(async({root,put,commit,discover})=>{
  await put('posts/safe/article.json','{}');await put('host/runtime.mjs');const before=commit();
  if(unsafe==='newline')await put('posts/bad\nname/article.json','{}');
  if(unsafe==='symlink'){await mkdir(path.join(root,'posts','alias'));await symlink('../safe/article.json',path.join(root,'posts','alias','article.json'));}
  if(unsafe==='overlap')await put('posts/safe/child/article.json','{}');
  if(unsafe==='uppercase')await put('posts/other/ARTICLE.JSON','{}');
  const after=commit();const result=await discover(before,after);assert.notEqual(result.status,0,unsafe);assert.equal(result.output,null);assert.equal(result.manifests,'');
 });
 await discoveryFixture(async({put,commit,discover})=>{await put('posts/safe/article.json','{}');const before=commit();const result=await discover(before,'0'.repeat(40));assert.notEqual(result.status,0);assert.equal(result.output,null);});
});

test('discovery helper has a stdout-only interface and refuses a caller-selected output path', async () => {
  await discoveryFixture(async ({ root, put, commit }) => {
    await put('posts/safe/article.json', '{}');
    const before = commit();
    await put('posts/safe/body.md', 'changed');
    const after = commit();
    const marker = path.join(root, 'unrelated.txt');
    await writeFile(marker, 'unchanged');
    const args = ['-I', 'scripts/discover-article-publication.py', before, after];
    const rejected = spawnSync('/usr/bin/python3', [...args, marker], { cwd: root, encoding: 'utf8' });
    assert.notEqual(rejected.status, 0);
    assert.equal(rejected.stdout, '');
    assert.equal(await readFile(marker, 'utf8'), 'unchanged');
    const accepted = spawnSync('/usr/bin/python3', args, { cwd: root, encoding: 'utf8' });
    assert.equal(accepted.status, 0, accepted.stderr);
    assert.equal(accepted.stdout, 'posts/safe/article.json\n');
    const invalid = spawnSync('/usr/bin/python3', [...args.slice(0, 2), '--help', after], { cwd: root, encoding: 'utf8' });
    assert.notEqual(invalid.status, 0);
    assert.equal(invalid.stdout, '');
  });
});
