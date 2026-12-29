import test from 'node:test';
import assert from 'node:assert/strict';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WORKFLOW = fileURLToPath(new URL('../.github/workflows/validate.yml', import.meta.url));
const HELPER = fileURLToPath(new URL('../scripts/discover-article-publication.py', import.meta.url));
const unicode = 'posts/한글 공간';
const grouped = 'posts/category/example';
const simple = 'posts/safe';
const manifests = [grouped, simple, unicode].map(dir => dir + '/article.json');

function git(root, ...args) {
  return execFileSync('/usr/bin/git', ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
    '-c', 'core.quotePath=true', '-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
}

async function fixture(run) {
  const root = await mkdtemp(path.join(tmpdir(), 'ox0-preview-selection-'));
  try {
    git(root, 'init', '-q', '-b', 'main');
    await mkdir(path.join(root, 'scripts'));
    await cp(HELPER, path.join(root, 'scripts/discover-article-publication.py'));
    const put = async (ref, value = 'fixture') => {
      const file = path.join(root, ref);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, value);
    };
    const commit = () => {
      git(root, 'add', '.');
      git(root, 'commit', '-qm', 'fixture');
      return git(root, 'rev-parse', 'HEAD');
    };
    for (const dir of [grouped, simple, unicode]) {
      await put(dir + '/article.json', '{}');
      await put(dir + '/body.md');
    }
    await put('assets/shared.png');
    await put('host/runtime.mjs');
    const start = commit();
    const workflow = await readFile(WORKFLOW, 'utf8');
    const section = workflow.split('      - name: Select affected Articles\n')[1]
      .split('\n      - name: Build exact-HEAD HTML preview')[0].split('        run: |\n')[1];
    const shell = section.split('\n').map(line => line.slice(10)).join('\n');
    const select = async (base, head) => {
      const scratch = await mkdtemp(path.join(tmpdir(), 'ox0-preview-output-'));
      try {
        const result = spawnSync('bash', ['-c', shell], {
          cwd: root, encoding: 'utf8',
          env: { ...process.env, BASE_SHA: base, EXPECTED_SHA: head, RUNNER_TEMP: scratch,
            MANIFEST_LIST: path.join(scratch, 'manifests'), GITHUB_OUTPUT: path.join(scratch, 'output') }
        });
        const file = async name => {
          try { return await readFile(path.join(scratch, name), 'utf8'); }
          catch (error) { if (error.code === 'ENOENT') return null; throw error; }
        };
        return { status: result.status, stderr: result.stderr,
          manifests: await file('manifests'), output: await file('output') };
      } finally { await rm(scratch, { recursive: true, force: true }); }
    };
    await run({ root, start, put, commit, select });
  } finally { await rm(root, { recursive: true, force: true }); }
}

function expectSelection(result, expected) {
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.manifests?.split('\n').filter(Boolean), expected);
  assert.equal(result.output, `has_articles=${expected.length > 0}\n`);
}

test('PR preview uses exact merge-base, selects Unicode/grouped owners, and includes both move endpoints', async () => {
  await fixture(async ({ root, start, put, commit, select }) => {
    // Base advances independently. The base-only asset change must not force
    // all previews when the selection is relative to the PR merge base.
    await put('assets/shared.png', 'base-only change');
    const base = commit();
    git(root, 'checkout', '-qb', 'candidate', start);
    await put(grouped + '/body.md', 'grouped change');
    await put(unicode + '/body.md', 'Unicode change');
    await put(unicode + '/extra.md');
    const head = commit();
    expectSelection(await select(base, head), [grouped + '/article.json', unicode + '/article.json']);
    await rename(path.join(root, unicode, 'extra.md'), path.join(root, simple, 'moved.md'));
    const moved = commit();
    expectSelection(await select(head, moved), [simple + '/article.json', unicode + '/article.json']);
    await rename(path.join(root, grouped), path.join(root, 'posts/category/renamed'));
    await rm(path.join(root, simple), { recursive: true });
    const renamed = commit();
    expectSelection(await select(moved, renamed), ['posts/category/renamed/article.json']);
    await put('posts/not-an-article/note.txt');
    const notes = commit();
    expectSelection(await select(renamed, notes), []);
  });
});

test('PR preview selects all recursive manifests for shared changes and both asset rename endpoints', async () => {
  await fixture(async ({ root, start, put, commit, select }) => {
    let previous = start;
    await put('host/runtime.mjs', 'deployment-only change');
    let current = commit();
    // The PR HTML compiler does not load the production host runtime.
    expectSelection(await select(previous, current), []);
    previous = current;
    for (const trigger of ['assets/shared.png', 'src/compiler/example.mjs', 'scripts/build-article-preview.mjs',
      'scripts/discover-article-publication.py', 'package.json', 'package-lock.json', '.github/workflows/validate.yml']) {
      // Do not corrupt the executable helper when simulating its own change.
      if (trigger === 'scripts/discover-article-publication.py') {
        await put(trigger, await readFile(path.join(root, trigger), 'utf8') + '\n# fixture selector edit\n');
      } else await put(trigger, `changed ${trigger}`);
      current = commit();
      expectSelection(await select(previous, current), manifests);
      previous = current;
    }
    await rename(path.join(root, 'assets/shared.png'), path.join(root, 'moved-outside-assets.png'));
    current = commit();
    expectSelection(await select(previous, current), manifests);
  });
});

