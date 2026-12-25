import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  ARTICLE_PUBLICATION_AUTHORIZATION_VERSION,
  ArticlePublicationError,
  synchronizeArticlePublication
} from '../src/article-publication.mjs';
import { htmlFromSingleCardLexical, createHtmlCardLexical } from '../src/lexical.mjs';
import { planArticleProjection, prepareArticlePublicationOperation } from '../src/article-planning.mjs';
import {
  acceptArticleSemanticReview,
  acceptArticleTranslationReview,
  requestArticleSemanticReview
} from '../src/article-review-operations.mjs';
import { evaluateArticleBundle } from '../src/article-evaluation.mjs';
import { loadArticleManifest } from '../src/article-manifest.mjs';
import { MarkedCompiler } from '../src/compiler/marked-compiler.mjs';
import { withProjectPublicationSiteOrigin, withProjectResourceResolver } from '../src/project-context.mjs';
import { writePassingClaimProof } from './helpers/claim-proof-fixture.mjs';
import { ARTICLE_READINESS_REVIEW_CONTRACT_VERSION } from '../src/article-readiness.mjs';
import { TRANSLATION_REVIEW_CONTRACT_VERSION } from '../src/translation-checkpoint.mjs';

class FakeGhostClient {
  constructor({
    failSlug = null,
    failStampSlug = null,
    injectOwnerAtIdentityRead = null,
    log = []
  } = {}) {
    this.posts = new Map();
    this.failSlug = failSlug;
    this.failStampSlug = failStampSlug;
    this.injectOwnerAtIdentityRead = injectOwnerAtIdentityRead;
    this.log = log;
    this.identityReads = 0;
    this.sequence = 0;
  }
  names(post) {
    return (post?.tags ?? []).map((tag) => typeof tag === 'string' ? tag : tag?.name).filter(Boolean);
  }
  async getPostsBySourceTag(tag) {
    this.log.push(['ghost-read-identity', tag]);
    this.identityReads += 1;
    if (this.injectOwnerAtIdentityRead === this.identityReads) {
      const id = `injected-${this.identityReads}`;
      this.posts.set(id, {
        id,
        title: 'external', slug: `external-${this.identityReads}`, lexical: null,
        custom_excerpt: null, feature_image: null, feature_image_alt: null,
        featured: false, visibility: 'public', status: 'draft', canonical_url: null,
        updated_at: `2026-01-01T00:00:${String(this.identityReads).padStart(2, '0')}.000Z`,
        tags: [{ name: tag }]
      });
    }
    return [...this.posts.values()].filter((post) => this.names(post).includes(tag));
  }
  async getPostBySlug(slug) {
    this.log.push(['ghost-read-slug', slug]);
    return [...this.posts.values()].find((post) => post.slug === slug) ?? null;
  }
  async getPageBySlug(slug) {
    this.log.push(['ghost-read-page', slug]);
    return null;
  }
  async createPost(payload) {
    this.log.push(['ghost-create', payload.slug]);
    if (payload.slug === this.failSlug) throw new Error(`injected create failure: ${payload.slug}`);
    this.sequence += 1;
    const id = `post-${this.sequence}`;
    const post = {
      ...structuredClone(payload),
      id,
      tags: payload.tags.map((name) => ({ name })),
      updated_at: `2026-01-02T00:00:${String(this.sequence).padStart(2, '0')}.000Z`
    };
    this.posts.set(id, post);
    return post;
  }
  async updatePost(id, payload) {
    this.log.push(['ghost-update', id]);
    const current = this.posts.get(id);
    const post = {
      ...current,
      ...structuredClone(payload),
      id,
      tags: payload.tags ? payload.tags.map((name) => ({ name })) : current.tags,
      updated_at: `2026-01-03T00:00:${String(++this.sequence).padStart(2, '0')}.000Z`
    };
    this.posts.set(id, post);
    return post;
  }
  async getPostById(id) {
    this.log.push(['ghost-read-id', id]);
    return this.posts.get(id) ?? null;
  }
  async updatePostMetadata(id, payload) {
    this.log.push(['ghost-stamp', id]);
    const current = this.posts.get(id);
    if (current?.slug === this.failStampSlug) {
      throw new Error(`injected metadata stamp failure: ${current.slug}`);
    }
    const post = {
      ...current,
      ...structuredClone(payload),
      id,
      tags: payload.tags.map((name) => ({ name })),
      updated_at: `2026-01-04T00:00:${String(++this.sequence).padStart(2, '0')}.000Z`
    };
    this.posts.set(id, post);
    return post;
  }
  async uploadImageBytes() { throw new Error('feature image not expected in this fixture'); }
  async uploadImage() { throw new Error('feature image not expected in this fixture'); }
}

class FakeAssetPublisher {
  constructor(log = [], afterPublish = null) { this.log = log; this.afterPublish = afterPublish; }
  async planAsset(asset) {
    this.log.push(['asset-plan', asset.ref]);
    return {
      action: 'publish',
      url: `https://assets.example/${asset.fingerprint.slice('sha256:'.length)}/${asset.filename}`,
      ref: asset.ref,
      fingerprint: asset.fingerprint
    };
  }
  async publishAsset(asset, bytes, plan) {
    this.log.push(['asset-publish', asset.ref, Buffer.from(bytes).toString('utf8')]);
    if (this.afterPublish) await this.afterPublish(asset, bytes, plan);
    return { url: plan.url };
  }
}

function publication() {
  return {
    tags: [], featureImage: null, featureImageAlt: null,
    featured: false, visibility: 'public', canonicalUrl: null
  };
}

async function fixture({ englishLocalAsset = false, englishRemoteAsset = false } = {}) {
  const repoRoot = await mkdtemp(path.join(os.tmpdir(), 'ox0-article-publish-'));
  const articleDir = path.join(repoRoot, 'posts', 'article');
  const assetDir = path.join(repoRoot, 'assets', 'article');
  const koPath = path.join(articleDir, 'ko-KR.md');
  const enPath = path.join(articleDir, 'en.md');
  await mkdir(articleDir, { recursive: true });
  await mkdir(assetDir, { recursive: true });
  await writeFile(koPath, '# 본문\n', 'utf8');
  let enBody = '# Body\n';
  if (englishLocalAsset) enBody += '\n![diagram](../../assets/article/diagram.png)\n';
  if (englishRemoteAsset) enBody += '\n![remote](https://cdn.example/content/diagram.png)\n';
  await writeFile(enPath, enBody, 'utf8');
  if (englishLocalAsset) await writeFile(path.join(assetDir, 'diagram.png'), 'diagram-v1');
  const manifestPath = path.join(articleDir, 'article.json');
  await writeFile(manifestPath, `${JSON.stringify({
    version: 1,
    articleId: 'article-1',
    requiredLocales: ['ko-KR', 'en'],
    variants: [
      {
        variantId: 'variant-ko', locale: 'ko-KR', source: 'ko-KR.md',
        title: '제목', excerpt: '요약', slug: 'article-ko', publication: publication()
      },
      {
        variantId: 'variant-en', locale: 'en', source: 'en.md',
        title: 'Title', excerpt: 'Summary', slug: 'article-en', publication: publication()
      }
    ],
    translationCheckpoint: null,
    readiness: { epoch: 0, checkpoint: null, invalidations: [] }
  }, null, 2)}\n`, 'utf8');
  return { repoRoot, articleDir, manifestPath, koPath, enPath };
}

