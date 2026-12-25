import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { evaluateArticleBundle } from './article-evaluation.mjs';
import { collectMarkdownLinks, managedArticleRoute, validateArticleLinks } from './article-links.mjs';
import { loadArticleManifest, readArticleManifestIdentityDocument } from './article-manifest.mjs';
import { MarkedCompiler } from './compiler/marked-compiler.mjs';

async function requirePostsRoot(repoRoot) {
  const postsRoot = path.resolve(repoRoot, 'posts');
  let stat;
  try { stat = await lstat(postsRoot); } catch (error) {
    if (error?.code === 'ENOENT') throw new Error(`posts/ root does not exist: ${postsRoot}`);
    throw error;
  }
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error(`posts/ root must be a real directory (symlinks are not allowed): ${postsRoot}`);
  }
  return postsRoot;
}

async function collectManifestFiles(dir, repoRoot) {
  const entries = await readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const manifests = [];
  for (const entry of entries) {
    const absolute = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`symlinks are not allowed under posts/: ${path.relative(repoRoot, absolute)}`);
    }
    if (entry.name.toLowerCase() === 'article.json') {
      if (entry.name !== 'article.json') {
        throw new Error(`Article manifest filename must use exact lowercase article.json: ${path.relative(repoRoot, absolute)}`);
      }
      if (!entry.isFile()) {
        throw new Error(`Article manifest must be a regular file: ${path.relative(repoRoot, absolute)}`);
      }
      manifests.push(absolute);
      continue;
    }
    if (entry.isDirectory()) {
      manifests.push(...await collectManifestFiles(absolute, repoRoot));
    }
  }
  return manifests;
}

function isInside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative !== ''
    && relative !== '..'
    && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative);
}

function assertNonOverlappingArticleDirectories(manifests, repoRoot) {
  const directories = manifests.map((manifest) => path.dirname(manifest));
  for (let outer = 0; outer < directories.length; outer += 1) {
    for (let inner = outer + 1; inner < directories.length; inner += 1) {
      const left = directories[outer];
      const right = directories[inner];
      if (isInside(left, right) || isInside(right, left)) {
        throw new Error(
          `nested Article bundles are not allowed: ${path.relative(repoRoot, left)} and ${path.relative(repoRoot, right)}`
        );
      }
    }
  }
}

async function collectArticleMarkdownFiles(dir, repoRoot) {
  const entries = await readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const files = [];
  for (const entry of entries) {
    const absolute = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`symlinks are not allowed under posts/: ${path.relative(repoRoot, absolute)}`);
    }
    if (entry.isDirectory()) {
      files.push(...await collectArticleMarkdownFiles(absolute, repoRoot));
      continue;
    }
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue;
    if (!entry.name.endsWith('.md')) {
      throw new Error(`Article Markdown source extension must be lowercase .md: ${path.relative(repoRoot, absolute)}`);
    }
    files.push(path.resolve(absolute));
  }
  return files;
}

async function assertArticleMarkdownOwnership(article, repoRoot) {
  const markdownFiles = await collectArticleMarkdownFiles(article.articleDir, repoRoot);
  const claimed = new Set(
    article.bundle.article.variants.map((variant) => path.resolve(variant.sourcePath))
  );
  for (const file of markdownFiles) {
    if (!claimed.has(file)) {
      throw new Error(`Article bundle contains unclaimed Markdown source: ${path.relative(repoRoot, file)}`);
    }
  }
}

export async function collectArticleManifestPaths(repoRoot = process.cwd()) {
  const root = path.resolve(repoRoot);
  const postsRoot = await requirePostsRoot(root);
  const manifests = await collectManifestFiles(postsRoot, root);
  assertNonOverlappingArticleDirectories(manifests, root);
  return manifests.map((absolute) => path.relative(root, absolute).split(path.sep).join('/'));
}

function rememberUnique(map, value, owner, label) {
  const prior = map.get(value);
  if (prior) throw new Error(`duplicate ${label} ${value}: ${prior} and ${owner}`);
  map.set(value, owner);
}

function normalizeRequested(requested) {
  if (requested == null) return [];
  if (!Array.isArray(requested) || requested.some((item) => typeof item !== 'string' || item.trim() === '')) {
    throw new Error('requested Article manifests must be an array of non-empty repository-relative paths');
  }
  return requested.map((item) => item.replaceAll('\\', '/'));
}

