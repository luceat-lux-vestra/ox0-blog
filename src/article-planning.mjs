import { requireAssetDeliveryUrl } from './asset-publisher.mjs';
import { collectMarkdownLinks, managedArticleRoute, requireRootPublicationSiteOrigin } from './article-links.mjs';
import { validateTargetedArticleLinks } from './article-validation.mjs';
import { evaluateArticleBundle } from './article-evaluation.mjs';
import { loadArticleManifest } from './article-manifest.mjs';
import { MarkedCompiler } from './compiler/marked-compiler.mjs';
import { requireCompiledDocument } from './compiler/document-compiler.mjs';
import { createLocaleProjectionFromCompiledDocument } from './locale-projection.mjs';
import { resolveMaterialImageReference } from './material-asset-evidence.mjs';
import { planMaterialResourceDelivery } from './material-resource-delivery.mjs';
import {
  assertProjectionManagedAndUnchanged,
  getProjectionSourceFingerprint,
  getProjectionSyncHash
} from './projection-managed-state.mjs';
import { withProjectPublicationSiteOrigin, withProjectResourceResolver } from './project-context.mjs';
import { planProjectionSynchronization } from './publisher.mjs';
import { approveRemoteResources } from './remote-resource-policy.mjs';

function requireAction(action) {
  if (!['draft', 'publish'].includes(action)) throw new Error('action must be draft or publish');
  return action;
}

function assertPublishReady(evaluation, manifestPath) {
  if (evaluation.translation.state !== 'SYNCED') {
    throw new Error(`production publish planning requires translation SYNCED: ${manifestPath} (${evaluation.translation.state})`);
  }
  if (evaluation.readiness.state !== 'READY') {
    throw new Error(`production publish planning requires Article READY: ${manifestPath} (${evaluation.readiness.state})`);
  }
}

function remoteDescriptorsForLocale(loaded, evaluation, locale) {
  const variant = loaded.bundle.article.variants.find((candidate) => candidate.locale === locale);
  const evidence = evaluation.variantEvidence.get(locale);
  if (!variant || !evidence) return [];

  const resources = evidence.remoteResources.map((resource) => ({
    kind: 'body-image',
    href: resource.href,
    articleId: loaded.bundle.article.articleId,
    locale,
    variantId: variant.variantId
  }));
  const semanticPublication = evidence.semanticPublication;
  if (
    semanticPublication?.featureImageRef
    && semanticPublication.featureImageFingerprint == null
    && /^https:\/\//.test(semanticPublication.featureImageRef)
  ) {
    resources.push({
      kind: 'feature-image',
      href: semanticPublication.featureImageRef,
      articleId: loaded.bundle.article.articleId,
      locale,
      variantId: variant.variantId
    });
  }
  return resources;
}

async function productionRemoteApprovals({ loaded, evaluation, remoteResourcePolicy }) {
  const byLocale = new Map();
  for (const locale of loaded.bundle.article.requiredLocales) {
    const resources = remoteDescriptorsForLocale(loaded, evaluation, locale);
    if (resources.length === 0) {
      byLocale.set(locale, []);
      continue;
    }
    if (!remoteResourcePolicy) {
      throw new Error(
        `production publish with remote resources requires host remoteResourcePolicy before Ghost access: ${locale}`
      );
    }
    byLocale.set(locale, await approveRemoteResources(remoteResourcePolicy, resources));
  }
  return byLocale;
}

async function loadPlanningContext({
  manifestPath,
  action,
  repoRoot,
  compiler,
  projectContext,
  remoteResourcePolicy
}) {
  const desiredAction = requireAction(action);
  const loaded = await loadArticleManifest({ manifestPath, repoRoot });
  const evaluation = await evaluateArticleBundle({
    bundle: loaded.bundle,
    compiler,
    repoRoot,
    projectContext,
    publicationByLocale: loaded.publicationByLocale,
    claimProof: loaded.claimProof,
    capturePublicationContext: true
  });
  let remoteApprovalsByLocale = new Map(
    loaded.bundle.article.requiredLocales.map((locale) => [locale, []])
  );
  if (desiredAction === 'publish') {
    assertPublishReady(evaluation, loaded.manifestPath);
    remoteApprovalsByLocale = await productionRemoteApprovals({
      loaded,
      evaluation,
      remoteResourcePolicy
    });
  }
  return { desiredAction, loaded, evaluation, remoteApprovalsByLocale };
}

