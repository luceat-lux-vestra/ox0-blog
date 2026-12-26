#!/usr/bin/env node
import { GhostAdminClient } from '../src/ghost-client.mjs';
import { adoptPagePublication, planPagePublication, synchronizePagePublication } from '../src/page-publication.mjs';

const [manifestRef, ...extra] = process.argv.slice(2);
if (!manifestRef || extra.length > 0) throw new Error('usage: node scripts/workflow-dispatch-page.mjs <pages/.../page.json>');
if (process.env.GITHUB_ACTIONS !== 'true' || process.env.GITHUB_EVENT_NAME !== 'workflow_dispatch') {
  throw new Error('Page Ghost operation requires workflow_dispatch');
}
if (process.env.GITHUB_REF !== 'refs/heads/main') throw new Error('Page Ghost operation may run only from main');
const sourceSha = process.env.OX0_PAGE_SOURCE_SHA;
if (!/^[0-9a-f]{40}$/.test(sourceSha ?? '') || process.env.GITHUB_SHA !== sourceSha) {
  throw new Error('OX0_PAGE_SOURCE_SHA must equal exact workflow_dispatch main SHA');
}
if (!/^pages\/[^/]+\/page\.json$/.test(manifestRef)) throw new Error('manifest must be pages/<page>/page.json');
const operation = process.env.OX0_PAGE_OPERATION;
if (!['plan-draft', 'draft', 'plan-publish', 'publish', 'adopt'].includes(operation)) {
  throw new Error('OX0_PAGE_OPERATION must be plan-draft, draft, plan-publish, publish, or adopt');
}
const confirmation = process.env.OX0_PAGE_CONFIRMATION ?? '';
if (operation === 'publish' && confirmation !== `publish:${manifestRef}@${sourceSha}`) {
  throw new Error('publish confirmation must be publish:<manifest>@<source_sha>');
}
if (operation === 'adopt' && confirmation !== `adopt:${manifestRef}@${sourceSha}`) {
  throw new Error('adopt confirmation must be adopt:<manifest>@<source_sha>');
}
if (!['publish', 'adopt'].includes(operation) && confirmation !== '') {
  throw new Error('confirmation is only valid for publish or adopt');
}
const url = process.env.GHOST_ADMIN_URL; const key = process.env.GHOST_ADMIN_API_KEY;
if (!url || !key) throw new Error('GHOST_ADMIN_URL and GHOST_ADMIN_API_KEY are required');
const client = new GhostAdminClient({ url, key });
const common = { manifestPath: manifestRef, client, repoRoot: process.cwd() };
let result;
if (operation === 'plan-draft' || operation === 'plan-publish') {
  result = { status: 'PLANNED', operation, plan: await planPagePublication({ ...common, action: operation === 'plan-publish' ? 'publish' : 'draft' }) };
} else if (operation === 'draft' || operation === 'publish') {
  result = { operation, ...(await synchronizePagePublication({ ...common, action: operation })) };
} else {
  result = { operation, ...(await adoptPagePublication({
    ...common,
    locale: process.env.OX0_PAGE_ADOPT_LOCALE || 'en',
    ghostPageId: process.env.OX0_PAGE_GHOST_ID,
    expectedUpdatedAt: process.env.OX0_PAGE_EXPECTED_UPDATED_AT,
    ghostSlug: process.env.OX0_PAGE_GHOST_SLUG
  })) };
}
process.stdout.write(`${JSON.stringify({ sourceSha, ...result }, null, 2)}\n`);
