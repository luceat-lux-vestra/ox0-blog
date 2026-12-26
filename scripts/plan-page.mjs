#!/usr/bin/env node
import { GhostAdminClient } from '../src/ghost-client.mjs';
import { planPagePublication } from '../src/page-publication.mjs';
const [manifestRef, action, ...extra] = process.argv.slice(2);
if (!manifestRef || !action || extra.length > 0) throw new Error('usage: node scripts/plan-page.mjs <pages/.../page.json> <draft|publish>');
const url = process.env.GHOST_ADMIN_URL; const key = process.env.GHOST_ADMIN_API_KEY;
if (!url || !key) throw new Error('GHOST_ADMIN_URL and GHOST_ADMIN_API_KEY are required');
const plan = await planPagePublication({ manifestPath: manifestRef, action, client: new GhostAdminClient({ url, key }), repoRoot: process.cwd() });
process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
