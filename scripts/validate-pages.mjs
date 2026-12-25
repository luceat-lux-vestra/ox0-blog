#!/usr/bin/env node
import { validateArticleRepository } from '../src/article-validation.mjs';
import { validatePageRepository } from '../src/page-validation.mjs';

try {
  const args = process.argv.slice(2);
  if (args.length > 0) throw new Error(`unknown option: ${args[0]}`);
  const articles = await validateArticleRepository(process.cwd());
  const pages = await validatePageRepository(process.cwd(), { articles });
  const summary = pages.map((page) => ({
    manifest: page.repositoryPath,
    pageId: page.manifest.pageId,
    variants: page.variants.map((variant) => ({
      locale: variant.locale,
      slug: variant.slug
    }))
  }));
  process.stdout.write(`${JSON.stringify({ count: summary.length, pages: summary }, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
