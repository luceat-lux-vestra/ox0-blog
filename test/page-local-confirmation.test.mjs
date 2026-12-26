import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertLocalPageConfirmation } from '../src/page-local-confirmation.mjs';

test('local Page confirmation binds manifest to exact HEAD and clean tree', async () => {
  assert.throws(() => assertLocalPageConfirmation({
    operation: 'publish',
    manifestRef: 'pages/projects/page.json',
    confirmation: 'publish:pages/projects/page.json@' + '0'.repeat(40)
  }), /exact HEAD SHA/);
  assert.throws(() => assertLocalPageConfirmation({
    operation: 'adopt',
    manifestRef: 'pages/projects/page.json',
    confirmation: 'adopt:pages/projects/page.json'
  }), /exact HEAD SHA/);
  for (const script of ['sync-page.mjs', 'adopt-page.mjs']) {
    const source = await readFile(new URL(`../scripts/${script}`, import.meta.url), 'utf8');
    assert.match(source, /assertLocalPageConfirmation/);
    assert.doesNotMatch(source, /CONFIRMATION !== `(?:publish|adopt):\$\{manifestRef\}`/);
    assert.doesNotMatch(source, /OX0_PAGE_PUBLISH_CONFIRMATION/);
  }
});
