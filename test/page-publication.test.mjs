import test from 'node:test';
import assert from 'node:assert/strict';
import { adoptPagePublication, evaluatePageBundle, loadPageBundle, planPagePublication, synchronizePagePublication } from '../src/page-publication.mjs';

class FakePageClient {
  constructor(pages = []) {
    this.pages = new Map(pages.map((page) => [page.id, structuredClone(page)]));
    this.next = 1;
    this.mutations = [];
  }
  tagNames(page) { return (page.tags ?? []).map((tag) => typeof tag === 'string' ? tag : tag.name); }
  async getPagesBySourceTag(tag) {
    return [...this.pages.values()].filter((page) => this.tagNames(page).includes(tag));
  }
  async getPostBySlug() { return null; }
  async getPageBySlug(slug) {
    return [...this.pages.values()].find((page) => page.slug === slug) ?? null;
  }
  async getPageById(id) { return this.pages.get(id) ?? null; }
  async createPage(payload) {
    this.mutations.push(['create', payload.slug]);
    const page = { ...structuredClone(payload), id: `page-${this.next++}`, tags: payload.tags.map((name) => ({ name })), updated_at: '2026-01-01T00:00:00.000Z' };
    this.pages.set(page.id, page);
    return page;
  }
  async updatePage(id, payload) {
    this.mutations.push(['update', id]);
    const page = { ...this.pages.get(id), ...structuredClone(payload), id, tags: payload.tags.map((name) => ({ name })), updated_at: '2026-01-02T00:00:00.000Z' };
    this.pages.set(id, page);
    return page;
  }
  async updatePageMetadata(id, payload) {
    this.mutations.push(['stamp', id]);
    const page = { ...this.pages.get(id), ...structuredClone(payload), id, tags: payload.tags.map((name) => ({ name })), updated_at: '2026-01-03T00:00:00.000Z' };
    this.pages.set(id, page);
    return page;
  }
}

const manifestPath = 'pages/projects/page.json';

test('Projects Page bundle evaluates READY and SYNCED', async () => {
  const page = await loadPageBundle({ manifestPath });
  const evaluation = evaluatePageBundle(page);
  assert.equal(evaluation.translation.state, 'SYNCED');
  assert.equal(evaluation.readiness.state, 'READY');
});

test('Page publish creates both managed Ghost Pages with page identity', async () => {
  const client = new FakePageClient();
  const plan = await planPagePublication({ manifestPath, action: 'publish', client });
  assert.deepEqual(plan.variants.map((variant) => variant.ghost.operation), ['create', 'create']);
  const result = await synchronizePagePublication({ manifestPath, action: 'publish', client });
  assert.equal(result.status, 'PUBLISHED');
  assert.deepEqual(result.variants.map((variant) => variant.slug), ['projects-ko', 'projects']);
  for (const page of client.pages.values()) {
    assert.equal('page' in page, false);
    assert.equal(page.status, 'published');
    assert.ok(client.tagNames(page).some((tag) => tag.startsWith('#ox0-page-')));
    assert.ok(client.tagNames(page).some((tag) => tag.startsWith('#ox0-sync:')));
  }
  const again = await synchronizePagePublication({ manifestPath, action: 'publish', client });
  assert.equal(again.status, 'PUBLISHED');
});

test('Page publish refuses unmanaged slug occupation before mutation', async () => {
  const client = new FakePageClient([{
    id: 'existing', slug: 'projects', title: 'Projects', status: 'published',
    lexical: '{}', custom_excerpt: null, feature_image: null, feature_image_alt: null,
    featured: false, visibility: 'public', canonical_url: null,
    updated_at: '2026-01-01T00:00:00.000Z', tags: []
  }]);
  await assert.rejects(
    synchronizePagePublication({ manifestPath, action: 'publish', client }),
    /already occupied by a page/
  );
  assert.deepEqual(client.mutations, []);
});

test('explicit adoption stamps existing English page and publishes Korean sibling', async () => {
  const client = new FakePageClient([{
    id: 'ghost-projects', slug: 'projects', title: 'Old Projects', status: 'published',
    lexical: '{}', custom_excerpt: null, feature_image: null, feature_image_alt: null,
    featured: false, visibility: 'public', canonical_url: null,
    updated_at: '2026-01-01T00:00:00.000Z', tags: []
  }]);
  const result = await adoptPagePublication({
    manifestPath,
    locale: 'en',
    ghostPageId: 'ghost-projects',
    expectedUpdatedAt: '2026-01-01T00:00:00.000Z',
    ghostSlug: 'projects',
    client
  });
  assert.equal(result.status, 'ADOPTED');
  assert.equal(result.adoption.beforeUpdatedAt, '2026-01-01T00:00:00.000Z');
  assert.ok(result.adoption.afterUpdatedAt);
  assert.deepEqual(result.variants.map((variant) => [variant.slug, variant.status]), [
    ['projects-ko', 'published'],
    ['projects', 'published']
  ]);
  assert.ok(client.tagNames(client.pages.get('ghost-projects')).some((tag) => tag.startsWith('#ox0-page-')));
});

test('adoption refuses stale updated_at and slug inference', async () => {
  const client = new FakePageClient([{
    id: 'ghost-projects', slug: 'projects', title: 'Old', status: 'published',
    lexical: '{}', tags: [], updated_at: '2026-01-02T00:00:00.000Z'
  }]);
  await assert.rejects(adoptPagePublication({
    manifestPath, locale: 'en', ghostPageId: 'ghost-projects',
    expectedUpdatedAt: '2026-01-01T00:00:00.000Z', ghostSlug: 'projects', client
  }), /updated_at mismatch/);
  await assert.rejects(adoptPagePublication({
    manifestPath, locale: 'en', ghostPageId: '', expectedUpdatedAt: 'x', ghostSlug: 'projects', client
  }), /exact Ghost page ID/);
  assert.deepEqual(client.mutations, []);
});

test('Page mutation failure attaches fresh per-locale recovery', async () => {
  class FailingStampClient extends FakePageClient {
    async updatePageMetadata(id, payload) {
      this.stamps = (this.stamps ?? 0) + 1;
      if (this.stamps === 2) throw new Error('stamp failed');
      return super.updatePageMetadata(id, payload);
    }
  }
  const client = new FailingStampClient();
  await assert.rejects(
    synchronizePagePublication({ manifestPath, action: 'publish', client }),
    (error) => {
      assert.equal(error.name, 'PagePublicationError');
      assert.equal(error.stage, 'GHOST_MUTATION');
      assert.deepEqual(error.recovery.map((entry) => [entry.locale, entry.state.state]), [
        ['ko-KR', 'PUBLISHED_CURRENT'],
        ['en', 'RECONCILIATION_REQUIRED']
      ]);
      assert.ok(error.recovery[1].pageId);
      return true;
    }
  );
});
