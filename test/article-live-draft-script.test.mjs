import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
test('retired Ghost entrypoint never performs live operations', () => {
  const script=fileURLToPath(new URL('../scripts/verify-article-live-draft.mjs',import.meta.url));
  const r=spawnSync(process.execPath,[script,'posts/test/article.json','publish'],{
    env:{...process.env,GHOST_ADMIN_URL:'https://invalid.example',GHOST_ADMIN_API_KEY:'fixture'},encoding:'utf8',timeout:3000
  });
  assert.equal(r.status,1);
  assert.match(r.stderr,/retired/);
  assert.doesNotMatch(r.stderr,/fetch|invalid[.]example/);
});
