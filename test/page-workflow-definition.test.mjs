import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const workflow = fileURLToPath(new URL('../.github/workflows/page-ghost.yml', import.meta.url));

test('Page Ghost workflow is dispatch-only exact-main with adoption inputs', async () => {
  const source = await readFile(workflow, 'utf8');
  assert.match(source, /^  workflow_dispatch:$/m);
  assert.doesNotMatch(source, /^  (push|pull_request|pull_request_target|schedule):/m);
  for (const expected of [
    'pages/.../page.json', 'plan-draft', 'plan-publish', 'adopt',
    'ghost_page_id', 'expected_updated_at', 'ghost_slug',
    'environment: ox0-blog', 'group: ox0-blog-ghost-control',
    'node scripts/workflow-dispatch-page.mjs',
    'npm run validate:pages -- --ready'
  ]) assert.ok(source.includes(expected), `missing ${expected}`);
  assert.doesNotMatch(source, /CodeQL|codeql/);
  assert.doesNotMatch(source, /contents: write/);
});