function identityToken(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

function identityClaims(document, repositoryPath) {
  const articleId = identityToken(document?.articleId);
  const variants = Array.isArray(document?.variants) ? document.variants : [];
  return {
    repositoryPath,
    articleId,
    variants: variants.map((variant) => ({
      variantId: identityToken(variant?.variantId),
      slug: identityToken(variant?.slug)
    }))
  };
}

// The targeted publication path validates only the requested source's links
// and their direct target identities. Global CI still validates every bundle.
// Read lightweight manifest claims for duplicate detection; never attempt to
// compile/evaluate unrelated bodies or their assets/review evidence.
export async function validateTargetedArticleLinks({ repoRoot, loaded, locales }) {
  const root = path.resolve(repoRoot);
  const repositoryPath = path.relative(root, loaded.manifestPath).split(path.sep).join('/');
  const source = { ...loaded, repositoryPath };
  const variants = source.bundle.article.variants.filter((variant) => locales.includes(variant.locale));
  const routes = variants.flatMap((variant) => collectMarkdownLinks(variant.body)
    .map((link) => managedArticleRoute(link.href)).filter(Boolean));
  if (routes.length === 0) return;

  const requestedSlugs = new Set(routes.map((route) => route.slug));
  const manifestPaths = await collectArticleManifestPaths(root);
  if (!manifestPaths.includes(repositoryPath)) {
    throw new Error(`target Article manifest not found under posts/: ${repositoryPath}`);
  }
  await assertArticleMarkdownOwnership(source, root);
  const claims = [];
  for (const ref of manifestPaths) {
    const document = ref === repositoryPath
      ? source.bundle.article
      : await readArticleManifestIdentityDocument({ manifestPath: path.resolve(root, ...ref.split('/')), repoRoot: root });
    claims.push(identityClaims(document, ref));
  }
  const relevantClaims = claims.filter((claim) => claim.repositoryPath === repositoryPath
    || claim.variants.some((variant) => requestedSlugs.has(variant.slug)));
  const articleIds = new Set(relevantClaims.map((claim) => claim.articleId).filter(Boolean));
  const variantIds = new Set(relevantClaims.flatMap((claim) => claim.variants.map((variant) => variant.variantId)).filter(Boolean));
  const slugs = new Set(relevantClaims.flatMap((claim) => claim.variants.map((variant) => variant.slug)).filter(Boolean));
  const usedArticleIds = new Map();
  const usedVariantIds = new Map();
  const usedSlugs = new Map();
  for (const claim of claims) {
    if (articleIds.has(claim.articleId)) rememberUnique(usedArticleIds, claim.articleId, claim.repositoryPath, 'articleId');
    for (const variant of claim.variants) {
      if (variantIds.has(variant.variantId)) rememberUnique(usedVariantIds, variant.variantId, claim.repositoryPath, 'variantId');
      if (slugs.has(variant.slug)) rememberUnique(usedSlugs, variant.slug, claim.repositoryPath, 'slug');
    }
  }

  const targets = [source];
  for (const claim of relevantClaims) {
    if (claim.repositoryPath === repositoryPath) continue;
    const target = await loadArticleManifest({
      manifestPath: path.resolve(root, ...claim.repositoryPath.split('/')),
      repoRoot: root
    });
    // A target manifest may have changed after metadata discovery. Do not
    // validate against stale identity/duplicate evidence.
    if (JSON.stringify(identityClaims(target.bundle.article, claim.repositoryPath)) !== JSON.stringify(claim)) {
      throw new Error(`Article link target identity changed during planning: ${claim.repositoryPath}`);
    }
    await assertArticleMarkdownOwnership(target, root);
    targets.push({ ...target, repositoryPath: claim.repositoryPath });
  }
  const requestedSource = {
    ...source,
    bundle: { ...source.bundle, article: { ...source.bundle.article, variants } }
  };
  validateArticleLinks(targets, { sources: [requestedSource] });
}

export async function validateArticleRepository(
  repoRoot = process.cwd(),
  {
    requested = [],
    compiler = new MarkedCompiler(),
    projectContext = {},
    requireReady = false
  } = {}
) {
  if (typeof requireReady !== 'boolean') throw new Error('requireReady must be boolean');
  const root = path.resolve(repoRoot);
  const manifestPaths = await collectArticleManifestPaths(root);
  const articles = [];

  for (const manifestPath of manifestPaths) {
    const loaded = await loadArticleManifest({
      manifestPath: path.resolve(root, ...manifestPath.split('/')),
      repoRoot: root
    });
    await assertArticleMarkdownOwnership(loaded, root);
    const evaluation = await evaluateArticleBundle({
      bundle: loaded.bundle,
      compiler,
      repoRoot: root,
      projectContext,
      publicationByLocale: loaded.publicationByLocale,
      claimProof: loaded.claimProof
    });
    articles.push({ ...loaded, evaluation, repositoryPath: manifestPath });
  }

  const articleIds = new Map();
  const variantIds = new Map();
  const slugs = new Map();
  for (const article of articles) {
    rememberUnique(articleIds, article.bundle.article.articleId, article.repositoryPath, 'articleId');
    for (const variant of article.bundle.article.variants) {
      const owner = `${article.repositoryPath}#${variant.locale}`;
      rememberUnique(variantIds, variant.variantId, owner, 'variantId');
      rememberUnique(slugs, variant.slug, owner, 'slug');
    }

    if (requireReady) {
      if (article.evaluation.translation.state !== 'SYNCED') {
        throw new Error(`Article translation is not SYNCED: ${article.repositoryPath} (${article.evaluation.translation.state})`);
      }
      if (article.evaluation.readiness.state !== 'READY') {
        const reason = article.evaluation.readiness.reason
          ? `:${article.evaluation.readiness.reason}`
          : '';
        throw new Error(
          `Article readiness is not READY: ${article.repositoryPath} (${article.evaluation.readiness.state}${reason})`
        );
      }
    }
  }

  validateArticleLinks(articles);

  const wanted = normalizeRequested(requested);
  if (wanted.length === 0) return articles;
  if (new Set(wanted).size !== wanted.length) throw new Error('requested Article manifests must not contain duplicates');
  const byPath = new Map(articles.map((article) => [article.repositoryPath, article]));
  const missing = wanted.filter((item) => !byPath.has(item));
  if (missing.length > 0) throw new Error(`requested Article manifest not found under posts/: ${missing.join(', ')}`);
  return wanted.map((item) => byPath.get(item));
}
