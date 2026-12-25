import { collectMarkdownLinks, containsRawHtml } from './article-links.mjs';
import { validateArticleReadinessCheckpoint } from './article-readiness.mjs';
import { validateArticleReadinessInvalidation } from './article-readiness-invalidation.mjs';
import { validateTranslationCheckpoint } from './translation-checkpoint.mjs';

export const PAGE_MANIFEST_VERSION = 1;
export const PAGE_REQUIRED_LOCALES = ['ko-KR', 'en'];

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ALLOWED_HOSTS = new Set([
  'plugins.jetbrains.com',
  'blog.ox0.uk',
  'ek.ox0.uk',
  'ox0.uk'
]);
const PRIVATE_REPOSITORIES = new Set([
  'engineering-governance',
  'research-to-action'
]);

function requireObject(value, name) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${name} must be an object`);
  }
  return value;
}

function requireExactKeys(value, name, requiredKeys) {
  const object = requireObject(value, name);
  const required = new Set(requiredKeys);
  for (const key of Object.keys(object)) {
    if (!required.has(key)) throw new Error(`${name} contains unsupported field: ${key}`);
  }
  for (const key of requiredKeys) {
    if (!Object.hasOwn(object, key)) throw new Error(`${name} is missing required field: ${key}`);
  }
  return object;
}

function requireString(value, name) {
  if (typeof value !== 'string' || value.trim() === '' || value.trim() !== value) {
    throw new Error(`${name} must be a non-empty string without surrounding whitespace`);
  }
  return value;
}

function normalizePublication(raw, name) {
  const value = requireExactKeys(raw, name, [
    'tags',
    'featureImage',
    'featureImageAlt',
    'featured',
    'visibility',
    'canonicalUrl'
  ]);
  if (!Array.isArray(value.tags) || value.tags.length !== 0) {
    throw new Error(`${name}.tags must be [] for Pages; internal identity tags are publisher-owned`);
  }
  if (value.featureImage !== null) throw new Error(`${name}.featureImage must be null for Pages in v1`);
  if (value.featureImageAlt !== null) throw new Error(`${name}.featureImageAlt must be null for Pages in v1`);
  if (value.featured !== false) throw new Error(`${name}.featured must be false for Pages`);
  if (value.visibility !== 'public') throw new Error(`${name}.visibility must be public for Pages`);
  if (value.canonicalUrl !== null) throw new Error(`${name}.canonicalUrl must be null for Pages in v1`);
  return { ...value, tags: [] };
}

function normalizeVariant(raw, index) {
  const name = `Page manifest variants[${index}]`;
  const value = requireExactKeys(raw, name, [
    'variantId',
    'locale',
    'source',
    'title',
    'excerpt',
    'slug',
    'publication'
  ]);
  const variantId = requireString(value.variantId, `${name}.variantId`);
  if (!ID.test(variantId)) throw new Error(`${name}.variantId must be a lowercase hyphenated identifier`);
  const locale = requireString(value.locale, `${name}.locale`);
  if (!PAGE_REQUIRED_LOCALES.includes(locale)) {
    throw new Error(`${name}.locale must be one of ${PAGE_REQUIRED_LOCALES.join(', ')}`);
  }
  const source = requireString(value.source, `${name}.source`);
  if (source !== `${locale}.md`) {
    throw new Error(`${name}.source must be ${locale}.md`);
  }
  const slug = requireString(value.slug, `${name}.slug`);
  if (!SLUG.test(slug)) throw new Error(`${name}.slug must be a lowercase hyphenated slug`);
  return {
    variantId,
    locale,
    source,
    title: requireString(value.title, `${name}.title`),
    excerpt: requireString(value.excerpt, `${name}.excerpt`),
    slug,
    publication: normalizePublication(value.publication, `${name}.publication`)
  };
}

export function normalizePageManifest(raw) {
  const value = requireExactKeys(raw, 'Page manifest', [
    'version',
    'pageId',
    'requiredLocales',
    'variants',
    'translationCheckpoint',
    'readiness'
  ]);
  if (value.version !== PAGE_MANIFEST_VERSION) {
    throw new Error(`unsupported Page manifest version: ${value.version}`);
  }
  const pageId = requireString(value.pageId, 'Page manifest pageId');
  if (!ID.test(pageId)) throw new Error('Page manifest pageId must be a lowercase hyphenated identifier');
  if (JSON.stringify(value.requiredLocales) !== JSON.stringify(PAGE_REQUIRED_LOCALES)) {
    throw new Error(`Page manifest requiredLocales must be exactly ${JSON.stringify(PAGE_REQUIRED_LOCALES)}; bilingual Pages are mandatory`);
  }
  if (!Array.isArray(value.variants)) throw new Error('Page manifest variants must be an array');
  const variants = value.variants.map(normalizeVariant);
  const locales = variants.map((variant) => variant.locale);
  if (JSON.stringify([...locales].sort()) !== JSON.stringify([...PAGE_REQUIRED_LOCALES].sort())) {
    throw new Error('Page manifest must contain exactly one variant per required locale');
  }
  const variantIds = new Set();
  const slugs = new Set();
  for (const variant of variants) {
    if (variantIds.has(variant.variantId)) throw new Error(`duplicate Page variantId: ${variant.variantId}`);
    if (slugs.has(variant.slug)) throw new Error(`duplicate Page slug: ${variant.slug}`);
    variantIds.add(variant.variantId);
    slugs.add(variant.slug);
  }
  let translationCheckpoint = null;
  if (value.translationCheckpoint !== null) {
    const raw = requireExactKeys(value.translationCheckpoint, 'Page manifest translationCheckpoint', [
      'version', 'fingerprintVersion', 'accepted', 'review'
    ]);
    requireExactKeys(raw.review, 'Page manifest translationCheckpoint.review', ['kind', 'contractVersion']);
    translationCheckpoint = validateTranslationCheckpoint(raw, {
      requiredLocales: PAGE_REQUIRED_LOCALES
    });
  }
  const readiness = requireExactKeys(value.readiness, 'Page manifest readiness', [
    'epoch',
    'checkpoint',
    'invalidations'
  ]);
  if (!Number.isSafeInteger(readiness.epoch) || readiness.epoch < 0) {
    throw new Error('Page manifest readiness.epoch must be a non-negative safe integer');
  }
  let checkpoint = null;
  if (readiness.checkpoint !== null) {
    const rawCheckpoint = requireExactKeys(readiness.checkpoint, 'Page manifest readiness.checkpoint', [
      'version', 'sourceFingerprintVersion', 'sourceFingerprint',
      'priorReviewedEpoch', 'reviewedEpoch', 'resolvedInvalidationIds', 'review'
    ]);
    requireExactKeys(rawCheckpoint.review, 'Page manifest readiness.checkpoint.review', ['kind', 'contractVersion']);
    checkpoint = validateArticleReadinessCheckpoint(rawCheckpoint);
    if (checkpoint.version !== 1) {
      throw new Error('Page manifest readiness.checkpoint must be version 1; Pages have no claim proof');
    }
    if (checkpoint.reviewedEpoch > readiness.epoch) {
      throw new Error('Page readiness checkpoint reviewedEpoch cannot exceed readiness.epoch');
    }
  }
  if (!Array.isArray(readiness.invalidations)) {
    throw new Error('Page manifest readiness.invalidations must be an array');
  }
  const invalidations = readiness.invalidations.map((invalidation, index) => {
    const raw = requireExactKeys(invalidation, `Page manifest readiness.invalidations[${index}]`, [
      'version', 'id', 'epoch', 'reason', 'origin', 'reference'
    ]);
    return validateArticleReadinessInvalidation(raw);
  });
  const invalidationIds = new Set();
  let priorEpoch = 0;
  for (const invalidation of invalidations) {
    if (invalidationIds.has(invalidation.id)) {
      throw new Error('Page manifest readiness.invalidations contain duplicate ids');
    }
    if (invalidation.epoch <= priorEpoch) {
      throw new Error('Page manifest readiness.invalidations must be ordered by increasing epoch');
    }
    if (invalidation.epoch > readiness.epoch) {
      throw new Error('Page readiness invalidation epoch cannot exceed readiness.epoch');
    }
    if (checkpoint && invalidation.epoch <= checkpoint.reviewedEpoch) {
      throw new Error('Page manifest cannot keep an invalidation active at or below the checkpoint reviewedEpoch');
    }
    invalidationIds.add(invalidation.id);
    priorEpoch = invalidation.epoch;
  }
  return {
    version: PAGE_MANIFEST_VERSION,
    pageId,
    requiredLocales: [...PAGE_REQUIRED_LOCALES],
    variants,
    translationCheckpoint,
    readiness: { epoch: readiness.epoch, checkpoint, invalidations }
  };
}

const NAMED_CHARACTER_REFERENCES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", sol: '/', num: '#',
  quest: '?', hyphen: '-', Tab: '\t', NewLine: '\n', nbsp: '\u00a0',
  period: '.', comma: ',', colon: ':', semi: ';', excl: '!', lowbar: '_',
  bsol: '\\', lpar: '(', rpar: ')', lsqb: '[', rsqb: ']', lcub: '{',
  rcub: '}', verbar: '|', commat: '@', dollar: '$', percnt: '%', plus: '+',
  equals: '=', ast: '*', grave: '`', hat: '^', tilde: '~'
};

