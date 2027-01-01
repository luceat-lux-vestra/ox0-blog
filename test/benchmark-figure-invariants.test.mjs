import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(new URL('./helpers/benchmark-figure-invariants.py', import.meta.url));
const root = fileURLToPath(new URL('..', import.meta.url));
const historicalSource = execFileSync('/usr/bin/git', [
  '-C', root, 'show',
  'f45a3ab76716ac1281a71819d5d985ff75078171:assets/articles/muse-glimmer-1-5-30b-livecodebench-pilot/generate-benchmark-figures.py'
], {
  env: { PATH: '/usr/bin:/bin', LC_ALL: 'C', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_NO_REPLACE_OBJECTS: '1' }
});

for (const mode of ['normal', 'optimized']) {
  test(`benchmark figure invariants and byte-identical reference SVGs: ${mode}`, () => {
    const flags = mode === 'optimized' ? ['-O'] : [];
    const result = spawnSync('/usr/bin/python3', ['-I', '-B', ...flags, helper], {
      encoding: 'utf8', input: historicalSource
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
}
