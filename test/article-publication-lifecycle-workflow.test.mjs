import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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
  assert.ok(source.includes('git diff --quiet "$BEFORE_SHA" "$SOURCE_SHA" -- host/'));
  assert.ok(source.includes('git diff --name-only --find-renames "$BEFORE_SHA" "$SOURCE_SHA" -- posts/'));
  assert.ok(source.includes('find posts -mindepth 2 -maxdepth 2 -type f -name article.json -print'));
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
