import test from 'node:test';
import assert from 'node:assert/strict';
import { pageIdentityTag, pageProjectionIdentityTags } from '../src/projection-identity.mjs';
import { normalizeProjectionIdentityTags } from '../src/projection-managed-state.mjs';

test('Page identity is distinct from Article identity and normalized in order', () => {
  const tags = pageProjectionIdentityTags({ pageId: 'projects', variantId: 'projects-en', locale: 'en' });
  assert.match(tags[0], /^#ox0-page-[0-9a-f]{64}$/);
  assert.equal(tags[0], pageIdentityTag('projects'));
  assert.deepEqual(normalizeProjectionIdentityTags([...tags].reverse()), tags);
  assert.throws(() => normalizeProjectionIdentityTags([...tags, '#ox0-article-' + 'a'.repeat(64)]), /both article and page/);
});