async function evaluation(value) {
  const loaded = await loadArticleManifest(value);
  return evaluateArticleBundle({
    bundle: loaded.bundle,
    compiler: new MarkedCompiler(),
    repoRoot: value.repoRoot,
    publicationByLocale: loaded.publicationByLocale
  });
}

async function makeReady(value) {
  const current = await evaluation(value);
  const translation = await acceptArticleTranslationReview({
    ...value,
    review: {
      result: 'PASS', kind: 'agent', contractVersion: TRANSLATION_REVIEW_CONTRACT_VERSION,
      reviewedFingerprints: current.currentTranslationFingerprints
    }
  });
  await writeFile(value.manifestPath, translation.manifestText, 'utf8');
  const requested = await requestArticleSemanticReview({ ...value });
  const id = requested.bundle.readinessInvalidations[0].id;
  await writeFile(value.manifestPath, requested.manifestText, 'utf8');
  const before = await evaluation(value);
  const claimProof = await writePassingClaimProof(value);
  const accepted = await acceptArticleSemanticReview({
    ...value,
    review: {
      result: 'PASS', kind: 'agent', contractVersion: ARTICLE_READINESS_REVIEW_CONTRACT_VERSION,
      reviewedSourceFingerprint: before.articleSourceFingerprint,
      reviewedClaimProofFingerprint: claimProof.fingerprint,
      reviewedInvalidationIds: [id]
    }
  });
  await writeFile(value.manifestPath, accepted.manifestText, 'utf8');
}

function authorizationFromPlan(plan) {
  return {
    version: ARTICLE_PUBLICATION_AUTHORIZATION_VERSION,
    kind: 'explicit-production-publication',
    articleId: plan.articleId,
    sourceFingerprints: Object.fromEntries(plan.variants.map((variant) => [variant.locale, variant.sourceFingerprint]))
  };
}

test('Article draft mutation succeeds only after all locale preflight and fresh post-verification', async () => {
  const value = await fixture();
  const client = new FakeGhostClient();
  const result = await synchronizeArticlePublication({ ...value, action: 'draft', client });
  assert.equal(result.status, 'SUCCESS');
  assert.deepEqual(result.variants.map((entry) => [entry.locale, entry.state.state]), [
    ['ko-KR', 'DRAFT_CURRENT'],
    ['en', 'DRAFT_CURRENT']
  ]);
  assert.equal([...client.posts.values()].length, 2);
});

test('production publish requires control-owned explicit authorization before planning', async () => {
  const value = await fixture();
  await makeReady(value);
  const client = new FakeGhostClient();
  await assert.rejects(
    synchronizeArticlePublication({ ...value, action: 'publish', client }),
    /explicit task-scoped authorization/
  );
  assert.deepEqual(client.log, []);
});

test('plan-bound production authorization permits exact ready source publication', async () => {
  const value = await fixture();
  await makeReady(value);
  const client = new FakeGhostClient();
  const runtime = await prepareArticlePublicationOperation({ ...value, action: 'publish', client });
  const authorization = authorizationFromPlan(runtime.plan);
  const result = await synchronizeArticlePublication({
    ...value,
    action: 'publish',
    client,
    authorization
  });
  assert.equal(result.status, 'SUCCESS');
  assert.deepEqual(result.variants.map((entry) => entry.state.state), [
    'PUBLISHED_CURRENT', 'PUBLISHED_CURRENT'
  ]);
});

test('remote-resource policy evidence drift aborts before every Ghost mutation', async () => {
  const value = await fixture({ englishRemoteAsset: true });
  await makeReady(value);
  const client = new FakeGhostClient();
  const stablePolicy = () => ({ decision: 'ALLOW', evidence: 'trusted-static-v1' });
  const runtime = await prepareArticlePublicationOperation({
    ...value,
    action: 'publish',
    client,
    remoteResourcePolicy: stablePolicy
  });
  const authorization = authorizationFromPlan(runtime.plan);
  client.log.length = 0;

  let policyCalls = 0;
  await assert.rejects(
    synchronizeArticlePublication({
      ...value,
      action: 'publish',
      client,
      authorization,
      remoteResourcePolicy() {
        policyCalls += 1;
        return {
          decision: 'ALLOW',
          evidence: policyCalls === 1 ? 'trusted-static-v1' : 'trusted-static-v2'
        };
      }
    }),
    (error) => {
      assert.ok(error instanceof ArticlePublicationError);
      assert.equal(error.stage, 'SOURCE_REVALIDATION');
      assert.match(error.cause.message, /remote-resource approval/);
      return true;
    }
  );
  assert.equal(client.log.some(([kind]) => kind === 'ghost-create' || kind === 'ghost-update'), false);
});

test('body assets publish before the first Ghost mutation and use the planned exact bytes', async () => {
  const value = await fixture({ englishLocalAsset: true });
  const log = [];
  const client = new FakeGhostClient({ log });
  const assetPublisher = new FakeAssetPublisher(log);
  const result = await synchronizeArticlePublication({
    ...value,
    action: 'draft',
    client,
    assetPublisher
  });
  assert.equal(result.status, 'SUCCESS');
  const assetIndex = log.findIndex(([kind]) => kind === 'asset-publish');
  const ghostMutationIndex = log.findIndex(([kind]) => kind === 'ghost-create' || kind === 'ghost-update');
  assert.ok(assetIndex >= 0);
  assert.ok(ghostMutationIndex > assetIndex);
  assert.equal(log[assetIndex][2], 'diagram-v1');
});

test('source change after asset side effects aborts before every Ghost mutation', async () => {
  const value = await fixture({ englishLocalAsset: true });
  const log = [];
  const client = new FakeGhostClient({ log });
  const assetPublisher = new FakeAssetPublisher(log, async () => {
    await writeFile(value.enPath, '# Changed after asset publish\n', 'utf8');
  });

  await assert.rejects(
    synchronizeArticlePublication({
      ...value,
      action: 'draft',
      client,
      assetPublisher
    }),
    (error) => {
      assert.ok(error instanceof ArticlePublicationError);
      assert.equal(error.stage, 'SOURCE_REVALIDATION');
      assert.equal(error.publishedAssets.length, 1);
      return true;
    }
  );
  assert.equal(log.some(([kind]) => kind === 'ghost-create' || kind === 'ghost-update'), false);
});

test('Ghost ownership created after refreshed planning is rejected before the planned projection mutation', async () => {
  const value = await fixture();
  // Initial aggregate plan consumes four identity reads, refreshed source plan consumes
  // four more, and the first mutation checks its planned observation on read nine.
  const client = new FakeGhostClient({ injectOwnerAtIdentityRead: 9 });
  await assert.rejects(
    synchronizeArticlePublication({ ...value, action: 'draft', client }),
    (error) => {
      assert.ok(error instanceof ArticlePublicationError);
      assert.equal(error.stage, 'GHOST_MUTATION');
      assert.match(error.cause.message, /became owned after planning/);
      return true;
    }
  );
  assert.equal(client.log.some(([kind]) => kind === 'ghost-create'), false);
});