function decodeCharacterReferences(value, { preserveUnknownNamedReferences = false } = {}) {
  return String(value).replace(
    /&#([0-9]{1,7});|&#[xX]([0-9a-fA-F]{1,6});|&([A-Za-z][A-Za-z0-9]+);/g,
    (match, decimal, hex, name) => {
      if (decimal || hex) {
        const code = Number.parseInt(decimal ?? hex, decimal ? 10 : 16);
        return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
          ? String.fromCodePoint(code) : '\uFFFD';
      }
      if (!Object.hasOwn(NAMED_CHARACTER_REFERENCES, name)) {
        if (preserveUnknownNamedReferences) return match;
        throw new Error(`unsupported named character reference in Page link: &${name};`);
      }
      return NAMED_CHARACTER_REFERENCES[name];
    }
  );
}

export function validatePageLinks(body, owner = 'Page') {
  if (typeof body !== 'string' || body.trim() === '') {
    throw new Error(`${owner} body must be non-empty Markdown source`);
  }
  if (containsRawHtml(body)) {
    throw new Error(`${owner}: raw HTML is not allowed in Page bodies`);
  }
  for (const link of collectMarkdownLinks(body)) {
    const label = link.textSegments
      .map((segment) => segment.literal
        ? segment.text
        : decodeCharacterReferences(segment.text, { preserveUnknownNamedReferences: true }))
      .join('');
    if (label.trim() === '') {
      throw new Error(`${owner}: link text must be non-empty`);
    }
    const href = decodeCharacterReferences(link.href);
    if (!/^https:\/\//i.test(href)) {
      throw new Error(`${owner}: Page links must be absolute HTTPS URLs with explicit authority and use credential-free HTTPS: ${link.href}`);
    }
    let url;
    try {
      url = new URL(href);
    } catch {
      throw new Error(`${owner}: Page links must be absolute HTTPS URLs: ${link.href}`);
    }
    if (url.protocol !== 'https:' || url.username || url.password) {
      throw new Error(`${owner}: Page links must be credential-free HTTPS URLs: ${link.href}`);
    }
    if (url.hostname === 'github.com') {
      let parts;
      try {
        parts = url.pathname.split('/').filter(Boolean).map((part) => decodeURIComponent(part).toLowerCase());
      } catch {
        throw new Error(`${owner}: GitHub Page link path must be valid percent-encoding: ${link.href}`);
      }
      if (parts[0] !== 'luceat-lux-vestra' || parts.length > 2) {
        throw new Error(`${owner}: GitHub Page links must target luceat-lux-vestra or one of its repositories: ${link.href}`);
      }
      const repository = parts[1]?.replace(/\.git$/, '');
      if (repository && PRIVATE_REPOSITORIES.has(repository)) {
        throw new Error(`${owner}: Page links must not target private repository ${parts[1]}`);
      }
      continue;
    }
    if (!ALLOWED_HOSTS.has(url.hostname)) {
      throw new Error(`${owner}: Page link host is not allowlisted: ${url.hostname}`);
    }
  }
}
