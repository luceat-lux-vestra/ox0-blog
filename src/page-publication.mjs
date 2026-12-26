import path from 'node:path';
import { validateArticleRepository } from './article-validation.mjs';
import { articleSemanticSourceFingerprintV1 } from './article-readiness-source.mjs';
import { deriveReviewedArticleReadiness } from './article-readiness.mjs';
import { MarkedCompiler } from './compiler/marked-compiler.mjs';
import { requireCompiledDocument, requireDocumentCompiler } from './compiler/document-compiler.mjs';
import { validatePageRepository } from './page-validation.mjs';
import { projectionSourceFingerprintV1 } from './projection-fingerprint.mjs';
import { pageProjectionIdentityTags } from './projection-identity.mjs';
import { projectionLookupTag, publisherTagNames } from './projection-managed-state.mjs';
import { deriveProjectionState } from './projection-state.mjs';
import { planProjectionSynchronization, synchronizeProjection } from './publisher.mjs';
import { acceptedFingerprintsFromCheckpoint } from './translation-checkpoint.mjs';
import { translationFingerprintV1 } from './translation-fingerprint.mjs';
import { deriveTranslationState } from './translation-state.mjs';

export class PagePublicationError extends Error {
  constructor(message, { stage, cause = null, recovery = null } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'PagePublicationError';
    this.stage = stage;
    this.recovery = recovery;
  }
}

async function recoverPageStates({ prepared, planned, client, successfulLocales = new Set(), adoptionLocale = null }) {
  const states = [];
  for (let index = 0; index < prepared.length; index += 1) {
    const entry = prepared[index];
    const locale = entry.variant.locale;
    const sourceIdentity = projectionLookupTag(entry.projection.identityTags);
    try {
      const matches = await client.getPagesBySourceTag(sourceIdentity);
      if (matches.length > 1) {
        states.push({ locale, state: { state: 'RECONCILIATION_REQUIRED', reason: 'IDENTITY_AMBIGUITY', diagnostic: `multiple Ghost pages claim ${sourceIdentity}` } });
        continue;
      }
      const observed = matches[0] ?? null;
      states.push({
        locale,
        pageId: observed?.id ?? null,
        state: deriveProjectionState({
          observedPost: observed,
          expectedIdentityTags: entry.projection.identityTags,
          hadManagedMapping: successfulLocales.has(locale) || (locale !== adoptionLocale && planned[index]?.ghost?.existingPostId != null),
          currentSourceFingerprint: entry.projection.sourceFingerprint
        })
      });
    } catch (error) {
      states.push({ locale, state: { state: 'RECONCILIATION_REQUIRED', reason: 'RECOVERY_READ_FAILED', diagnostic: error instanceof Error ? error.message : String(error) } });
    }
  }
  return states;
}

function requireAction(action) {
  if (!['draft', 'publish'].includes(action)) throw new Error('action must be draft or publish');
  return action;
}

export async function loadPageBundle({ manifestPath, repoRoot = process.cwd() }) {
  const root = path.resolve(repoRoot);
  const absolute = path.resolve(root, manifestPath);
  const relative = path.relative(root, absolute).split(path.sep).join('/');
  if (!/^pages\/[^/]+\/page\.json$/.test(relative)) {
    throw new Error('Page manifest must be pages/<page>/page.json');
  }
  const articles = await validateArticleRepository(root);
  const pages = await validatePageRepository(root, { articles });
  const page = pages.find((candidate) => candidate.repositoryPath === relative);
  if (!page) throw new Error(`Page manifest not found: ${relative}`);
  return { ...page, repoRoot: root };
}

export function evaluatePageBundle(page) {
  const currentTranslationFingerprints = {};
  for (const variant of page.variants) {
    currentTranslationFingerprints[variant.locale] = translationFingerprintV1(variant, {
      semanticPublication: {
        featureImageRef: null,
        featureImageFingerprint: null,
        featureImageAlt: variant.publication.featureImageAlt
      }
    });
  }
  const accepted = page.manifest.translationCheckpoint == null
    ? null
    : acceptedFingerprintsFromCheckpoint(page.manifest.translationCheckpoint, {
        requiredLocales: page.manifest.requiredLocales
      });
  const translation = deriveTranslationState({
    requiredLocales: page.manifest.requiredLocales,
    currentFingerprints: currentTranslationFingerprints,
    acceptedFingerprints: accepted
  });
  const sourceFingerprint = articleSemanticSourceFingerprintV1({
    requiredLocales: page.manifest.requiredLocales,
    translationFingerprints: currentTranslationFingerprints
  });
  const readiness = deriveReviewedArticleReadiness({
    currentSourceFingerprint: sourceFingerprint,
    currentEpoch: page.manifest.readiness.epoch,
    checkpoint: page.manifest.readiness.checkpoint,
    invalidations: page.manifest.readiness.invalidations
  });
  return { translation, readiness, currentTranslationFingerprints, sourceFingerprint };
}