test('second locale create failure never returns aggregate success and recovers mixed actual states', async () => {
  const value = await fixture();
  const client = new FakeGhostClient({ failSlug: 'article-en' });
  await assert.rejects(
    synchronizeArticlePublication({ ...value, action: 'draft', client }),
    (error) => {
      assert.ok(error instanceof ArticlePublicationError);
      assert.equal(error.stage, 'GHOST_MUTATION');
      assert.deepEqual(error.recovery.map((entry) => [entry.locale, entry.state.state]), [
        ['ko-KR', 'DRAFT_CURRENT'],
        ['en', 'NOT_PROJECTED']
      ]);
      return true;
    }
  );
});

test('post created before second-locale sync-stamp failure is recovered as reconciliation-required, not NOT_PROJECTED', async () => {
  const value = await fixture();
  const client = new FakeGhostClient({ failStampSlug: 'article-en' });
  await assert.rejects(
    synchronizeArticlePublication({ ...value, action: 'draft', client }),
    (error) => {
      assert.ok(error instanceof ArticlePublicationError);
      assert.equal(error.stage, 'GHOST_MUTATION');
      assert.match(error.cause.message, /metadata stamp failure/);
      assert.deepEqual(error.recovery.map((entry) => [entry.locale, entry.state.state]), [
        ['ko-KR', 'DRAFT_CURRENT'],
        ['en', 'RECONCILIATION_REQUIRED']
      ]);
      assert.match(error.recovery[1].state.diagnostic, /not managed by ox0-blog/);
      return true;
    }
  );
  assert.equal([...client.posts.values()].some((post) => post.slug === 'article-en'), true);
});

class RootRelativeGhostClient extends FakeGhostClient {
  constructor({ alter = false, changeOrigin = false } = {}) {
    super();
    this.siteReads = 0;
    this.alter = alter;
    this.changeOrigin = changeOrigin;
  }
  async getPublicationSiteOrigin() {
    this.siteReads++;
    return this.changeOrigin && this.siteReads > 1 ? 'https://changed.example' : 'https://public.example';
  }
  async createPost(payload) {
    // Model the observed Ghost 6.45 root-relative href rewrite. If the
    // submitted document is already absolute, the rewrite is a no-op.
    const incoming = htmlFromSingleCardLexical(payload.lexical);
    const html = incoming.replace(/href="\/(article-(?:ko|en)\/[^"]*)"/g, 'href="https://public.example/$1"');
    const lexical = html === incoming && !this.alter
      ? payload.lexical
      : createHtmlCardLexical(this.alter ? html.replace('external.example', 'changed.example') : html);
    return super.createPost({ ...payload, lexical });
  }
}

async function managedLinksFixture() {
  const value = await fixture({ englishLocalAsset: true });
  await writeFile(value.koPath, '# 본문\n\n[이전](/article-ko/?a=1&b=2#anchor)\n');
  await writeFile(value.enPath, '# Body\n\n[Prior](/article-en/) [External](https://external.example/) [Anchor](#anchor) [Absolute](https://public.example/other/) [Nested](/tag/topic/)\n\n![diagram](../../assets/article/diagram.png)\n');
  return value;
}