test('PR preview requires exact HEAD and valid base, fails closed for unsafe manifests and allows no changes', async () => {
  await fixture(async ({ root, start, put, commit, select }) => {
    expectSelection(await select(start, start), []);
    await put(grouped + '/body.md', 'new');
    const head = commit();
    for (const [base, expectedHead] of [[start, start], ['0'.repeat(40), head]]) {
      const result = await select(base, expectedHead);
      assert.notEqual(result.status, 0);
      assert.equal(result.output, null);
    }
    await put('posts/bad\nname/article.json', '{}');
    const unsafe = commit();
    const rejected = await select(head, unsafe);
    assert.notEqual(rejected.status, 0);
    assert.equal(rejected.output, null);
    assert.equal(rejected.manifests, '');
  });
});

test('selected real moved Articles pass through the actual manifest-list HTML preview CLI', async () => {
  const repository = fileURLToPath(new URL('../', import.meta.url));
  const cli = path.join(repository, 'scripts/build-article-preview.mjs');
  await fixture(async ({ root, commit, select }) => {
    await rm(path.join(root, 'posts'), { recursive: true });
    await mkdir(path.join(root, 'posts/category'), { recursive: true });
    const originals = ['request-scope-bean-context-boundary', 'github-actions-ci-optimization-measure-what-matters'];
    for (const article of originals) {
      await cp(path.join(repository, 'posts', article), path.join(root, 'posts', article), { recursive: true });
    }
    const before = commit();
    const destinations = [grouped, unicode];
    for (const [index, article] of originals.entries()) {
      await rename(path.join(root, 'posts', article), path.join(root, destinations[index]));
    }
    const head = commit();
    const selected = await select(before, head);
    expectSelection(selected, destinations.map(dir => dir + '/article.json'));
    const scratch = await mkdtemp(path.join(tmpdir(), 'ox0-real-preview-'));
    try {
      const list = path.join(scratch, 'manifests');
      const html = path.join(scratch, 'article-preview.html');
      await writeFile(list, selected.manifests);
      const result = spawnSync(process.execPath, [cli, '--output', html, '--resource-base-url',
        `https://raw.githubusercontent.com/fixture/blog/${head}/`, '--source-revision', head,
        '--manifest-list', list], { cwd: root, encoding: 'utf8' });
      assert.equal(result.status, 0, result.stderr);
      const summary = JSON.parse(result.stdout);
      assert.equal(summary.sourceRevision, head);
      assert.deepEqual(summary.articles.map(article => article.articleId), originals);
      assert.deepEqual(summary.articles.map(article => article.manifest), destinations.map(dir => dir + '/article.json'));
      assert(summary.articles.every(article => article.locales.length === 2 &&
        article.locales.includes('ko-KR') && article.locales.includes('en')));
      const rendered = await readFile(html, 'utf8');
      assert(rendered.includes(head) && originals.every(article => rendered.includes(article)));
      assert(rendered.includes('Content-Security-Policy'));
    } finally { await rm(scratch, { recursive: true, force: true }); }
  });
});

test('Article discovery accepts exact commit SHA inputs only and rejects option-like arguments', async () => {
  await fixture(async ({ root, start, put, commit }) => {
    await put(grouped + '/body.md', 'candidate change');
    const head = commit();
    // An annotated tag has its own 40-hex object ID, but the supplied base
    // must be the exact commit ID, not an alias that peels to a commit.
    git(root, 'tag', '-a', '--no-sign', '-m', 'fixture', 'historical-tag', start);
    const tagObject = git(root, 'rev-parse', 'refs/tags/historical-tag');
    assert.notEqual(tagObject, start);
    const run = (...args) => spawnSync('/usr/bin/python3', ['-I', 'scripts/discover-article-publication.py', ...args], {
      cwd: root, encoding: 'utf8'
    });
    const aliases = [];
    for (const mode of [[], ['--preview']]) {
      const valid = run(...mode, start, head);
      assert.equal(valid.status, 0, valid.stderr);
      assert.equal(valid.stdout, grouped + '/article.json\n');
      for (const invalid of ['--help', '--no-index', '--output=fixture', 'HEAD', '0'.repeat(40), start + '\n']) {
        for (const args of [[invalid, head], [start, invalid]]) {
          const result = run(...mode, ...args);
          assert.notEqual(result.status, 0, invalid);
          assert.equal(result.stdout, '');
        }
      }
      aliases.push(run(...mode, tagObject, head));
    }
    assert(aliases.every(alias => alias.status !== 0 && alias.stdout === ''),
      'an annotated tag object is not the exact base commit: ' + JSON.stringify(aliases.map(alias => alias.status)));
  });
});
