import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';

const TARGET_FILES = [
  '../scripts/plan-article.mjs',
  '../scripts/sync-article.mjs',
  '../scripts/workflow-dispatch-article.mjs',
  '../scripts/verify-article-live-draft.mjs',
  '../src/article-evaluation.mjs',
  '../src/article-manifest.mjs',
  '../src/article-planning.mjs',
  '../src/article-publication.mjs',
  '../src/locale-projection.mjs',
  '../src/publisher.mjs',
  '../src/repository-validation.mjs'
];

const REMOVED_LEGACY_FILES = [
  '../.github/workflows/ghost-publish.yml',
  '../scripts/plan-post.mjs',
  '../scripts/publish-post.mjs',
  '../scripts/validate-post.mjs',
  '../scripts/verify-ghost-live.mjs',
  '../scripts/verify-body-image-live.mjs',
  '../src/bilingual.mjs',
  '../src/frontmatter.mjs',
  '../src/legacy-publisher.mjs',
  '../src/markdown-assets.mjs',
  '../src/markdown.mjs',
  '../src/post.mjs',
  '../src/validation.mjs',
  '../templates/technical-post.md'
];

const LEGACY_MARKERS = [
  ':::lang',
  'sourceTagForPath',
  'createLegacyInlineImageResolver',
  'planPostSynchronization',
  'synchronizePost',
  'validate:legacy',
  'dry-run:legacy',
  'verify:ghost-live:legacy'
];

async function source(ref) {
  return readFile(new URL(ref, import.meta.url), 'utf8');
}

test('Article runtime does not reintroduce removed one-file source mechanics', async () => {
  for (const ref of TARGET_FILES) {
    const text = await source(ref);
    for (const marker of LEGACY_MARKERS) {
      assert.equal(text.includes(marker), false, `${ref} must not contain removed marker ${marker}`);
    }
  }
});

test('removed one-file runtime and source files stay absent', async () => {
  for (const ref of REMOVED_LEGACY_FILES) {
    await assert.rejects(
      access(new URL(ref, import.meta.url)),
      (error) => error?.code === 'ENOENT',
      `${ref} must remain absent`
    );
  }
});

test('package scripts preserve validation, credential-free Article preview and the independent Page commands, not retired Article commands', async () => {
  const pkg = JSON.parse(await source('../package.json'));
  assert.deepEqual(pkg.scripts, {
    test: 'node --test',
    validate: 'node scripts/validate-repository.mjs',
    'validate:articles': 'node scripts/validate-articles.mjs',
    'preview:articles': 'node scripts/build-article-preview.mjs',
    'adopt:page': 'node scripts/adopt-page.mjs',
    'dry-run:page': 'node scripts/plan-page.mjs',
    'sync:page': 'node scripts/sync-page.mjs',
    'validate:pages': 'node scripts/validate-pages.mjs'
  });
});

test('retired direct Ghost entrypoints remain inert compatibility notices', async () => {
  const notices = {
    'plan-article': 'Legacy Ghost tag planning retired; use the existing protected plan-publish workflow or PR HTML preview.',
    'sync-article': 'Direct Ghost mutation retired; use the existing exact-main publication workflow.',
    'verify-article-live-draft': 'Ghost draft verifier retired; PR HTML preview is the review surface.'
  };
  for (const [script, notice] of Object.entries(notices)) {
    // The exact three-line stub precludes imports, external calls, and hidden
    // side effects even if a subprocess would catch an error before exiting.
    const expected = "#!/usr/bin/env node\nprocess.stderr.write('" + notice +
      "\\n');\nprocess.exitCode = 1;\n";
    assert.equal(await source('../scripts/' + script + '.mjs'), expected);
  }
});

test('target manual workflow invokes only Article control surfaces', async () => {
  const workflow = await source('../.github/workflows/article-ghost.yml');
  assert.match(workflow, /workflow-dispatch-article\.mjs/);
  for (const marker of ['plan-post.mjs', 'publish-post.mjs', 'legacy']) {
    assert.equal(workflow.includes(marker), false, `target workflow must not invoke ${marker}`);
  }
});

test('manual publish refreshes profile only after the guarded publish succeeds', async () => {
  const workflow = await source('../.github/workflows/article-ghost.yml');
  assert.match(workflow, /name: Trigger profile Publications refresh/);
  assert.match(workflow, /if: inputs\.operation == 'publish'/);
  assert.match(workflow, /PROFILE_REPO_DISPATCH_TOKEN/);
  assert.match(workflow, /"event_type":"blog-publication"/);
  assert.match(workflow, /"trigger":"manual-publish"/);
  assert.match(workflow, /luceat-lux-vestra\/luceat-lux-vestra\/dispatches/);

  const executeIndex = workflow.indexOf('name: Execute guarded Article operation');
  const refreshIndex = workflow.indexOf('name: Trigger profile Publications refresh');
  assert.ok(executeIndex >= 0 && refreshIndex > executeIndex);
});