test('managed link normalization binds the exact publication fingerprint and survives observed Ghost rewrite without weakening equality', async () => {
  const value = await managedLinksFixture();
  await makeReady(value);
  const client = new RootRelativeGhostClient();
  const assetPublisher = new FakeAssetPublisher();
  const args = { ...value, action: 'draft', client, assetPublisher };
  const before = await evaluation(value);
  const prepared = await prepareArticlePublicationOperation(args);
  assert.equal(prepared.plan.readiness.state, 'READY');
  assert.equal(prepared.plan.translation.state, 'SYNCED');
  assert.match(before.variantEvidence.get('ko-KR').compiledDocument.htmlFragment, /href="\/article-ko\//);
  assert.match(prepared.prepared[0].compiledDocument.htmlFragment, /href="https:\/\/public.example\/article-ko\/\?a=1&amp;b=2#anchor"/);
  const en = prepared.prepared[1].compiledDocument.htmlFragment;
  for (const href of ['https://public.example/article-en/', 'https://external.example/', '#anchor', 'https://public.example/other/', '/tag/topic/']) {
    assert.ok(en.includes(`href="${href}"`), href);
  }
  assert.match(en, /src="https:\/\/assets.example\//);
  const draft = await synchronizeArticlePublication(args);
  assert.equal(draft.status, 'SUCCESS');
  assert.equal(client.posts.size, 2);
  assert.equal(client.siteReads, 3); // one for each whole bilingual preparation
  for (const entry of prepared.prepared) {
    const post = await client.getPostBySlug(entry.variant.slug);
    assert.equal(post.lexical, createHtmlCardLexical(entry.compiledDocument.htmlFragment));
  }
  assert.deepEqual((await evaluation(value)).currentTranslationFingerprints, before.currentTranslationFingerprints);
});

test('different saved external href still fails strict Lexical equality; no sync stamp for altered locale', async () => {
  const value = await managedLinksFixture();
  const client = new RootRelativeGhostClient({ alter: true });
  await assert.rejects(synchronizeArticlePublication({ ...value, action: 'draft', client, assetPublisher: new FakeAssetPublisher() }),
    (error) => error.stage === 'GHOST_MUTATION' && /Lexical document differs/.test(error.cause.message));
  const english = await client.getPostBySlug('article-en');
  assert.ok(english);
  assert.ok(!client.log.some(([kind, id]) => kind === 'ghost-stamp' && id === english.id));
});

test('managed link corpus errors fail before Ghost access, including invalid locale or missing targets', async () => {
  for (const href of ['/article-en/', '/missing/', '/article-ko']) {
    const value = await managedLinksFixture();
    await writeFile(value.koPath, `# 본문\n\n[Invalid](${href})\n`);
    const client = new RootRelativeGhostClient();
    await assert.rejects(prepareArticlePublicationOperation({ ...value, action: 'draft', client, assetPublisher: new FakeAssetPublisher() }), /managed Article link/);
    assert.equal(client.siteReads, 0);
    assert.deepEqual(client.log, []);
  }
});

test('changed public origin after preflight invalidates exact source before any Ghost write', async () => {
  const value = await managedLinksFixture();
  const client = new RootRelativeGhostClient({ changeOrigin: true });
  await assert.rejects(synchronizeArticlePublication({ ...value, action: 'draft', client, assetPublisher: new FakeAssetPublisher() }),
    (error) => error.stage === 'SOURCE_REVALIDATION');
  assert.equal(client.posts.size, 0);
  assert.ok(!client.log.some(([kind]) => ['ghost-create', 'ghost-stamp', 'ghost-update'].includes(kind)));
});

test('targeted managed link planning respects supplied compiler and per-variant project context in both planning paths', async () => {
  const value = await managedLinksFixture();
  await writeFile(value.koPath, '# 본문\n\n<custom>\n\n[이전](/article-ko/)\n');
  const marked = new MarkedCompiler();
  const seen = [];
  const compiler = {
    async compile(variant, context) {
      assert.equal(context.marker, variant.locale);
      seen.push([variant.locale, context.publicationSiteOrigin ?? null]);
      return marked.compile({ ...variant, body: variant.body.replace('<custom>', 'Custom content') }, context);
    }
  };
  const projectContext = (variant) => ({ marker: variant.locale });
  const client = new RootRelativeGhostClient();
  const args = { ...value, action: 'draft', client, compiler, projectContext, assetPublisher: new FakeAssetPublisher() };
  const planned = await prepareArticlePublicationOperation(args);
  assert.equal(planned.plan.variants.length, 2);
  assert.match(planned.prepared[0].compiledDocument.htmlFragment, /Custom content/);
  assert.match(planned.prepared[0].compiledDocument.htmlFragment, /href="https:\/\/public.example\/article-ko\/"/);
  const english = planned.prepared[1];
  assert.equal(english.variant.locale, 'en');
  assert.equal(english.assetPlans.length, 1);
  assert.match(english.compiledDocument.htmlFragment, /href="https:\/\/public.example\/article-en\/"/);
  assert.ok(english.compiledDocument.htmlFragment.includes('href="/tag/topic/"'));
  assert.ok(english.compiledDocument.htmlFragment.includes(`src="${english.assetPlans[0].url}"`));
  const single = await planArticleProjection({ ...args, locale: 'ko-KR' });
  assert.equal(single.sourceFingerprint, planned.plan.variants[0].sourceFingerprint);
  assert.equal(client.siteReads, 2);
  assert.ok(seen.some(([locale, origin]) => locale === 'en' && origin === 'https://public.example'));
});

async function addTargetArticle(value, name, overrides = {}) {
  const dir = path.join(value.repoRoot, 'posts', name);
  await mkdir(dir, { recursive: true });
  const manifest = {
    version: 1, articleId: `article-${name}`, requiredLocales: ['ko-KR', 'en'],
    variants: [
      { variantId: `${name}-ko-variant`, locale: 'ko-KR', source: 'ko-KR.md', title: name, excerpt: null, slug: `${name}-ko`, publication: publication() },
      { variantId: `${name}-en-variant`, locale: 'en', source: 'en.md', title: name, excerpt: null, slug: `${name}-en`, publication: publication() }
    ],
    translationCheckpoint: null, readiness: { epoch: 0, checkpoint: null, invalidations: [] }
  };
  if (overrides.modify) overrides.modify(manifest);
  await writeFile(path.join(dir, 'article.json'), overrides.malformed ? '{broken' : JSON.stringify(manifest));
  if (!overrides.missingBody) await writeFile(path.join(dir, 'ko-KR.md'), overrides.koBody ?? '# 링크 대상\n');
  await writeFile(path.join(dir, 'en.md'), overrides.enBody ?? '# Link target\n');
  return dir;
}

async function directTargetFixture() {
  const value = await managedLinksFixture();
  await writeFile(value.koPath, '# 본문\n\n[이전](/target-ko/)\n');
  await writeFile(value.enPath, '# Body\n\n[Prior](/target-en/)\n![diagram](../../assets/article/diagram.png)\n');
  await addTargetArticle(value, 'target');
  return value;
}

test('targeted publication validates real direct links without loading or compiling unrelated bundles', async () => {
  const value = await directTargetFixture();
  await addTargetArticle(value, 'malformed', { malformed: true });
  await addTargetArticle(value, 'missing', { missingBody: true });
  await addTargetArticle(value, 'invalid', { koBody: '<raw-html>' });
  const unclaimed = await addTargetArticle(value, 'unclaimed');
  await writeFile(path.join(unclaimed, 'extra.md'), 'not owned');
  const client = new RootRelativeGhostClient();
  const assetPublisher = new FakeAssetPublisher();
  const args = { ...value, action: 'draft', client, assetPublisher };
  const result = await prepareArticlePublicationOperation(args);
  assert.match(result.prepared[0].compiledDocument.htmlFragment, /href="https:\/\/public.example\/target-ko\/"/);
  assert.match(result.prepared[1].compiledDocument.htmlFragment, /href="https:\/\/public.example\/target-en\/"/);
  const one = await planArticleProjection({ ...args, locale: 'ko-KR' });
  assert.equal(one.sourceFingerprint, result.plan.variants[0].sourceFingerprint);
  assert.equal(client.siteReads, 2);
});

test('targeted publication rejects relevant duplicate identity claims even when that claimant body is missing', async () => {
  for (const modify of [
    (m) => { m.articleId = 'article-1'; },
    (m) => { m.variants[0].variantId = 'target-ko-variant'; },
    (m) => { m.variants[0].slug = 'target-ko'; }
  ]) {
    const value = await directTargetFixture();
    await addTargetArticle(value, 'duplicate', { missingBody: true, modify });
    const client = new RootRelativeGhostClient();
    await assert.rejects(prepareArticlePublicationOperation({ ...value, action: 'draft', client, assetPublisher: new FakeAssetPublisher() }), /duplicate (articleId|variantId|slug)/);
    assert.equal(client.siteReads, 0);
  }
});

test('targeted publication fails closed on malformed or missing actual linked target', async () => {
  for (const invalid of ['malformed', 'missingBody', 'wrongLocale', 'unclaimed']) {
    const value = await directTargetFixture();
    const target = path.join(value.repoRoot, 'posts', 'target');
    if (invalid === 'malformed') await writeFile(path.join(target, 'article.json'), '{broken');
    else if (invalid === 'missingBody') {
      const { unlink } = await import('node:fs/promises');
      await unlink(path.join(target, 'ko-KR.md'));
    } else if (invalid === 'wrongLocale') {
      await writeFile(value.koPath, '# 본문\n\n[Invalid](/target-en/)\n');
    } else await writeFile(path.join(target, 'unclaimed.md'), 'not owned');
    const client = new RootRelativeGhostClient();
    await assert.rejects(prepareArticlePublicationOperation({ ...value, action: 'draft', client, assetPublisher: new FakeAssetPublisher() }));
    assert.equal(client.siteReads, 0, invalid);
    assert.deepEqual(client.log, [], invalid);
  }
});

test('direct target validation does not recursively validate that target’s unrelated outgoing links', async () => {
  const value = await directTargetFixture();
  await writeFile(path.join(value.repoRoot, 'posts', 'target', 'ko-KR.md'), '# Target\n\n[Pending](/unrelated-missing/)\n');
  const client = new RootRelativeGhostClient();
  await prepareArticlePublicationOperation({ ...value, action: 'draft', client, assetPublisher: new FakeAssetPublisher() });
  assert.equal(client.siteReads, 1);
});

test('entity-spelled target href normalizes before the exact publication projection without reinterpreting suffix data', async () => {
  const value = await directTargetFixture();
  await writeFile(value.koPath, '# 본문\n\n[이전](&sol;target&#45;ko&#47;&quest;q=&amp;sol;&num;anchor)\n');
  await writeFile(value.enPath, '# Body\n\n[Prior](&#47;target-en/) [External](https://external.example/&#97;lpha/) [Literal](&amp;#47;target-en/)\n');
  const client = new RootRelativeGhostClient();
  const args = { ...value, action: 'draft', client, assetPublisher: new FakeAssetPublisher() };
  const result = await prepareArticlePublicationOperation(args);
  assert.match(result.prepared[0].compiledDocument.htmlFragment, /href="https:\/\/public.example\/target-ko\/\?q=&amp;sol;&num;anchor"/);
  const en = result.prepared[1].compiledDocument.htmlFragment;
  assert.ok(en.includes('href="https://public.example/target-en/"'));
  assert.ok(en.includes('href="https://external.example/&#97;lpha/"'));
  assert.ok(en.includes('href="&amp;#47;target-en/"'));
  assert.equal(client.siteReads, 1);
  await writeFile(value.koPath, '# 본문\n\n[Invalid](&sol;missing&sol;)\n');
  await assert.rejects(prepareArticlePublicationOperation(args), /broken managed Article link/);
  assert.equal(client.siteReads, 1);
});

test('encoded boundary whitespace cannot escape targeted route validation', async () => {
  const value = await directTargetFixture();
  const client = new RootRelativeGhostClient();
  const args = { ...value, action: 'draft', client, assetPublisher: new FakeAssetPublisher() };
  for (const href of ['&#9;/missing/', '&Tab;/missing/', '&#11;/missing/', '&#12;/missing/', '/missing/&#10;', '/missing/&#11;', '/missing/&#12;', '/missing/&NewLine;']) {
    await writeFile(value.koPath, `# 본문\n\n[Invalid](${href})\n`);
    await assert.rejects(prepareArticlePublicationOperation(args), /broken managed Article link/);
    assert.equal(client.siteReads, 0);
  }
  await writeFile(value.koPath, '# 본문\n\n[Prior](&NewLine;/target-ko/&Tab;)\n');
  const result = await prepareArticlePublicationOperation(args);
  assert.ok(result.prepared[0].compiledDocument.htmlFragment.includes('href="https://public.example/target-ko/"'));
  assert.equal(client.siteReads, 1);
});

test('publication preserves encoded ligature target and whitespace suffix while rejecting nonexistent named-reference targets', async () => {
  const value = await directTargetFixture();
  await addTargetArticle(value, 'fjalpha');
  await writeFile(value.koPath, '# 본문\n\n[Prior](/&fjlig;alpha-ko/) [Query](</target-ko/?q=value >) [Path](</target-ko/\u00a0>)\n');
  await writeFile(value.enPath, '# Body\n\n[Fragment](</target-en/#part >)\n![diagram](../../assets/article/diagram.png)\n');
  const client = new RootRelativeGhostClient();
  const args = { ...value, action: 'draft', client, assetPublisher: new FakeAssetPublisher() };
  const result = await prepareArticlePublicationOperation(args);
  const ko = result.prepared[0].compiledDocument.htmlFragment;
  assert.ok(ko.includes('href="https://public.example/fjalpha-ko/"'));
  assert.ok(ko.includes('href="https://public.example/target-ko/?q=value%20"'));
  assert.ok(ko.includes('href="/target-ko/%C2%A0"'));
  assert.ok(result.prepared[1].compiledDocument.htmlFragment.includes('href="https://public.example/target-en/#part%20"'));
  await writeFile(value.koPath, '# 본문\n\n[Invalid](/&fjlig;missing/)\n');
  await assert.rejects(prepareArticlePublicationOperation(args), /broken managed Article link/);
  assert.equal(client.siteReads, 1);
});

test('derived publication contexts preserve own descriptors, inherited access and existing asset resolver', async () => {
  const value = await directTargetFixture();
  const marked = new MarkedCompiler();
  const symbol = Symbol('context indicator');
  const bases = new Map();
  const compiler = {
    async compile(variant, context) {
      assert.equal(context.marker, variant.locale);
      assert.equal(context.hidden, variant.locale);
      assert.equal(context[symbol], variant.locale);
      assert.equal(Object.getOwnPropertyDescriptor(context, 'hidden').enumerable, false);
      assert.equal(Object.getPrototypeOf(context), Object.getPrototypeOf(bases.get(variant.locale)));
      return marked.compile(variant, context);
    }
  };
  const projectContext = (variant) => {
    const base = Object.create({ get marker() { return this.hidden; } }, {
      hidden: { value: variant.locale, enumerable: false },
      [symbol]: { value: variant.locale, enumerable: false }
    });
    bases.set(variant.locale, base);
    return base;
  };
  const client = new RootRelativeGhostClient();
  const args = { ...value, action: 'draft', client, compiler, projectContext, assetPublisher: new FakeAssetPublisher() };
  const result = await prepareArticlePublicationOperation(args);
  for (const entry of result.prepared) {
    const base = bases.get(entry.variant.locale);
    assert.equal(Object.hasOwn(base, 'publicationSiteOrigin'), false);
    assert.equal(Object.hasOwn(base, 'resolveResource'), false);
    assert.ok(entry.compiledDocument.htmlFragment.includes(`href="https://public.example/${entry.variant.locale === 'en' ? 'target-en' : 'target-ko'}/"`));
  }
  const english = result.prepared[1];
  assert.equal(english.assetPlans.length, 1);
  assert.ok(english.compiledDocument.htmlFragment.includes(`src="${english.assetPlans[0].url}"`));
  const single = await planArticleProjection({ ...args, locale: 'ko-KR' });
  assert.equal(single.sourceFingerprint, result.plan.variants[0].sourceFingerprint);
});

test('actual draft synchronization preserves class-backed context accessor receivers and explicit overrides', async () => {
  const value = await directTargetFixture();
  const marked = new MarkedCompiler();
  const instances = [];
  const observed = [];
  class HostContext {
    #locale;
    #resolver;
    constructor(locale) {
      this.#locale = locale;
      this.#resolver = undefined;
      Object.defineProperty(this, 'ownMarker', {
        get() { return this.#locale; }, enumerable: false, configurable: false
      });
      Object.defineProperty(this, 'ownMethod', {
        value: function() { return this.#locale; }, writable: false, configurable: false
      });
    }
    get marker() { return this.#locale; }
    get resolveResource() { return this.#resolver; }
    methodMarker() { return this.#locale; }
    get hostState() { return [this.#locale, this.publicationSiteOrigin, this.resolveResource]; }
  }
  const projectContext = (variant) => {
    const instance = new HostContext(variant.locale);
    instances.push(instance);
    return instance;
  };
  const compiler = {
    async compile(variant, context) {
      assert.ok(context instanceof HostContext);
      assert.equal(context.marker, variant.locale);
      assert.equal(context.ownMarker, variant.locale);
      assert.equal(context.methodMarker(), variant.locale);
      assert.equal(context.ownMethod(), variant.locale);
      assert.deepEqual(context.hostState, [variant.locale, undefined, undefined]);
      assert.equal(context.methodMarker, context.methodMarker);
      assert.equal(Object.getOwnPropertyDescriptor(context, 'ownMethod').writable, false);
      const origin = context.publicationSiteOrigin ?? null;
      const resolver = context.resolveResource;
      observed.push([variant.locale, origin, typeof resolver]);
      return marked.compile(variant, context);
    }
  };
  const client = new RootRelativeGhostClient();
  const assetPublisher = new FakeAssetPublisher();
  const args = { ...value, action: 'draft', client, compiler, projectContext, assetPublisher };
  const planned = await prepareArticlePublicationOperation(args);
  assert.ok(planned.prepared[0].compiledDocument.htmlFragment.includes('href="https://public.example/target-ko/"'));
  const english = planned.prepared[1];
  assert.equal(english.assetPlans.length, 1);
  assert.ok(english.compiledDocument.htmlFragment.includes(`src="${english.assetPlans[0].url}"`));
  assert.ok(observed.some(([locale, origin, resolver]) => locale === 'ko-KR' && origin === 'https://public.example' && resolver === 'undefined'));
  assert.ok(observed.some(([locale, origin, resolver]) => locale === 'en' && origin === 'https://public.example' && resolver === 'function'));
  const single = await planArticleProjection({ ...args, locale: 'ko-KR' });
  assert.equal(single.sourceFingerprint, planned.plan.variants[0].sourceFingerprint);
  const draft = await synchronizeArticlePublication(args);
  assert.equal(draft.status, 'SUCCESS');
  for (const entry of planned.prepared) {
    const post = await client.getPostBySlug(entry.variant.slug);
    assert.equal(post.lexical, createHtmlCardLexical(entry.compiledDocument.htmlFragment));
  }
  for (const instance of instances) {
    assert.equal(instance.resolveResource, undefined);
    assert.equal(Object.hasOwn(instance, 'resolveResource'), false);
    assert.equal(Object.hasOwn(instance, 'publicationSiteOrigin'), false);
  }
});

test('ordinary computed context properties observe explicit publication and resource overrides without mutating base', async () => {
  const value = await directTargetFixture();
  const marked = new MarkedCompiler();
  const originalContexts = [];
  const seen = [];
  const projectContext = () => {
    const context = Object.create({
      get computedResolver() { return this.resolveResource; },
      get computedOrigin() { return this.publicationSiteOrigin; },
      computedMethod() { return [this.resolveResource, this.publicationSiteOrigin]; }
    });
    originalContexts.push(context);
    return context;
  };
  const compiler = {
    async compile(variant, context) {
      assert.equal(context.computedResolver, context.resolveResource);
      assert.equal(context.computedOrigin, context.publicationSiteOrigin);
      assert.deepEqual(context.computedMethod(), [context.resolveResource, context.publicationSiteOrigin]);
      seen.push([variant.locale, context.computedOrigin, typeof context.computedResolver]);
      return marked.compile(variant, context);
    }
  };
  const client = new RootRelativeGhostClient();
  const result = await synchronizeArticlePublication({
    ...value, action: 'draft', client, compiler, projectContext, assetPublisher: new FakeAssetPublisher()
  });
  assert.equal(result.status, 'SUCCESS');
  assert.ok(seen.some(([locale, origin, resolver]) => locale === 'ko-KR' && origin === 'https://public.example' && resolver === 'undefined'));
  assert.ok(seen.some(([locale, origin, resolver]) => locale === 'en' && origin === 'https://public.example' && resolver === 'function'));
  assert.ok(originalContexts.every((context) => context.computedOrigin === undefined && context.computedResolver === undefined));
});

test('publication link binding never recompiles multiple locales concurrently', async () => {
  const value = await directTargetFixture();
  const marked = new MarkedCompiler();
  let active = false;
  const observed = [];
  const compiler = {
    async compile(variant, context) {
      assert.equal(active, false, 'overlapping compile calls on the stateful backend');
      active = true;
      try {
        await new Promise((resolve) => setImmediate(resolve));
        if (context.publicationSiteOrigin) observed.push(variant.locale);
        return await marked.compile(variant, context);
      } finally {
        active = false;
      }
    }
  };
  const client = new RootRelativeGhostClient();
  const draft = await synchronizeArticlePublication({
    ...value, action: 'draft', client, compiler, assetPublisher: new FakeAssetPublisher()
  });
  assert.equal(draft.status, 'SUCCESS');
  assert.deepEqual(observed, ['ko-KR', 'en', 'ko-KR', 'en']);
});

test('successive class overlays preserve live intermediate descriptors through actual draft compilation', async () => {
  const value = await directTargetFixture();
  const marked = new MarkedCompiler();
  const hosts = [];
  let deliveryCompiles = 0;
  let finalCompiles = 0;
  class HostContext {
    #locale;
    constructor(locale) {
      this.#locale = locale;
      this.label = 'original-label';
      this.removed = 'original-removed';
      Object.defineProperty(this, 'fallback', { value: 'original-own', configurable: true });
    }
    get fallback() { return `inherited-${this.#locale}`; }
    marker() { return this.#locale; }
  }
  const projectContext = (variant) => {
    const host = new HostContext(variant.locale);
    hosts.push(host);
    return host;
  };
  const compiler = {
    async compile(variant, context) {
      assert.equal(context.marker(), variant.locale);
      if (variant.locale === 'en' && typeof context.resolveResource === 'function') {
        if (!context.publicationSiteOrigin) {
          deliveryCompiles++;
          context.label = 'changed-label';
          delete context.removed;
          delete context.fallback;
          context.added = 'compiler-local';
          // Preserve the active delivery resolver's behavior, but replace its
          // value with a compiler-local wrapper before binding the origin.
          const resolver = context.resolveResource;
          context.resolveResource = (...args) => resolver(...args);
          context.localMethod = function() { return this.added; };
          Object.defineProperty(context, 'computed', {
            get() { return `${this.added}:${this.publicationSiteOrigin}`; }, configurable: true
          });
        } else {
          finalCompiles++;
          assert.equal(context.label, 'changed-label');
          assert.equal(context.removed, undefined);
          assert.equal(context.fallback, 'inherited-en');
          assert.equal(context.localMethod(), 'compiler-local');
          assert.equal(context.computed, 'compiler-local:https://public.example');
          assert.equal(Object.hasOwn(context, 'removed'), false);
          assert.equal(Object.hasOwn(context, 'fallback'), false);
        }
      }
      return marked.compile(variant, context);
    }
  };
  const client = new RootRelativeGhostClient();
  const draft = await synchronizeArticlePublication({
    ...value, action: 'draft', client, compiler, projectContext, assetPublisher: new FakeAssetPublisher()
  });
  assert.equal(draft.status, 'SUCCESS');
  assert.equal(deliveryCompiles, 2);
  assert.equal(finalCompiles, 2);
  for (const host of hosts) {
    assert.equal(host.label, 'original-label');
    assert.equal(host.removed, 'original-removed');
    assert.equal(host.fallback, 'original-own');
    assert.equal(Object.hasOwn(host, 'added'), false);
    assert.equal(Object.hasOwn(host, 'resolveResource'), false);
  }
});

test('deleted explicit class overlay fields immediately fall back to original private-backed getters', () => {
  class Host {
    #resolver = 'host-resolver';
    #origin = 'host-origin';
    get resolveResource() { return this.#resolver; }
    get publicationSiteOrigin() { return this.#origin; }
  }
  const host = new Host();
  const delivery = withProjectResourceResolver(host, () => 'delivery');
  const site = withProjectPublicationSiteOrigin(delivery, 'https://public.example');
  assert.equal(site.publicationSiteOrigin, 'https://public.example');
  assert.equal(site.resolveResource(), 'delivery');
  delete site.resolveResource;
  assert.equal(site.resolveResource, 'host-resolver');
  delete site.publicationSiteOrigin;
  assert.equal(site.publicationSiteOrigin, 'host-origin');
  const next = withProjectPublicationSiteOrigin(site, 'https://other.example');
  assert.equal(next.resolveResource, 'host-resolver');
  assert.equal(next.publicationSiteOrigin, 'https://other.example');
  assert.equal(host.resolveResource, 'host-resolver');
  assert.equal(host.publicationSiteOrigin, 'host-origin');
});

test('class-backed host setter writes are local shadows in real draft synchronization', async () => {
  const value = await directTargetFixture();
  const marked = new MarkedCompiler();
  const hosts = [];
  class Host {
    #preference = 'original';
    #ownPreference = 'own-original';
    constructor() {
      Object.defineProperty(this, 'ownPreference', {
        get() { return this.#ownPreference; },
        set(value) { this.#ownPreference = value; },
        configurable: true, enumerable: false
      });
      Object.defineProperty(this, 'fixedPreference', {
        get() { return this.#ownPreference; },
        set(value) { this.#ownPreference = value; },
        configurable: false
      });
    }
    get preference() { return this.#preference; }
    set preference(value) { this.#preference = value; }
    get readOnly() { return this.#preference; }
  }
  let deliveryCompiles = 0;
  let finalCompiles = 0;
  const compiler = {
    async compile(variant, context) {
      if (variant.locale === 'en' && typeof context.resolveResource === 'function') {
        if (!context.publicationSiteOrigin) {
          deliveryCompiles++;
          context.preference = 'local';
          context.ownPreference = 'own-local';
          assert.equal(context.preference, 'local');
          assert.equal(context.ownPreference, 'own-local');
          assert.equal(Object.getOwnPropertyDescriptor(context, 'ownPreference').enumerable, false);
          assert.equal(Reflect.set(context, 'fixedPreference', 'must-not-mutate'), false);
          assert.equal(Reflect.set(context, 'readOnly', 'must-not-mutate'), false);
          Object.defineProperty(context, 'localAccessor', {
            get() { return this.localReadback; },
            set(value) { this.localReadback = value; }, configurable: true
          });
          context.localAccessor = 'local-accessor';
          assert.equal(context.localAccessor, 'local-accessor');
        } else {
          finalCompiles++;
          assert.equal(context.preference, 'local');
          assert.equal(context.ownPreference, 'own-local');
          assert.equal(context.localAccessor, 'local-accessor');
          assert.equal(context.fixedPreference, 'own-original');
          assert.equal(context.readOnly, 'original');
        }
      }
      return marked.compile(variant, context);
    }
  };
  const projectContext = () => {
    const host = new Host();
    hosts.push(host);
    return host;
  };
  const client = new RootRelativeGhostClient();
  const draft = await synchronizeArticlePublication({
    ...value, action: 'draft', client, compiler, projectContext, assetPublisher: new FakeAssetPublisher()
  });
  assert.equal(draft.status, 'SUCCESS');
  assert.equal(deliveryCompiles, 2);
  assert.equal(finalCompiles, 2);
  for (const host of hosts) {
    assert.equal(host.preference, 'original');
    assert.equal(host.ownPreference, 'own-original');
    assert.equal(Object.hasOwn(host, 'localReadback'), false);
  }
});

test('origin-dependent recompile cannot introduce an unapproved final resource into production publication', async () => {
  const value = await directTargetFixture();
  await makeReady(value);
  const marked = new MarkedCompiler();
  const client = new RootRelativeGhostClient();
  const assetPublisher = new FakeAssetPublisher();
  const baseArgs = { ...value, action: 'publish', client, assetPublisher };
  const safe = await prepareArticlePublicationOperation(baseArgs);
  const authorization = authorizationFromPlan(safe.plan);
  const compiler = { async compile(variant, context) {
    const source = context.publicationSiteOrigin && variant.locale === 'ko-KR'
      ? { ...variant, body: variant.body + '\n\n![Synthetic fixture](https://example.invalid/derived-only.png)\n' }
      : variant;
    return marked.compile(source, context);
  } };
  await assert.rejects(prepareArticlePublicationOperation({ ...baseArgs, compiler }), /final compiled resource inventory changed/);
  await assert.rejects(planArticleProjection({ ...baseArgs, compiler, locale: 'ko-KR' }), /final compiled resource inventory changed/);
  await assert.rejects(synchronizeArticlePublication({ ...baseArgs, compiler, authorization }),
    (error) => error.stage === 'PREFLIGHT' && /final compiled resource inventory changed/.test(error.cause.message));
  assert.equal(client.posts.size, 0);
  assert.ok(!client.log.some(([kind]) => ['ghost-create', 'ghost-stamp', 'ghost-update'].includes(kind)));
});

test('final effective remote image must still be the approved source URL in production', async () => {
  const value = await directTargetFixture();
  await writeFile(value.koPath, '# 본문\n\n[이전](/target-ko/)\n![Remote](https://example.invalid/approved.png)\n');
  await makeReady(value);
  const marked = new MarkedCompiler();
  const compiler = { async compile(variant, context) {
    if (context.publicationSiteOrigin && variant.locale === 'ko-KR') {
      return marked.compile(variant, { ...context, resolveResource: () => ({ href: 'https://example.invalid/different.png' }) });
    }
    return marked.compile(variant, context);
  } };
  const client = new RootRelativeGhostClient();
  const approved = [];
  const args = {
    ...value, action: 'publish', client, compiler, assetPublisher: new FakeAssetPublisher(),
    remoteResourcePolicy(resource) { approved.push(resource.href); return { decision: 'ALLOW', evidence: 'fixture' }; }
  };
  await assert.rejects(prepareArticlePublicationOperation(args), /final remote body image does not match approved source resource/);
  assert.deepEqual(approved, ['https://example.invalid/approved.png']);
  assert.equal(client.posts.size, 0);
});

test('final local image effective target must match its planned immutable delivery URL', async () => {
  const value = await directTargetFixture();
  const marked = new MarkedCompiler();
  const compiler = { async compile(variant, context) {
    if (context.publicationSiteOrigin && variant.locale === 'en') {
      return marked.compile(variant, { ...context, resolveResource: () => ({ href: 'https://example.invalid/different.png' }) });
    }
    return marked.compile(variant, context);
  } };
  const client = new RootRelativeGhostClient();
  await assert.rejects(
    prepareArticlePublicationOperation({ ...value, action: 'draft', client, compiler, assetPublisher: new FakeAssetPublisher() }),
    /final local image does not match planned asset delivery/
  );
  assert.equal(client.posts.size, 0);
});

test('local source-only observations remain valid for evaluation but cannot prove final publication delivery', async () => {
  const value = await directTargetFixture();
  const marked = new MarkedCompiler();
  const compiler = { async compile(variant, context) {
    const compiled = await marked.compile(variant, context);
    for (const resource of compiled.referencedAssets) delete resource.resolvedHref;
    return compiled;
  } };
  const loaded = await loadArticleManifest(value);
  const evaluation = await evaluateArticleBundle({
    bundle: loaded.bundle, compiler, repoRoot: value.repoRoot,
    publicationByLocale: loaded.publicationByLocale, claimProof: loaded.claimProof
  });
  assert.ok(evaluation.variantEvidence.get('en').materialAssets.length > 0);
  const client = new RootRelativeGhostClient();
  const assetPublisher = new FakeAssetPublisher();
  const args = { ...value, action: 'draft', client, assetPublisher };
  const positive = await prepareArticlePublicationOperation(args);
  const english = positive.prepared[1];
  assert.equal(english.compiledDocument.referencedAssets[0].resolvedHref, english.assetPlans[0].url);
  assert.ok(english.compiledDocument.htmlFragment.includes(english.assetPlans[0].url));
  const expected = /final local image requires an explicit resolvedHref observation for publication delivery/;
  await assert.rejects(prepareArticlePublicationOperation({ ...args, compiler }), expected);
  await assert.rejects(planArticleProjection({ ...args, compiler, locale: 'en' }), expected);
  await assert.rejects(synchronizeArticlePublication({ ...args, compiler }),
    (error) => error.stage === 'PREFLIGHT' && expected.test(error.cause.message));
  assert.equal(client.posts.size, 0);
  assert.ok(!client.log.some(([kind]) => ['ghost-create', 'ghost-stamp', 'ghost-update'].includes(kind)));
});

test('unchanged approved remote resource can retain a source-only observation', async () => {
  const value = await directTargetFixture();
  await writeFile(value.koPath, '# 본문\n\n[이전](/target-ko/)\n![Remote](https://example.invalid/approved.png)\n');
  await makeReady(value);
  const marked = new MarkedCompiler();
  const compiler = { async compile(variant, context) {
    const compiled = await marked.compile(variant, context);
    if (variant.locale === 'ko-KR') {
      for (const resource of compiled.referencedAssets) delete resource.resolvedHref;
    }
    return compiled;
  } };
  const client = new RootRelativeGhostClient();
  const result = await prepareArticlePublicationOperation({
    ...value, action: 'publish', client, compiler, assetPublisher: new FakeAssetPublisher(),
    remoteResourcePolicy: () => ({ decision: 'ALLOW', evidence: 'fixture' })
  });
  assert.equal(result.prepared[0].compiledDocument.referencedAssets[0].resolvedHref, undefined);
  assert.ok(result.prepared[0].compiledDocument.htmlFragment.includes('https://example.invalid/approved.png'));
  assert.equal(client.posts.size, 0);
});

test('publication recompilation preserves each locale ordinary factory record before the next locale changes it', async () => {
  const value = await directTargetFixture();
  await writeFile(value.enPath, '# Body\n\n[Prior](/target-en/)\n');
  const shared = Object.create({ get marker() { return this.hidden; } });
  const marked = new MarkedCompiler();
  const calls = [];
  const compiler = { async compile(variant, context) {
    assert.equal(context.marker, variant.locale);
    assert.equal(Object.getOwnPropertyDescriptor(context, 'hidden').enumerable, false);
    if (!context.publicationSiteOrigin) context.evaluationLocal = variant.locale;
    else assert.equal(context.evaluationLocal, variant.locale);
    return marked.compile(variant, context);
  } };
  const projectContext = (variant) => {
    calls.push(variant.locale);
    Object.defineProperty(shared, 'hidden', {
      value: variant.locale, writable: true, configurable: true, enumerable: false
    });
    return shared;
  };
  const client = new RootRelativeGhostClient();
  const args = { ...value, action: 'draft', client, compiler, projectContext };
  const planned = await prepareArticlePublicationOperation(args);
  assert.deepEqual(calls, ['ko-KR', 'en']);
  assert.ok(planned.prepared[0].compiledDocument.htmlFragment.includes('https://public.example/target-ko/'));
  assert.ok(planned.prepared[1].compiledDocument.htmlFragment.includes('https://public.example/target-en/'));
  const single = await planArticleProjection({ ...args, locale: 'ko-KR' });
  assert.equal(single.sourceFingerprint, planned.plan.variants[0].sourceFingerprint);
  const draft = await synchronizeArticlePublication(args);
  assert.equal(draft.status, 'SUCCESS');
  assert.equal(shared.hidden, 'en');
});

test('class overlay inherited Object.prototype methods inspect and define overlay properties', () => {
  class Host {
    #marker = 'private';
    marker() { return this.#marker; }
  }
  const host = new Host();
  const resource = withProjectResourceResolver(host, () => null);
  const derived = withProjectPublicationSiteOrigin(resource, 'https://public.example');
  assert.equal(derived.marker(), 'private');
  assert.equal(derived.hasOwnProperty('publicationSiteOrigin'), true);
  assert.equal(derived.propertyIsEnumerable('resolveResource'), true);
  derived.__defineGetter__('compilerLocal', () => 'overlay');
  assert.equal(derived.hasOwnProperty('compilerLocal'), true);
  assert.equal(derived.compilerLocal, 'overlay');
  assert.equal(Object.hasOwn(host, 'compilerLocal'), false);
  assert.equal(Object.hasOwn(resource, 'compilerLocal'), false);
  assert.equal(Object.hasOwn(host, 'publicationSiteOrigin'), false);
});

test('final local delivery URL uses the AssetPublisher HTTPS contract without the authored image limit', async () => {
  const value = await directTargetFixture();
  const publisher = new FakeAssetPublisher();
  const original = publisher.planAsset.bind(publisher);
  const delivered = 'https://assets.example/' + 'x'.repeat(2000) + '/diagram.png';
  publisher.planAsset = async (asset) => ({ ...await original(asset), url: delivered });
  const client = new RootRelativeGhostClient();
  const args = { ...value, action: 'draft', client, assetPublisher: publisher };
  const prepared = await prepareArticlePublicationOperation(args);
  assert.equal(prepared.prepared[1].assetPlans[0].url, delivered);
  assert.equal(prepared.prepared[1].compiledDocument.referencedAssets[0].resolvedHref, delivered);
  assert.ok(prepared.prepared[1].compiledDocument.htmlFragment.includes(delivered));
  assert.equal((await planArticleProjection({ ...args, locale: 'en' })).sourceFingerprint, prepared.plan.variants[1].sourceFingerprint);
  assert.equal((await synchronizeArticlePublication(args)).status, 'SUCCESS');

  const marked = new MarkedCompiler();
  const wrongClient = new RootRelativeGhostClient();
  for (const invalid of [delivered + '?different=1', 'http://assets.example/diagram.png',
    'https://test-user@assets.example/diagram.png']) {
    const compiler = { async compile(variant, context) {
      const document = await marked.compile(variant, context);
      if (context.publicationSiteOrigin && variant.locale === 'en') {
        document.referencedAssets[0].resolvedHref = invalid;
      }
      return document;
    } };
    await assert.rejects(prepareArticlePublicationOperation({ ...args, client: wrongClient, compiler }),
      /final local image does not match planned asset delivery|final local image delivery URL must use https|final local image delivery URL must not contain URL credentials/);
  }
  assert.equal(wrongClient.posts.size, 0);
  await writeFile(value.enPath, `# Body\n\n[Prior](/target-en/)\n![Remote](${delivered})\n`);
  await assert.rejects(prepareArticlePublicationOperation({ ...args, client: wrongClient }),
    /remote Markdown image URL must be at most 2000/);
});
