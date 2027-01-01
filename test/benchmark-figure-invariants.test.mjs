import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(new URL('./helpers/benchmark-figure-invariants.py', import.meta.url));

for (const mode of ['normal', 'optimized']) {
  test(`benchmark figure invariants and exact published SVGs: ${mode}`, () => {
    const flags = mode === 'optimized' ? ['-O'] : [];
    const result = spawnSync('/usr/bin/python3', ['-I', '-B', ...flags, helper], { encoding: 'utf8' });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });
}
