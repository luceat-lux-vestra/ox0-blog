#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const MANIFESTS = [
  'posts/github-actions-ci-optimization-measure-what-matters/article.json',
  'posts/request-scope-bean-context-boundary/article.json',
  'posts/rust-custom-allocators-oxidebatch-benchmark/article.json',
  'posts/technology-radar-vol35-measured-mutation-testing/article.json'
];
const EXPECTED_COUNT = MANIFESTS.length * 2;
const EXPECTED_LOCALES = 'en,ko-KR';
const BASELINE = 'a2bc8000a77d7a2dbd3a083505e94cdfe67aacf4';
const RUST_PUBLISHED_ASSET_SHA = '13292d470155ec8fb234bb0668a92f5a02fd4c5b';
const RUST_MANIFEST = 'posts/rust-custom-allocators-oxidebatch-benchmark/article.json';
const RUST_SCOPE = [
  'posts/rust-custom-allocators-oxidebatch-benchmark',
  'assets/articles/rust-custom-allocators-oxidebatch-benchmark'
];

class Failure extends Error {}
const stop = (type) => { throw new Failure(type); };

export function ghostGetOnly(adminUrl, fetch = globalThis.fetch) {
  const base = new URL(adminUrl);
  const pathname = `${base.pathname.replace(/\/+$/, '')}/ghost/api/admin/`;
  return (url, options = {}) => {
    const endpoint = new URL(url);
    const resource = endpoint.pathname.slice(pathname.length);
    if (endpoint.origin !== base.origin || !endpoint.pathname.startsWith(pathname)
      || endpoint.username || endpoint.password || endpoint.hash || (options.method ?? 'GET') !== 'GET'
      || options.body != null || !/^(?:tags\/|posts\/|posts\/[^/]+\/|(?:posts|pages)\/slug\/[^/]+\/)$/.test(resource)) {
      stop('GHOST_READ_BOUNDARY');
    }
    return fetch(endpoint, { ...options, redirect: 'error' });
  };
}

async function modules(repoRoot) {
  const load = (file) => import(pathToFileURL(path.join(repoRoot, 'src', file)));
  const [planning, ghost, host, control, state] = await Promise.all(
    ['article-planning.mjs', 'ghost-client.mjs', 'host-runtime.mjs', 'workflow-dispatch-control.mjs',
      'projection-managed-state.mjs'].map(load)
  );
  return { ...planning, ...ghost, ...host, ...control, ...state };
}

export function verifyRustSourceParity(repoRoot) {
  const git = (...args) => execFileSync('git', ['-C', repoRoot, ...args], {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']
  }).trim();
  try {
    if (git('rev-parse', 'HEAD') !== BASELINE || git('status', '--porcelain', '--untracked-files=all', '--', ...RUST_SCOPE)) {
      stop('HISTORIC_ASSET_SOURCE_MISMATCH');
    }
    // Compare the actual committed directory trees, including both article
    // locales, the manifest, and every checked-in article asset.
    git('diff', '--quiet', '--no-ext-diff', RUST_PUBLISHED_ASSET_SHA, BASELINE, '--', ...RUST_SCOPE);
  } catch {
    stop('HISTORIC_ASSET_SOURCE_MISMATCH');
  }
}

async function historicRustAssetPublisher(repoRoot, moduleRef, env) {
  if (moduleRef !== 'host/runtime.mjs') stop('HISTORIC_ASSET_SOURCE_MISMATCH');
  verifyRustSourceParity(repoRoot);
  const { createGitHubRawAssetPublisherFromEnvironment } = await import(
    pathToFileURL(path.join(repoRoot, 'host/github-raw-asset-publisher.mjs'))
  );
  return createGitHubRawAssetPublisherFromEnvironment({
    env: { ...env, OX0_ARTICLE_SOURCE_SHA: RUST_PUBLISHED_ASSET_SHA }
  });
}

function requireNoop(variant, seen) {
  const { ghost, sourceFingerprint } = variant;
  const observed = ghost?.observed;
  if (ghost?.operation !== 'noop' || ghost.currentStatus !== 'published' || ghost.desiredStatus !== 'published'
    || !observed || ghost.projectedSourceFingerprint !== sourceFingerprint
    || observed.projectedSourceFingerprint !== sourceFingerprint
    || seen.has(ghost.existingPostId)) {
    stop('NOT_EXACT_PUBLISHED_NOOP');
  }
  if (observed.tags.some((name) => ['#blog-list-ko', '#blog-list-en'].includes(name.toLowerCase()))) {
    stop('LOCALE_TAG_COLLISION');
  }
  return observed;
}

