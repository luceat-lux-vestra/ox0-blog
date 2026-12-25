import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { normalizePageManifest, validatePageLinks } from './page-bundle.mjs';
import { parseStrictJson } from './strict-json.mjs';

async function pagesRoot(repoRoot) {
  const root = path.resolve(repoRoot, 'pages');
  try {
    const stat = await lstat(root);
    if (!stat.isDirectory() || stat.isSymbolicLink()) {
      throw new Error(`pages/ root must be a real directory (symlinks are not allowed): ${root}`);
    }
    return root;
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

async function collectFiles(dir, repoRoot) {
  const entries = await readdir(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
  const manifests = [];
  const markdown = [];
  for (const entry of entries) {
    const absolute = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`symlinks are not allowed under pages/: ${path.relative(repoRoot, absolute)}`);
    }
    if (entry.isDirectory()) {
      const nested = await collectFiles(absolute, repoRoot);
      manifests.push(...nested.manifests);
      markdown.push(...nested.markdown);
      continue;
    }
    if (!entry.isFile()) continue;
    if (entry.name.toLowerCase() === 'page.json') {
      if (entry.name !== 'page.json') {
        throw new Error(`Page manifest filename must use exact lowercase page.json: ${path.relative(repoRoot, absolute)}`);
      }
      manifests.push(absolute);
    }
    if (entry.name.toLowerCase().endsWith('.md')) {
      if (!entry.name.endsWith('.md')) {
        throw new Error(`Page Markdown source extension must be lowercase .md: ${path.relative(repoRoot, absolute)}`);
      }
      markdown.push(path.resolve(absolute));
    }
  }
  return { manifests, markdown };
}

function isInside(parent, candidate) {
  const relative = path.relative(parent, candidate);
  return relative !== ''
    && relative !== '..'
    && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative);
}

function rememberUnique(map, value, owner, label) {
  const prior = map.get(value);
  if (prior) throw new Error(`duplicate ${label} ${value}: ${prior} and ${owner}`);
  map.set(value, owner);
}

export async function validatePageRepository(repoRoot = process.cwd(), { articles = [] } = {}) {
  const root = path.resolve(repoRoot);
  const pages = await pagesRoot(root);
  if (!pages) return [];

  const { manifests, markdown } = await collectFiles(pages, root);
  const directories = manifests.map((manifest) => path.dirname(manifest));
  for (let outer = 0; outer < directories.length; outer += 1) {
    for (let inner = outer + 1; inner < directories.length; inner += 1) {
      if (isInside(directories[outer], directories[inner]) || isInside(directories[inner], directories[outer])) {
        throw new Error(
          `nested Page bundles are not allowed: ${path.relative(root, directories[outer])} and ${path.relative(root, directories[inner])}`
        );
      }
    }
  }

  const loaded = [];
  const claimed = new Set();
  for (const manifestPath of manifests) {
    const repositoryPath = path.relative(root, manifestPath).split(path.sep).join('/');
    let raw;
    try {
      raw = parseStrictJson(await readFile(manifestPath, 'utf8'));
    } catch (error) {
      throw new Error(`failed to parse Page manifest ${repositoryPath}: ${error.message}`);
    }
    const manifest = normalizePageManifest(raw);
    const pageDir = path.dirname(manifestPath);
    const variants = [];
    for (const variant of manifest.variants) {
      const sourcePath = path.resolve(pageDir, variant.source);
      const stat = await lstat(sourcePath).catch((error) => {
        if (error?.code === 'ENOENT') {
          throw new Error(`Page variant source does not exist: ${repositoryPath}#${variant.locale} ${variant.source}`);
        }
        throw error;
      });
      if (!stat.isFile() || stat.isSymbolicLink()) {
        throw new Error(`Page variant source must be a regular file: ${repositoryPath}#${variant.locale}`);
      }
      const body = await readFile(sourcePath, 'utf8');
      validatePageLinks(body, `${repositoryPath}#${variant.locale}`);
      claimed.add(sourcePath);
      variants.push({ ...variant, body, sourcePath });
    }
    loaded.push({ manifestPath, pageDir, repositoryPath, manifest, variants });
  }

  for (const file of markdown) {
    if (!claimed.has(file)) {
      throw new Error(`pages/ Markdown must belong to a Page manifest: ${path.relative(root, file)}`);
    }
  }

  const ids = new Map();
  const variantIds = new Map();
  const slugs = new Map();
  for (const article of articles) {
    rememberUnique(ids, article.bundle.article.articleId, article.repositoryPath, 'article/page id');
    for (const variant of article.bundle.article.variants) {
      const owner = `${article.repositoryPath}#${variant.locale}`;
      rememberUnique(variantIds, variant.variantId, owner, 'variantId');
      rememberUnique(slugs, variant.slug, owner, 'slug');
    }
  }
  for (const page of loaded) {
    rememberUnique(ids, page.manifest.pageId, page.repositoryPath, 'article/page id');
    for (const variant of page.variants) {
      const owner = `${page.repositoryPath}#${variant.locale}`;
      rememberUnique(variantIds, variant.variantId, owner, 'variantId');
      rememberUnique(slugs, variant.slug, owner, 'slug');
    }
  }

  return loaded;
}
