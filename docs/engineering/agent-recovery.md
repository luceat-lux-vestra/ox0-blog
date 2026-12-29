# ox0-blog target recovery (Layer 3)

The common durable work-unit checkpoint, crash recovery, exact-ref and
review/CI coordination contract is resolved through [AGENTS.md](../../AGENTS.md)
for owner-authorized governed work. Keep the existing owning-Issue checkpoint
lineage under that verified shared contract; do not create a competing local
checkpoint protocol. This document preserves only ox0-blog-specific recovery
obligations.

## Target authority

GitHub is authoritative for refs, pull requests, checks, reviews and merge state.
Article source/readiness and locale evidence, research-to-action source,
Ghost publication and external-resource evidence each have their own owners
and facts in the [Content Workflow Contract](../workflow/README.md), [Git policy](../workflow/git-policy.md), [publication](../article-publication.md), and [remote-resource policy](../remote-resource-policy.md).
Reconcile those current facts when decision-relevant. A recovered checkpoint,
branch, PR or prior successful test never reconstructs expired task-scoped merge
or publication authorization, nor establishes Article readiness or Ghost state.

## Exact-HEAD evidence

Any changed PR HEAD requires exact current applicable candidate proof.
For an unchanged HEAD with advanced `main`, follow the shared claim-scoped
reuse and current-composition contract. The old synthetic merge/base-plus-HEAD
tree is not proof of the new composition, and disjoint filenames are not proof
of disjoint publication, content or security semantics.

Before merge judgment, read the actual current PR/base, current composition,
required checks, review threads, mergeability, ruleset, and any material
publication-specific state. The [Git policy](../workflow/git-policy.md) makes
merge/merge-judgment authorization task-scoped. The [repository policy](../../.github/repository-policy.json)
and current live protections determine the actual Merge Gate and ruleset
requirements; do not assume strict latest-base enforcement or waive composition
proof merely because the server permits a merge.

## Base advancement with unchanged HEAD

Revalidate Article/locale identity, translation/readiness fingerprints,
claim-proof and public-sanitization evidence, shared semantic assets,
workflow/publication policy, dependencies/tooling, generated publication
metadata and merge-publication lifecycle behavior whenever material to the
changed composition or authority. An unchanged HEAD is not a durable
PublicationPlan, host/resource approval or Ghost projection snapshot. Changes
to source, resource target, host-policy proof, actual Ghost state or active
authority require fresh domain reconciliation before any publication write.

Record the current claim, exact provenance and applicable revalidation or
unverified gap. Material unknown, unverified or insufficient evidence blocks
the dependent change, merge or publication without falsely reporting a test
failure. Do not change CI workflows, repository policy, Article/publication
lifecycle, claim-proof/public-sanitization rules, Ghost state, resource targets
or live rulesets merely to make old evidence reusable. No automatic rebase,
reuse, rerun or publication based on a stale checkpoint.

## Post-merge and privacy

Verify actual merged source, applicable post-main checks/live settings evidence
and relevant publication/status housekeeping under current target contracts.
Source adoption, runtime policy loading, mechanical enforcement and target
acceptance remain distinct. A policy-only merge is not an Article publication
claim. Residual work is not a pass or waived obligation.

Checkpoint and review evidence must obey repository visibility and public
sanitization rules. Do not include credentials, tokens, private locators,
confidential content, private prompts/transcripts, hidden reasoning or unrelated
private provenance. Do not create a new public post or make an external mutation
for recovery unless separately authorized under the applicable domain contract.