export async function runPreflight({ repoRoot, url, key, moduleRef, fetch, env = process.env } = {}) {
  try {
    if (!repoRoot || !url || !key || !moduleRef) stop('MISSING_RUNTIME_CONFIGURATION');
    const api = await modules(repoRoot);
    const hostRuntime = await api.loadHostRuntime({ repoRoot, moduleRef });
    const historicalAssetPublisher = await historicRustAssetPublisher(repoRoot, moduleRef, env);
    const raw = new api.GhostAdminClient({ url, key, fetchImpl: ghostGetOnly(url, fetch) });
    const client = Object.freeze({
      getPostsBySourceTag: raw.getPostsBySourceTag.bind(raw),
      getPostBySlug: raw.getPostBySlug.bind(raw),
      getPageBySlug: raw.getPageBySlug.bind(raw)
    });
    const seen = new Set();
    for (const manifest of MANIFESTS) {
      const plan = await api.planArticlePublication({
        manifestPath: path.join(repoRoot, manifest), action: 'publish', client, repoRoot, ...hostRuntime,
        assetPublisher: manifest === RUST_MANIFEST ? historicalAssetPublisher : hostRuntime.assetPublisher
      });
      if (!Array.isArray(plan.variants) || plan.variants.map(({ locale }) => locale).sort().join(',') !== EXPECTED_LOCALES) {
        stop('UNEXPECTED_VARIANT_SCOPE');
      }
      for (const variant of plan.variants) requireNoop(variant, seen);
      // This checks exact bound Ghost identity, timestamp and hash shapes, and
      // rejects nonconforming asset/feature-image plans before read-back.
      api.productionPublishModeForPlan(plan);
      for (const variant of plan.variants) {
        const observed = requireNoop(variant, seen);
        const { ghost, sourceFingerprint } = variant;
        const fresh = await raw.getPostById(ghost.existingPostId);
        api.assertProjectionManagedAndUnchanged(fresh, ghost.identityTags, { requireSourceFingerprint: true });
        const freshTags = fresh?.tags?.map((tag) => typeof tag === 'string' ? tag : tag.name);
        if (!fresh || fresh.id !== observed.postId || fresh.status !== 'published'
          || fresh.updated_at !== observed.updatedAt || fresh.slug !== observed.slug || fresh.slug !== ghost.slug
          || JSON.stringify(freshTags) !== JSON.stringify(observed.tags)
          || api.getProjectionSourceFingerprint(fresh) !== sourceFingerprint
          || api.getProjectionSyncHash(fresh) !== observed.syncHash) {
          stop('READBACK_CHANGED');
        }
        seen.add(fresh.id);
      }
    }
    if (seen.size !== EXPECTED_COUNT) stop('UNEXPECTED_VARIANT_SCOPE');
    return { verified: EXPECTED_COUNT, total: EXPECTED_COUNT };
  } catch (error) {
    const allowed = [
      'MISSING_RUNTIME_CONFIGURATION', 'GHOST_READ_BOUNDARY', 'UNEXPECTED_VARIANT_SCOPE',
      'NOT_EXACT_PUBLISHED_NOOP', 'LOCALE_TAG_COLLISION', 'READBACK_CHANGED', 'HISTORIC_ASSET_SOURCE_MISMATCH'
    ];
    const status = error instanceof Failure && allowed.includes(error.message)
      ? error.message
      : [401, 403].includes(error?.status) ? 'GHOST_AUTHORIZATION_FAILED' : 'PLAN_OR_READ_FAILED';
    return { verified: 0, total: EXPECTED_COUNT, status };
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const result = await runPreflight({
    repoRoot: process.argv[2] && path.resolve(process.argv[2]),
    url: process.env.GHOST_ADMIN_URL,
    key: process.env.GHOST_ADMIN_API_KEY,
    moduleRef: process.env.OX0_HOST_RUNTIME_MODULE
  });
  process.stdout.write(`Ghost tag preflight: ${result.verified}/${result.total} ${result.status ?? 'VERIFIED'}\n`);
  if (result.status) process.exitCode = 1;
}