async function prepareLocaleProjection({
  loaded,
  evaluation,
  locale,
  compiler,
  repoRoot,
  assetPublisher,
  remoteResourceApprovals = []
}) {
  const variantEvidence = evaluation.variantEvidence.get(locale);
  if (!variantEvidence) {
    if (loaded.bundle.article.requiredLocales.includes(locale)) {
      throw new Error(`required LocaleVariant is missing: ${locale}`);
    }
    throw new Error(`locale is not required by Article: ${locale}`);
  }
  const variant = loaded.bundle.article.variants.find((candidate) => candidate.locale === locale);
  if (!variant) throw new Error(`required LocaleVariant is missing: ${locale}`);

  let compiledDocument = variantEvidence.compiledDocument;
  let renderContext = variantEvidence.resolvedProjectContext;
  let assetPlans = [];
  if (variantEvidence.materialAssets.length > 0) {
    if (!assetPublisher) {
      throw new Error(
        `target Article projection with local body assets requires a host AssetPublisher before Ghost planning: ${locale}`
      );
    }
    const delivery = await planMaterialResourceDelivery({
      variant,
      compiledDocument: variantEvidence.compiledDocument,
      materialAssets: variantEvidence.materialAssets,
      repoRoot,
      assetPublisher
    });
    renderContext = withProjectResourceResolver(renderContext, delivery.resolveResource);
    compiledDocument = requireCompiledDocument(await compiler.compile(variant, renderContext));
    if (compiledDocument.locale !== variant.locale) {
      throw new Error(`compiler returned locale=${compiledDocument.locale} for LocaleVariant.locale=${variant.locale}`);
    }
    assetPlans = delivery.plans;
  }

  const publication = loaded.publicationByLocale.get(locale);
  if (!publication) throw new Error(`publication metadata is missing for LocaleVariant: ${locale}`);
  const featureFingerprint = variantEvidence.semanticPublication?.featureImageFingerprint ?? null;
  const prepared = createLocaleProjectionFromCompiledDocument({
    article: loaded.bundle.article,
    locale,
    publication,
    compiledDocument,
    fingerprintEvidence: {
      materialAssets: variantEvidence.materialAssets,
      ...(featureFingerprint ? { featureImageFingerprint: featureFingerprint } : {})
    }
  });
  return {
    ...prepared,
    renderContext,
    assetPlans,
    remoteResourceApprovals: remoteResourceApprovals.map((approval) => ({ ...approval }))
  };
}

async function bindPublicationSiteLinks({ prepared, loaded, compiler, client, repoRoot }) {
  const hasManagedLinks = (entry) => collectMarkdownLinks(entry.variant.body)
    .some((link) => managedArticleRoute(link.href));
  if (!prepared.some(hasManagedLinks)) return prepared;

  // Validate requested source links and their direct targets before any Ghost
  // read, without requiring unrelated articles to load and compile.
  await validateTargetedArticleLinks({ repoRoot, loaded, locales: prepared.map((entry) => entry.variant.locale) });
  const publicationSiteOrigin = requireRootPublicationSiteOrigin(await client.getPublicationSiteOrigin());
  // Like source evaluation and asset preparation, never overlap compilation
  // calls on an injected stateful compiler; the contract permits sequential use.
  const bound = [];
  for (const entry of prepared) {
    if (!hasManagedLinks(entry)) {
      bound.push(entry);
      continue;
    }
    const compiledDocument = requireCompiledDocument(await compiler.compile(
      entry.variant,
      withProjectPublicationSiteOrigin(entry.renderContext, publicationSiteOrigin)
    ));
    const normalized = createLocaleProjectionFromCompiledDocument({
      article: loaded.bundle.article,
      locale: entry.variant.locale,
      publication: loaded.publicationByLocale.get(entry.variant.locale),
      compiledDocument,
      fingerprintEvidence: entry.fingerprintEvidence
    });
    bound.push({ ...entry, ...normalized });
  }
  return bound;
}


