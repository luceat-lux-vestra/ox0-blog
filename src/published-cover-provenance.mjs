import path from 'node:path';
import { createHash } from 'node:crypto';
import { requireRootPublicationSiteOrigin } from './article-links.mjs';

const FINGERPRINT = /^sha256:[a-f0-9]{64}$/;
const validFingerprint = value => typeof value === 'string' && FINGERPRINT.test(value);
const MAX_DELIVERY_BYTES = 20 * 1024 * 1024;
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml']);
const verifiedTargets = new WeakMap();

function supportedAssetRef(ref) {
  return typeof ref === 'string' && ref.startsWith('assets/') && ref === path.posix.normalize(ref)
    && !ref.includes('\\') && !/[\x00-\x1f\x7f]/.test(ref)
    && ref.split('/').every(segment => segment && segment !== '.' && segment !== '..')
    && ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'].includes(path.posix.extname(ref).toLowerCase());
}

export function requireGhostCoverImageUrl(raw, articleUrl) {
  if (typeof raw !== 'string' || /[?#]/.test(raw)) throw Error('invalid reviewed cover URL');
  let image, article, decoded;
  try {
    image = new URL(raw);
    article = new URL(articleUrl);
    decoded = decodeURIComponent(image.pathname);
  } catch {
    throw Error('invalid reviewed cover URL');
  }
  // The known-cover path is deliberately for the existing Ghost site's own
  // exact reviewed response, never a caller-chosen host or arbitrary URL.
  if (image.protocol !== 'https:' || image.href !== raw || image.username || image.password
    || image.origin !== article.origin || !decoded.startsWith('/content/images/')
    || /%2f|%5c/i.test(image.pathname) || /[\\%?#\x00-\x1f\x7f]/.test(decoded)
    || decoded.split('/').slice(1).some(segment => !segment || segment === '.' || segment === '..')) {
    throw Error('invalid reviewed cover URL');
  }
  return image;
}

export function normalizeKnownCoverBinding(value, articleUrl) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== 4
    || !['ref', 'sourceFingerprint', 'publicUrl', 'deliveryFingerprint'].every(key => Object.hasOwn(value, key))
    || !supportedAssetRef(value.ref) || !validFingerprint(value.sourceFingerprint)
    || !validFingerprint(value.deliveryFingerprint)) {
    throw Error('invalid reviewed cover provenance');
  }
  requireGhostCoverImageUrl(value.publicUrl, articleUrl);
  return Object.freeze({ ref: value.ref, sourceFingerprint: value.sourceFingerprint,
    publicUrl: value.publicUrl, deliveryFingerprint: value.deliveryFingerprint });
}

function localCoverEvidence(prepared, root) {
  const raw = prepared?.projection?.featureImage;
  if (!raw || /^https:\/\//.test(raw)) return null;
  if (!root || !path.isAbsolute(raw)) throw Error('local cover source path is not bound');
  const ref = path.relative(root, raw).split(path.sep).join('/');
  const fingerprint = prepared.projection.featureImageFingerprint;
  if (!supportedAssetRef(ref) || !validFingerprint(fingerprint)) {
    throw Error('local cover source evidence is missing');
  }
  return { ref, fingerprint };
}

async function verifyDelivery(proof, fetchImpl) {
  const response = await fetchImpl(proof.publicUrl, {
    method: 'GET', credentials: 'omit', redirect: 'error', cache: 'no-store',
    signal: AbortSignal.timeout(15000)
  });
  const type = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
  const declared = response.headers.get('content-length');
  if (response.status !== 200 || response.headers.has('content-range') || response.redirected
    || response.url !== proof.publicUrl || !IMAGE_TYPES.has(type)
    || !response.body || (declared != null && (!/^\d+$/.test(declared) || Number(declared) > MAX_DELIVERY_BYTES))) {
    try { await response.body?.cancel(); } catch { /* an invalid response remains invalid */ }
    throw Error('reviewed cover delivery unavailable or unsafe');
  }
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.byteLength;
    if (bytes > MAX_DELIVERY_BYTES) throw Error('reviewed cover delivery exceeds bound');
    hash.update(chunk);
  }
  if (!bytes || 'sha256:' + hash.digest('hex') !== proof.deliveryFingerprint) {
    throw Error('reviewed cover delivery fingerprint mismatch');
  }
}

export async function verifyUnchangedKnownCover({ prior, priorRoot, desired, repoRoot, binding, client, fetchImpl = globalThis.fetch }) {
  const oldImage = localCoverEvidence(prior, priorRoot);
  const newImage = localCoverEvidence(desired, repoRoot);
  if (!oldImage && !newImage && !binding?.featureImage) return null;
  // Initial publication, missing evidence, removal, different ref or different
  // source bytes keeps the former fail-closed behavior. A separately reviewed
  // change is not a same-cover revision.
  if (!oldImage || !newImage || !binding?.featureImage
    || oldImage.ref !== newImage.ref || oldImage.fingerprint !== newImage.fingerprint) {
    throw Error('LOCAL_FEATURE_IMAGE_REQUIRES_PROVENANCE');
  }
  const proof = normalizeKnownCoverBinding(binding.featureImage, binding.publicUrl);
  if (proof.ref !== oldImage.ref || proof.sourceFingerprint !== oldImage.fingerprint) {
    throw Error('reviewed cover source fingerprint or ref mismatch');
  }
  const siteOrigin = requireRootPublicationSiteOrigin(await client.getPublicationSiteOrigin());
  const url = requireGhostCoverImageUrl(proof.publicUrl, binding.publicUrl);
  if (url.origin !== new URL(siteOrigin).origin) throw Error('reviewed cover origin differs from current Ghost site');
  await verifyDelivery(proof, fetchImpl);
  // Proof is scoped to precisely the two prepared projections and cannot be
  // reused to authorize other prepared payloads after a recompile.
  verifiedTargets.set(proof, new Map([prior, desired].map(v => [v, {
    featureImage: v.projection.featureImage, fingerprint: v.projection.featureImageFingerprint
  }])));
  return proof;
}

export function verifiedKnownCoverUrl(prepared, proof) {
  const target = proof && verifiedTargets.get(proof)?.get(prepared);
  if (!target || target.featureImage !== prepared?.projection?.featureImage
    || target.fingerprint !== prepared?.projection?.featureImageFingerprint) {
    throw Error('LOCAL_FEATURE_IMAGE_REQUIRES_PROVENANCE');
  }
  return proof.publicUrl;
}