function assertPublishReady(evaluation, manifestPath) {
  if (evaluation.translation.state !== 'SYNCED') {
    throw new Error(`Page publish requires translation SYNCED: ${manifestPath} (${evaluation.translation.state})`);
  }
  if (evaluation.readiness.state !== 'READY') {
    throw new Error(`Page publish requires READY: ${manifestPath} (${evaluation.readiness.state})`);
  }
}

async function preparePage({ manifestPath, repoRoot, compiler }) {
  requireDocumentCompiler(compiler);
  const page = await loadPageBundle({ manifestPath, repoRoot });
  const evaluation = evaluatePageBundle(page);
  const prepared = [];
  for (const locale of page.manifest.requiredLocales) {
    const variant = page.variants.find((candidate) => candidate.locale === locale);
    const compiledDocument = requireCompiledDocument(await compiler.compile(variant, {}));
    if (compiledDocument.locale !== locale) {
      throw new Error(`compiler returned locale=${compiledDocument.locale} for Page variant ${locale}`);
    }
    if (compiledDocument.referencedAssets.length > 0) {
      throw new Error(`Page variants must not reference material assets in v1: ${locale}`);
    }
    const projection = {
      identityTags: pageProjectionIdentityTags({
        pageId: page.manifest.pageId,
        variantId: variant.variantId,
        locale
      }),
      locale,
      title: variant.title,
      slug: variant.slug,
      excerpt: variant.excerpt,
      tags: [],
      featureImage: null,
      featureImageAlt: null,
      featured: false,
      visibility: 'public',
      canonicalUrl: null,
      materialAssets: []
    };
    projection.sourceFingerprint = projectionSourceFingerprintV1(projection, compiledDocument);
    prepared.push({ variant, compiledDocument, projection });
  }
  return { page, evaluation, prepared };
}

async function planPrepared({ prepared, action, client, repoRoot, adoption = null }) {
  const variants = [];
  for (const entry of prepared) {
    const isAdoptionLocale = adoption && entry.variant.locale === adoption.locale;
    const ghost = await planProjectionSynchronization({
      projection: entry.projection,
      compiledDocument: entry.compiledDocument,
      action: isAdoptionLocale ? 'adopt' : action,
      client,
      repoRoot,
      resourceKind: 'page',
      adoptionExisting: isAdoptionLocale ? adoption.existing : null
    });
    variants.push({
      locale: entry.variant.locale,
      variantId: entry.variant.variantId,
      slug: entry.variant.slug,
      sourceFingerprint: entry.projection.sourceFingerprint,
      ghost
    });
  }
  return variants;
}

export async function planPagePublication({
  manifestPath,
  action,
  client,
  repoRoot = process.cwd(),
  compiler = new MarkedCompiler()
}) {
  const desiredAction = requireAction(action);
  const { page, evaluation, prepared } = await preparePage({ manifestPath, repoRoot, compiler });
  if (desiredAction === 'publish') assertPublishReady(evaluation, page.repositoryPath);
  const variants = await planPrepared({ prepared, action: desiredAction, client, repoRoot: page.repoRoot });
  return {
    pageId: page.manifest.pageId,
    manifestPath: page.repositoryPath,
    action: desiredAction,
    translation: evaluation.translation,
    readiness: evaluation.readiness,
    variants
  };
}

export async function synchronizePagePublication({
  manifestPath,
  action,
  client,
  repoRoot = process.cwd(),
  compiler = new MarkedCompiler()
}) {
  const desiredAction = requireAction(action);
  const { page, evaluation, prepared } = await preparePage({ manifestPath, repoRoot, compiler });
  if (desiredAction === 'publish') assertPublishReady(evaluation, page.repositoryPath);
  // Preflight every locale before the first Ghost mutation.
  const planned = await planPrepared({ prepared, action: desiredAction, client, repoRoot: page.repoRoot });
  const variants = [];
  const successfulLocales = new Set();
  for (const entry of prepared) {
    let result;
    try {
      result = await synchronizeProjection({
        projection: entry.projection,
        compiledDocument: entry.compiledDocument,
        action: desiredAction,
        client,
        repoRoot: page.repoRoot,
        resourceKind: 'page'
      });
    } catch (cause) {
      throw new PagePublicationError(`Page projection mutation failed for locale ${entry.variant.locale}`, {
        stage: 'GHOST_MUTATION', cause,
        recovery: await recoverPageStates({ prepared, planned, client, successfulLocales })
      });
    }
    successfulLocales.add(entry.variant.locale);
    variants.push({
      locale: entry.variant.locale,
      variantId: entry.variant.variantId,
      slug: result.slug,
      id: result.id,
      status: result.status,
      updatedAt: result.updated_at ?? null
    });
  }
  return {
    status: desiredAction === 'publish' ? 'PUBLISHED' : 'DRAFT_SYNCED',
    pageId: page.manifest.pageId,
    manifestPath: page.repositoryPath,
    action: desiredAction,
    variants
  };
}