// Recompilation changes delivery URLs and managed links, not the source
// resource inventory. Bind the compiler-reported final effective images to
// the evaluated material/remote evidence before planning a Ghost mutation.
function assertFinalResourceInventory({ prepared, evaluation, action, repoRoot }) {
  const { variant, compiledDocument, assetPlans, remoteResourceApprovals } = prepared;
  const evidence = evaluation.variantEvidence.get(variant.locale);
  const local = new Set();
  const remote = new Set();
  const resources = [];
  for (const resource of compiledDocument.referencedAssets) {
    if (!resource || resource.kind !== 'image') {
      throw new Error(`unsupported final material resource kind: ${resource?.kind ?? '<missing>'}`);
    }
    const source = resolveMaterialImageReference({ variant, href: resource.href, repoRoot });
    if (source.kind === 'local') local.add(source.ref);
    else remote.add(source.href);
    resources.push({ source, resource });
  }
  const sameInventory = (actual, expected) => actual.size === expected.length && expected.every((value) => actual.has(value));
  if (!sameInventory(local, evidence.materialAssets.map((asset) => asset.ref))
    || !sameInventory(remote, evidence.remoteResources.map((resource) => resource.href))) {
    throw new Error(`final compiled resource inventory changed since Article evaluation: ${variant.locale}`);
  }

  const planned = new Map(assetPlans.map((plan) => [plan.ref, plan.url]));
  const approved = new Set(remoteResourceApprovals.filter((approval) => approval.kind === 'body-image').map((approval) => approval.href));
  for (const { source, resource } of resources) {
    if (source.kind === 'remote' && action !== 'publish') continue;
    if (source.kind === 'local' && resource.resolvedHref == null) {
      throw new Error(`final local image requires an explicit resolvedHref observation for publication delivery: ${variant.locale}`);
    }
    if (source.kind === 'local') {
      const effective = requireAssetDeliveryUrl(resource.resolvedHref, 'final local image delivery URL');
      if (effective !== planned.get(source.ref)) {
        throw new Error(`final local image does not match planned asset delivery: ${variant.locale}`);
      }
    } else {
      const effective = resolveMaterialImageReference({ variant, href: resource.resolvedHref ?? resource.href, repoRoot });
      if (effective.kind !== 'remote' || effective.href !== source.href || !approved.has(effective.href)) {
        throw new Error(`final remote body image does not match approved source resource: ${variant.locale}`);
      }
    }
  }
}

function tagNames(tags) {
  return (tags ?? [])
    .map((tag) => typeof tag === 'string' ? tag : tag?.name)
    .filter((tag) => typeof tag === 'string' && tag !== '');
}

async function bindObservedGhostState({ prepared, ghost, client }) {
  const matches = await client.getPostsBySourceTag(ghost.sourceIdentity);
  if (matches.length > 1) {
    throw new Error('Ghost projection identity became ambiguous while binding publication plan');
  }
  const existing = matches[0] ?? null;
  if (ghost.existingPostId == null) {
    if (existing) {
      throw new Error('Ghost projection identity became owned while binding publication plan; recompute plan');
    }
    return { ...ghost, observed: null };
  }
  if (!existing || existing.id !== ghost.existingPostId) {
    throw new Error('Ghost projection identity owner changed while binding publication plan; recompute plan');
  }

  assertProjectionManagedAndUnchanged(existing, prepared.projection.identityTags, {
    requireSourceFingerprint: true
  });
  const projectedSourceFingerprint = getProjectionSourceFingerprint(existing);
  if (existing.status !== ghost.currentStatus || projectedSourceFingerprint !== ghost.projectedSourceFingerprint) {
    throw new Error('Ghost managed projection changed while binding publication plan; recompute plan');
  }

  return {
    ...ghost,
    observed: {
      postId: existing.id,
      updatedAt: existing.updated_at ?? null,
      status: existing.status ?? null,
      slug: existing.slug ?? null,
      tags: tagNames(existing.tags),
      projectedSourceFingerprint,
      syncHash: getProjectionSyncHash(existing)
    }
  };
}

