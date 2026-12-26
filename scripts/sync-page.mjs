#!/usr/bin/env node
import { GhostAdminClient } from '../src/ghost-client.mjs';
import { synchronizePagePublication } from '../src/page-publication.mjs';
import { assertLocalPageConfirmation } from '../src/page-local-confirmation.mjs';
const [manifestRef, action, ...extra] = process.argv.slice(2);
if (!manifestRef || !action || extra.length > 0) throw new Error('usage: node scripts/sync-page.mjs <pages/.../page.json> <draft|publish>');
if (!['draft', 'publish'].includes(action)) throw new Error('action must be draft or publish');
assertLocalPageConfirmation({
  operation: action,
  manifestRef,
  confirmation: process.env.OX0_PAGE_PUBLISH_CONFIRMATION ?? ''
});
const url = process.env.GHOST_ADMIN_URL; const key = process.env.GHOST_ADMIN_API_KEY;
if (!url || !key) throw new Error('GHOST_ADMIN_URL and GHOST_ADMIN_API_KEY are required');
const result = await synchronizePagePublication({ manifestPath: manifestRef, action, client: new GhostAdminClient({ url, key }), repoRoot: process.cwd() });
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
