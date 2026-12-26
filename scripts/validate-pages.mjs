#!/usr/bin/env node
import { validateArticleRepository } from '../src/article-validation.mjs';
import { evaluatePageBundle } from '../src/page-publication.mjs';
import { validatePageRepository } from '../src/page-validation.mjs';

try {
  const args = process.argv.slice(2);
  let ready = false;
  if (args[0] === '--ready') { ready = true; args.shift(); }
  if (args.length > 1) throw new Error(`unknown option: ${args[1]}`);
  const selected = args[0] ?? null;
  if (selected && !/^pages\/[^/]+\/page\.json$/.test(selected)) {
    throw new Error('selected Page manifest must be pages/<page>/page.json');
  }
  const articles = await validateArticleRepository(process.cwd());
  let pages = await validatePageRepository(process.cwd(), { articles });
  if (selected) {
    pages = pages.filter((page) => page.repositoryPath === selected);
    if (pages.length !== 1) throw new Error(`Page manifest not found: ${selected}`);
  }
  const summary = pages.map((page) => {
    const evaluation = evaluatePageBundle(page);
    if (ready && (evaluation.translation.state !== 'SYNCED' || evaluation.readiness.state !== 'READY')) {
      throw new Error(`Page is not READY+SYNCED: ${page.repositoryPath} (${evaluation.readiness.state}/${evaluation.translation.state})`);
    }
    return {
      manifest: page.repositoryPath,
      pageId: page.manifest.pageId,
      translation: evaluation.translation.state,
      readiness: evaluation.readiness.state,
      variants: page.variants.map((variant) => ({ locale: variant.locale, slug: variant.slug }))
    };
  });
  process.stdout.write(`${JSON.stringify({ count: summary.length, pages: summary }, null, 2)}\n`);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
