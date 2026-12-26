#!/usr/bin/env node
import { GhostAdminClient } from '../src/ghost-client.mjs';
import { adoptPagePublication } from '../src/page-publication.mjs';
import { assertLocalPageConfirmation } from '../src/page-local-confirmation.mjs';
const [manifestRef, ...extra] = process.argv.slice(2);
if (!manifestRef || extra.length > 0) throw new Error('usage: node scripts/adopt-page.mjs <pages/.../page.json>');
assertLocalPageConfirmation({
  operation: 'adopt',
  manifestRef,
  confirmation: process.env.OX0_PAGE_ADOPT_CONFIRMATION ?? ''
});
const url = process.env.GHOST_ADMIN_URL; const key = process.env.GHOST_ADMIN_API_KEY;
if (!url || !key) throw new Error('GHOST_ADMIN_URL and GHOST_ADMIN_API_KEY are required');
const result = await adoptPagePublication({
  manifestPath: manifestRef,
  locale: process.env.OX0_PAGE_ADOPT_LOCALE || 'en',
  ghostPageId: process.env.OX0_PAGE_GHOST_ID,
  expectedUpdatedAt: process.env.OX0_PAGE_EXPECTED_UPDATED_AT,
  ghostSlug: process.env.OX0_PAGE_GHOST_SLUG,
  client: new GhostAdminClient({ url, key }),
  repoRoot: process.cwd()
});
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
