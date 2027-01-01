import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {validatePublicBindings} from '../src/published-workflow.mjs';

const root = process.cwd();
const base = 'f45a3ab76716ac1281a71819d5d985ff75078171';
const receiptDigest = '9df927ff4b311452942bf6812894dc65fb86b9e9dac8cc11009de5e149be2e4f';
const git = (cwd, ...args) => execFileSync('/usr/bin/git', [
  '-C', cwd, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
  '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgSign=false', ...args
], {stdio: ['ignore', 'pipe', 'pipe']});
const sha256 = value => createHash('sha256').update(value).digest('hex');
const historical = () => JSON.parse(git(root, 'show', `${base}:published-bindings.json`));
const current = async () => JSON.parse(await readFile(path.join(root, 'published-bindings.json')));

test('ten independently read-back public identities append without altering earlier bindings', async () => {
  const previous = historical();
  const registry = await current();
  const recovered = registry.entries.slice(previous.entries.length, previous.entries.length + 10);
  assert.equal(previous.entries.length, 16);
  assert.deepEqual(registry.entries.slice(0, 16), previous.entries);
  assert.equal(recovered.length, 10);
  assert.equal(sha256(JSON.stringify(recovered)), receiptDigest);
  assert.equal(validatePublicBindings(registry).size, registry.entries.length);
  assert.equal(new Set(registry.entries.map(row => row.publicUrl)).size, registry.entries.length);
  for (const row of recovered) {
    const manifest = JSON.parse(await readFile(path.join(root, 'posts', row.articleId, 'article.json')));
    const variant = manifest.variants.find(item => item.variantId === row.variantId);
    assert.equal(manifest.articleId, row.articleId);
    assert.equal(variant.locale, row.locale);
    assert.equal(row.publicUrl, `https://blog.ox0.uk/${variant.slug}/`);
  }
  assert.throws(() => validatePublicBindings({...registry, entries: [...registry.entries, recovered[0]]}), /duplicate/);
});

test('binding-only source change deterministically selects no publications on repeat discovery', async () => {
  const scratch = await mkdtemp(path.join(tmpdir(), 'ox0-binding-inventory-'));
  const repo = path.join(scratch, 'repo');
  try {
    // Use a credential-free isolated test checkout at the exact pre-recovery source.
    git(scratch, 'clone', '--shared', '--no-checkout', root, repo);
    git(repo, 'remote', 'remove', 'origin');
    git(repo, 'checkout', '--detach', base);
    const registry = await current();
    const previous = historical();
    const recovered = registry.entries.slice(0, previous.entries.length + 10);
    await writeFile(path.join(repo, 'published-bindings.json'), `${JSON.stringify({version: 1, entries: recovered}, null, 2)}\n`);
    git(repo, 'add', 'published-bindings.json');
    git(repo, 'commit', '-qm', 'fixture: append verified public bindings only');
    const head = git(repo, 'rev-parse', 'HEAD').toString().trim();
    const discover = () => execFileSync('/usr/bin/python3', ['-I', 'scripts/discover-article-publication.py', base, head], {
      cwd: repo, encoding: 'utf8', env: {PATH: '/usr/bin:/bin', LC_ALL: 'C'}
    });
    assert.equal(discover(), '');
    assert.equal(discover(), '');
    assert.equal(git(repo, 'status', '--porcelain').toString(), '');
  } finally {
    await rm(scratch, {recursive: true, force: true});
  }
});