export async function adoptPagePublication({
  manifestPath,
  locale = 'en',
  ghostPageId,
  expectedUpdatedAt,
  ghostSlug,
  client,
  repoRoot = process.cwd(),
  compiler = new MarkedCompiler()
}) {
  if (typeof ghostPageId !== 'string' || ghostPageId.trim() === '') {
    throw new Error('adoption requires exact Ghost page ID');
  }
  if (typeof expectedUpdatedAt !== 'string' || expectedUpdatedAt.trim() === '') {
    throw new Error('adoption requires expected Ghost updated_at');
  }
  if (typeof ghostSlug !== 'string' || ghostSlug.trim() === '') {
    throw new Error('adoption requires exact Ghost slug');
  }
  const { page, evaluation, prepared } = await preparePage({ manifestPath, repoRoot, compiler });
  assertPublishReady(evaluation, page.repositoryPath);
  const entry = prepared.find((candidate) => candidate.variant.locale === locale);
  if (!entry) throw new Error(`adoption locale is not a Page variant: ${locale}`);
  if (entry.variant.slug !== ghostSlug) {
    throw new Error(`adoption slug ${ghostSlug} does not match Page variant slug ${entry.variant.slug}`);
  }
  const existing = await client.getPageById(ghostPageId);
  if (!existing || existing.id !== ghostPageId) throw new Error('adoption Ghost page ID not found');
  if (existing.slug !== ghostSlug) throw new Error('adoption Ghost page slug mismatch; refusing adoption');
  if (existing.updated_at !== expectedUpdatedAt) {
    throw new Error('adoption Ghost page updated_at mismatch; refusing stale adoption');
  }
  if (publisherTagNames(existing.tags).length > 0) {
    throw new Error('Ghost page already carries ox0 publisher tags; refusing adoption');
  }
  const refreshed = await client.getPageById(ghostPageId);
  if (!refreshed || refreshed.id !== ghostPageId) throw new Error('adoption Ghost page ID not found');
  if (refreshed.slug !== ghostSlug) throw new Error('adoption Ghost page slug mismatch; refusing adoption');
  if (refreshed.updated_at !== expectedUpdatedAt) {
    throw new Error('adoption Ghost page updated_at mismatch; refusing stale adoption');
  }
  if (publisherTagNames(refreshed.tags).length > 0) {
    throw new Error('Ghost page already carries ox0 publisher tags; refusing adoption');
  }
  const adoption = { locale, existing: refreshed };
  // Preflight adopted locale and sibling publish before mutation.
  const planned = await planPrepared({ prepared, action: 'publish', client, repoRoot: page.repoRoot, adoption });
  const variants = [];
  const successfulLocales = new Set();
  for (const candidate of prepared) {
    const isAdoptionLocale = candidate.variant.locale === locale;
    let result;
    try {
      result = await synchronizeProjection({
        projection: candidate.projection,
        compiledDocument: candidate.compiledDocument,
        action: isAdoptionLocale ? 'adopt' : 'publish',
        client,
        repoRoot: page.repoRoot,
        resourceKind: 'page',
        adoptionExisting: isAdoptionLocale ? refreshed : null
      });
    } catch (cause) {
      throw new PagePublicationError(`Page projection mutation failed for locale ${candidate.variant.locale}`, {
        stage: 'GHOST_MUTATION', cause,
        recovery: await recoverPageStates({ prepared, planned, client, successfulLocales, adoptionLocale: locale })
      });
    }
    successfulLocales.add(candidate.variant.locale);
    variants.push({
      locale: candidate.variant.locale,
      variantId: candidate.variant.variantId,
      slug: result.slug,
      id: result.id,
      status: result.status,
      updatedAt: result.updated_at ?? null,
      adopted: isAdoptionLocale
    });
  }
  return {
    status: 'ADOPTED',
    pageId: page.manifest.pageId,
    manifestPath: page.repositoryPath,
    adoption: {
      locale,
      ghostPageId,
      ghostSlug,
      beforeUpdatedAt: expectedUpdatedAt,
      afterUpdatedAt: variants.find((variant) => variant.locale === locale)?.updatedAt ?? null
    },
    variants
  };
}
