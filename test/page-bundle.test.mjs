import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePageManifest, validatePageLinks } from '../src/page-bundle.mjs';

function publication() {
  return {
    tags: [],
    featureImage: null,
    featureImageAlt: null,
    featured: false,
    visibility: 'public',
    canonicalUrl: null
  };
}

function manifest() {
  return {
    version: 1,
    pageId: 'projects',
    requiredLocales: ['ko-KR', 'en'],
    variants: [
      {
        variantId: 'projects-ko',
        locale: 'ko-KR',
        source: 'ko-KR.md',
        title: '프로젝트',
        excerpt: '프로젝트 목록',
        slug: 'projects-ko',
        publication: publication()
      },
      {
        variantId: 'projects-en',
        locale: 'en',
        source: 'en.md',
        title: 'Projects',
        excerpt: 'Project index',
        slug: 'projects',
        publication: publication()
      }
    ],
    translationCheckpoint: null,
    readiness: { epoch: 0, checkpoint: null, invalidations: [] }
  };
}

test('page manifest accepts bilingual bundle', () => {
  const normalized = normalizePageManifest(manifest());
  assert.equal(normalized.pageId, 'projects');
  assert.deepEqual(normalized.requiredLocales, ['ko-KR', 'en']);
  assert.equal(normalized.variants.length, 2);
});

test('page manifest rejects English-only requiredLocales', () => {
  const value = manifest();
  value.requiredLocales = ['en'];
  assert.throws(() => normalizePageManifest(value), /bilingual Pages are mandatory/);
});

test('page manifest rejects unknown fields and featured pages', () => {
  const extra = manifest();
  extra.status = 'published';
  assert.throws(() => normalizePageManifest(extra), /unsupported field: status/);
  const featured = manifest();
  featured.variants[0].publication.featured = true;
  assert.throws(() => normalizePageManifest(featured), /featured must be false/);
});

test('page links accept allowlisted HTTPS hosts', () => {
  validatePageLinks([
    '[Source](https://github.com/luceat-lux-vestra/ox0-blog)',
    '[Marketplace](https://plugins.jetbrains.com/plugin/31121-markflow)',
    '[EK](https://ek.ox0.uk/)'
  ].join('\n'));
});

test('page links reject private repositories, relative links, and other hosts', () => {
  assert.throws(
    () => validatePageLinks('[EG](https://github.com/luceat-lux-vestra/engineering-governance)'),
    /private repository/
  );
  assert.throws(() => validatePageLinks('[Local](/projects/)'), /absolute HTTPS/);
  assert.throws(() => validatePageLinks('[Other](https://example.com/)'), /not allowlisted/);
  assert.throws(() => validatePageLinks('[HTTP](http://ox0.uk/)'), /credential-free HTTPS/);
  assert.throws(
    () => validatePageLinks('[R2A](https://github.com/luceat-lux-vestra/Research-To-Action)'),
    /private repository/
  );
  assert.throws(() => validatePageLinks('[Relative](https:ox0.uk/projects)'), /explicit authority/);
  assert.throws(() => validatePageLinks('[&#32;](https://ox0.uk/)'), /link text must be non-empty/);
  assert.throws(
    () => validatePageLinks('[EG](https://github.com/luceat-lux-vestra/engineering&#45;governance)'),
    /private repository/
  );
  assert.throws(
    () => validatePageLinks('[EG](https://github.com/luceat-lux-vestra/engineering-governance.git)'),
    /private repository/
  );
  assert.throws(
    () => validatePageLinks('[R2A](https://github.com/luceat-lux-vestra/research-to-action.git)'),
    /private repository/
  );
  assert.throws(
    () => validatePageLinks('<a href="https://github.com/luceat-lux-vestra/engineering-governance">EG</a>'),
    /raw HTML is not allowed/
  );
  validatePageLinks('[Source](https://github.com/luceat-lux-vestra/ox0-blog.git)');
  assert.throws(() => validatePageLinks('[&nbsp;](https://ox0.uk/)'), /link text must be non-empty/);
  validatePageLinks('[Copyright &copy; 2026](https://ox0.uk/)');
  validatePageLinks('[Caf&eacute;](https://ox0.uk/)');
  validatePageLinks('[Before &mdash; after](https://ox0.uk/)');
  assert.throws(() => validatePageLinks('[   ](https://ox0.uk/)'), /link text must be non-empty/);
  assert.throws(() => validatePageLinks('[&Tab;&NewLine;](https://ox0.uk/)'), /link text must be non-empty/);
  assert.throws(() => validatePageLinks('[` `](https://ox0.uk/)'), /link text must be non-empty/);
  validatePageLinks('[`code`](https://ox0.uk/)');
  validatePageLinks('[`&nbsp;`](https://ox0.uk/)');
  validatePageLinks('[`&#32;`](https://ox0.uk/)');
  validatePageLinks('[&**nbsp**;](https://ox0.uk/)');
  assert.throws(
    () => validatePageLinks('[Label](https://ox0.uk/?q=&constructor;)'),
    /unsupported named character reference/
  );
  assert.throws(
    () => validatePageLinks('[EG](https://github.com/luceat-lux-vestra/engineering-governance&period;git)'),
    /private repository/
  );
  assert.throws(
    () => validatePageLinks('[EG](https://github.com/luceat-lux-vestra/engineering&unknownentity;governance)'),
    /unsupported named character reference/
  );
});

test('page manifest rejects malformed checkpoint evidence', () => {
  const translation = manifest();
  translation.translationCheckpoint = { status: 'SYNCED' };
  assert.throws(() => normalizePageManifest(translation));
  const readiness = manifest();
  readiness.readiness = { epoch: 0, checkpoint: { reviewedEpoch: 5 }, invalidations: [null] };
  assert.throws(() => normalizePageManifest(readiness));
});
