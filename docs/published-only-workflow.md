# Published-only Ghost workflow

The PR HTML preview uses the existing validation workflow without Ghost credentials. The existing two Ghost workflows and one Ghost integration key remain. This replaces internal publication state tags, not Ghost public URLs or authoring manifest v1.

## Trusted source and publication

The automatic path runs only on the first attempt of the exact reviewed protected-main merge for an Article not present at the push event's previous Git commit. It saves a temporary draft after the merge, compares the exact returned and read-back ID, slug, body and metadata, and promotes using Ghost's observed `updated_at`. If Ghost creates a suffix or returns an ambiguous result, the operation stops before any unverified promotion. Nothing writes to Ghost from PR runs.

Both locales are planned before writes. If a locale cannot complete, the result is non-success; completed locales stay published, a stop before a Ghost write is reported as not attempted, a sent or partially completed Ghost write requires operator reconciliation, and later locales are not attempted. There is no distributed transaction, automatic replay, or deletion of an uncertain post. Identify the actual post by confirmed Admin ID, inspect its exact body/slug/status/tags, repair or remove only the explicitly identified record if authorized, and establish the reviewed public binding before using manual correction. A slug alone is never ownership proof. A first-create rerun is not a recovery mechanism.

## Public bindings (owner reviewed)

This optional, separate tracked JSON contains only IDs already demonstrably published to the public Ghost Content API/RSS, stable source IDs already in Git and optional exact already-public Git asset carriers. Do not add private draft IDs, preview links, credentials, hashes of nonpublic content, temporary operation details, unpublished source or Ghost integration secrets. A source-only candidate is not authority to publish a binding.

Schema: root `{version: 1, entries: [...]}`. Each entry must have `articleId`, `variantId`, `locale`, `ghostPostId`, and may have `priorAssetCarrier` (the full earlier commit that supplied public body asset bytes, not GitHub HEAD guessed from the current run). Duplicate variant or Ghost IDs and unknown fields are rejected. No actual post data is included in the candidate. This is not part of Article manifest v1.

Each edit starts with a binding and exact prior authorized source SHA (push event before SHA; explicit prior SHA bound to the manual confirmation). The historical source is read as data and recompiled with the trusted current renderer/project context, never executed as code. If renderer or project-context changes make the old result diverge from the live body, the edit stops rather than trusting live content as the baseline. Current production remote-resource approvals are required for the new output, not for reconstructing a prior read-only baseline. Existing Ghost ID, URL, date, full managed content and tag order must match the read-back baseline or the exact new output. Asset carriers must be ancestors and have the exact prior bytes. A wrong/lagging baseline, missing mapping, pending first create, unsupported local feature-image provenance or manual edit requires explicit reconciliation; it is never silently adopted. A completed known-ID write after a dropped response can later be reported as already matching, without claiming that run performed it.

## Activation boundary

The Actions event policy for the existing publication workflow is narrowed to push only. Reconcile the actual scoped controls with repository policy before merging or re-enabling; no permissive replacement and no recurring approval requirement are added. Leave existing tag/Chrome migration out of recurring publisher code. Before activation, confirm each known public target's exact authenticated projection agrees with the compiled accepted baseline and language mapping. Use aggregate diagnostics only in public Actions logs.

Automatic creation intentionally has no durable cross-service receipt. A successful new Article needs a separately verified owner binding before automatic future revisions. Do not invent a receipt or recreate on ambiguous acknowledgement. End-to-end evidence for this tradeoff uses local fixtures, not an assertion of production readiness.