async function planPreparedProjection({ prepared, action, client, repoRoot }) {
  const ghost = await planProjectionSynchronization({
    projection: prepared.projection,
    compiledDocument: prepared.compiledDocument,
    action,
    client,
    repoRoot
  });
  const boundGhost = await bindObservedGhostState({ prepared, ghost, client });
  return {
    locale: prepared.variant.locale,
    variantId: prepared.variant.variantId,
    sourceFingerprint: prepared.sourceFingerprint,
    assetPlans: prepared.assetPlans.map((plan) => ({ ...plan })),
    remoteResourceApprovals: prepared.remoteResourceApprovals.map((approval) => ({ ...approval })),
    ghost: boundGhost
  };
}

export async function planArticleProjection({
  manifestPath,
  locale,
  action,
  client,
  repoRoot,
  compiler = new MarkedCompiler(),
  projectContext = {},
  assetPublisher = null,
  remoteResourcePolicy = null
}) {
  const context = await loadPlanningContext({
    manifestPath,
    action,
    repoRoot,
    compiler,
    projectContext,
    remoteResourcePolicy
  });
  const prepared = await prepareLocaleProjection({
    loaded: context.loaded,
    evaluation: context.evaluation,
    locale,
    compiler,
    repoRoot,
    assetPublisher,
    remoteResourceApprovals: context.remoteApprovalsByLocale.get(locale) ?? []
  });
  const [bound] = await bindPublicationSiteLinks({ prepared: [prepared], loaded: context.loaded, compiler, client, repoRoot });
  assertFinalResourceInventory({ prepared: bound, evaluation: context.evaluation, action: context.desiredAction, repoRoot });
  const planned = await planPreparedProjection({
    prepared: bound,
    action: context.desiredAction,
    client,
    repoRoot
  });

  return {
    articleId: context.loaded.bundle.article.articleId,
    manifestPath: context.loaded.manifestPath,
    locale,
    action: context.desiredAction,
    translation: context.evaluation.translation,
    readiness: context.evaluation.readiness,
    sourceFingerprint: planned.sourceFingerprint,
    assetPlans: planned.assetPlans,
    remoteResourceApprovals: planned.remoteResourceApprovals,
    ghost: planned.ghost
  };
}

export async function prepareArticlePublicationSource({
  manifestPath,
  action,
  client,
  repoRoot,
  compiler = new MarkedCompiler(),
  projectContext = {},
  assetPublisher = null,
  remoteResourcePolicy = null
}) {
  const context = await loadPlanningContext({
    manifestPath,
    action,
    repoRoot,
    compiler,
    projectContext,
    remoteResourcePolicy
  });

  // Preflight every required locale before the first Ghost read. PREPARE_PUBLISH
  // must not produce a partial plan merely because one sibling projection cannot
  // be represented by the current host policy.
  let prepared = [];
  for (const locale of context.loaded.bundle.article.requiredLocales) {
    prepared.push(await prepareLocaleProjection({
      loaded: context.loaded,
      evaluation: context.evaluation,
      locale,
      compiler,
      repoRoot,
      assetPublisher,
      remoteResourceApprovals: context.remoteApprovalsByLocale.get(locale) ?? []
    }));
  }

  prepared = await bindPublicationSiteLinks({ prepared, loaded: context.loaded, compiler, client, repoRoot });
  for (const projection of prepared) {
    assertFinalResourceInventory({ prepared: projection, evaluation: context.evaluation, action: context.desiredAction, repoRoot });
  }
  return { context, prepared };
}

export async function prepareArticlePublicationOperation({ client, ...options }) {
  const { context, prepared } = await prepareArticlePublicationSource({ ...options, client });
  const { repoRoot } = options;
  const variants = [];
  for (const projection of prepared) {
    variants.push(await planPreparedProjection({
      prepared: projection,
      action: context.desiredAction,
      client,
      repoRoot
    }));
  }

  const plan = {
    articleId: context.loaded.bundle.article.articleId,
    manifestPath: context.loaded.manifestPath,
    action: context.desiredAction,
    translation: context.evaluation.translation,
    readiness: context.evaluation.readiness,
    variants
  };
  return {
    plan,
    prepared,
    action: context.desiredAction,
    loaded: context.loaded,
    evaluation: context.evaluation
  };
}

export async function planArticlePublication(args) {
  return (await prepareArticlePublicationOperation(args)).plan;
}
