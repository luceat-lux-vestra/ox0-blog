import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { validatePageRepository } from '../src/page-validation.mjs';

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

function manifest(slug = 'projects') {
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
        slug: `${slug}-ko`,
        publication: publication()
      },
      {
        variantId: 'projects-en',
        locale: 'en',
        source: 'en.md',
        title: 'Projects',
        excerpt: 'Project index',
        slug,
        publication: publication()
      }
    ],
    translationCheckpoint: null,
    readiness: { epoch: 0, checkpoint: null, invalidations: [] }
  };
}

async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ox0-page-validation-'));
  await mkdir(path.join(root, 'pages', 'projects'), { recursive: true });
  await writeFile(path.join(root, 'pages', 'projects', 'en.md'), '# Projects\n\n[Source](https://github.com/luceat-lux-vestra/ox0-blog)\n', 'utf8');
  await writeFile(path.join(root, 'pages', 'projects', 'ko-KR.md'), '# 프로젝트\n', 'utf8');
  await writeFile(
    path.join(root, 'pages', 'projects', 'page.json'),
    `${JSON.stringify(manifest(), null, 2)}\n`,
    'utf8'
  );
  return root;
}

test('page validation accepts a claimed bilingual bundle', async () => {
  const root = await fixture();
  const pages = await validatePageRepository(root);
  assert.equal(pages.length, 1);
  assert.equal(pages[0].manifest.pageId, 'projects');
});

test('page validation allows a missing pages directory', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ox0-page-validation-empty-'));
  assert.deepEqual(await validatePageRepository(root), []);
});

test('page validation rejects unclaimed Markdown', async () => {
  const root = await fixture();
  await writeFile(path.join(root, 'pages', 'legacy.md'), '# Legacy\n', 'utf8');
  await assert.rejects(
    validatePageRepository(root),
    /pages\/ Markdown must belong to a Page manifest: pages\/legacy\.md/
  );
});

test('page validation rejects slug collision with an Article', async () => {
  const root = await fixture();
  const articles = [{
    repositoryPath: 'posts/article/article.json',
    bundle: {
      article: {
        articleId: 'article-one',
        variants: [{ variantId: 'article-one-en', locale: 'en', slug: 'projects' }]
      }
    }
  }];
  await assert.rejects(
    validatePageRepository(root, { articles }),
    /duplicate slug projects/
  );
});
