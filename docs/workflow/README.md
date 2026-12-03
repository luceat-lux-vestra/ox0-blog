# Content workflow contract

Contract version: **1**

This directory is the durable operating contract for agent-operated `ox0-blog` work. Account memory and prior chat context are conveniences only; they are not policy authority.

Before Article, translation, RTA-integration, Git/PR, or publication work, read:

1. Root `AGENTS.md` (entry point), including local execution and recovery authority
2. `docs/workflow/responsibilities.md`
3. `docs/workflow/state-machines.md`
4. `docs/workflow/integrations.md`
5. `docs/workflow/git-policy.md`

Then recover the current repository/Article/RTA/PR state before mutating anything.

## Canonical ownership

- `ox0-blog` owns public Article source, locale variants, translation synchronization, Article Git history, compiler validation, and Ghost projection.
- `research-to-action` owns research/evidence/decision provenance and project-promotion rationale.
- Conversation is the normal interactive control surface. It is not a durable source of truth by default.
- Production publication requires explicit authorization unless a separately approved automation policy exists.

## State-model ownership

The durable docs implement the orthogonal state-machine design owned by issue #7 and the fresh-session bootstrap/governance requirements owned by issue #8.

Keep the machines separate:

- Article content readiness;
- translation synchronization;
- Git/PR work-unit state;
- per-locale Ghost projection state;
- RTA lifecycle under RTA's own authority.

Conversation remains an intent/event control surface rather than a persistent lifecycle object.

## Core workflow principle

The normal user interface is intent-level language such as:

```text
"이 대화 블로그 글로 만들어"
"RTA에 남겨"
"지난 글 업데이트해"
"이 RTA들로 글 써"
"merge 준비해"
"merge해"
"발행 준비해"
"발행해"
```

The agent owns routine document editing, translation synchronization, reviewed checkpoints, branch/commit/PR mechanics, validation, dry-run, and authorized Ghost mutation.

`merge 준비해` and similar preparation/review requests do not authorize merge. Strict exact-HEAD merge judgment begins only when the active task explicitly asks to merge or explicitly asks to begin merge judgment.

## Fresh-session recovery protocol

A fresh session must recover state from durable authorities before mutation instead of reconstructing policy from memory.

For a Blog/RTA task:

1. classify the requested edge/event (`Conversation -> Blog`, `Conversation -> RTA`, `RTA -> Blog`, etc.);
2. resolve the target Article/RTA item/work unit from explicit stable references first;
3. read canonical `main` source for the target Article when it exists;
4. inspect any active Article PR/work branch that may own the requested change;
5. derive translation state from required locales + current fingerprints + the checkpoint on the source being evaluated;
6. when RTA is involved, load `research-to-action/AGENTS.md` and recover RTA state from that repository's current authority;
7. when projection/publication is relevant, resolve current public-resource safety/resource-delivery/host external-resource policy evidence as applicable and fresh-read Ghost;
8. apply the operation guards from `state-machines.md` and the Git policy before mutation.

Do not use a rendered Ghost post as the canonical editing source when repository source exists. Do not use an RTA lifecycle label as Blog authorization. Do not use a remembered prior-session state when a durable/current source or host policy can be re-evaluated.

A recovered PublicationPlan or prior host external-resource approval is not durable mutation authority. Recompute plan-bound resource targets/approvals from current source and current host policy before a new Ghost write.

### Target resolution

Prefer, in order:

1. explicit immutable Article/variant ID or explicit RTA issue reference;
2. explicit repository path/slug/title when it resolves uniquely;
3. an active PR/work unit that unambiguously owns that same Article/change;
4. other durable provenance links that resolve to exactly one owner.

Do **not** guess from recency alone when multiple Articles/issues/work units are plausible. If durable evidence still leaves more than one materially plausible target, ask only for the target identity/semantic choice; do not ask the user to perform Git or repository discovery.

If multiple active work units claim the same logical Article/change, treat ownership as a reconciliation/conflict condition. Do not silently choose whichever PR or branch is newest.

A request such as `지난 글 업데이트해` is executable without a question only when the durable/current context identifies one intended Article. In a truly context-free ambiguous session, one minimal target-identification question is the correct fail-closed behavior.

### Authority precedence while work is in progress

Different machines intentionally observe different authorities:

- canonical production/source relationship is evaluated against the canonical source version designated by repository policy, normally merged `main`;
- an active branch/PR is the authority for that **work unit's candidate source**, translation review, and candidate checkpoint;
- GitHub is authoritative for branch/PR/merge state;
- Ghost must be fresh-read for projection state before any write;
- current host resource policy/provider observations are authoritative only for the ephemeral PublicationPlan operation that evaluated them; they are not durable publication authorization;
- RTA repository state is authoritative for RTA lifecycle.

An unmerged branch edit must **not** by itself mark the currently published Ghost projection `OUTDATED`; it means a new Blog work unit exists. Projection becomes outdated only when the canonical production source relation changes under the projection-state contract.

## Durable recovery evidence

A fresh session must be able to reconstruct semantic state without trusting an orphaned enum value.

### Article readiness evidence

`READY` is a reviewed semantic claim, so a bare persisted `state: READY` is insufficient evidence.

The eventual durable Article representation must retain enough versioned evidence to establish that the current readiness-relevant source is the source that passed the current readiness-review contract, for example a reviewed source fingerprint/checkpoint plus contract version and stable provenance kind. The exact manifest syntax remains unfrozen.

Requirements:

- current readiness-relevant source must match the reviewed evidence before `READY` is accepted;
- a source mismatch, unsupported review-contract version, malformed evidence, or unresolved `ARTICLE_REVIEW_NEEDED` signal fails closed to `REVIEW_REQUIRED`;
- semantic review provenance must not contain hidden reasoning, model/session identifiers, or volatile confidence scores;
- Article readiness evidence is **separate** from translation equivalence evidence.

This allows `READY` to survive process/session loss while still invalidating deterministically when the reviewed source changes.

### Distinct fingerprint domains

Do not overload one hash for unrelated invariants.

At minimum distinguish conceptually:

- **translation fingerprint** — #3's translation-relevant observable meaning used only for locale equivalence/staleness;
- **readiness/source fingerprint** — the Article source/evidence surface covered by Article readiness review;
- **projection fingerprint** — the per-locale canonical material that determines whether the managed Ghost projection is current.

The exact encodings may share lower-level canonicalization helpers, but their contracts and versioning are independent.

Consequences:

- a deployment/projection-visible change may make Ghost `OUTDATED` without making translations stale;
- a factual/content change may invalidate Article readiness and translation equivalence as applicable;
- a translation checkpoint must never be used as proof that Ghost is current;
- a projection fingerprint must never be used as proof that translations are semantically equivalent.

## Intent-to-operation boundaries

Natural-language commands map to operations, but no command bypasses guards.

### `PREPARE_MERGE`

Examples: `merge 준비해`, `merge 가능한지 봐`.

The agent may validate, reconcile, and establish/refresh a coherent `CANDIDATE`. It does not enter strict exact-HEAD merge judgment and does not merge.

### `MERGE`

Examples: `merge 판단 들어가`, `merge해`.

This explicitly permits entering `MERGE_REVIEW`; `merge해` also authorizes the squash merge only if every exact-HEAD proof obligation passes. A failed/unknown gate remains blocked.

For a newly added canonical Article, the approved lifecycle may stage a managed Ghost draft from the exact same-repository PR candidate using trusted base tooling. After an explicit merge instruction and exact-HEAD merge gate PASS, the successful squash merge becomes production-publication authorization for the exact affected merged Article source.

### `PREPARE_PUBLISH`

Example: `발행 준비해`.

This is **read-only with respect to Ghost and publication resource storage by default**. The agent validates canonical source/translation/assets/public-resource safety, resolves read-only resource-delivery targets and current host external-resource approvals where applicable, fresh-reads Ghost, checks identity/collision/drift, and produces a fresh `PublicationPlan` bound to that evidence.

Preparation must not create/update a Ghost draft, publish a post, or upload/mutate publication resources merely as a side effect. A host `plan` operation may inspect provider state but must remain read-only.

A Ghost draft mutation normally requires a task that authorizes draft projection. The approved exception is `.github/workflows/article-publication-lifecycle.yml`: for a same-repository non-draft PR, trusted base tooling may synchronize a newly added exact `SYNCED + READY` Article candidate to managed drafts under the shared Ghost mutation lock.

### `PUBLISH`

Example: `발행해`.

For manual/recovery operations, this is explicit production-publication authorization for the intended Article operation. The approved automatic lifecycle supplies the same bounded authorization from a successful reviewed Article PR squash merge, and only for the exact affected merged source. Publication guards still apply in both cases. `PUBLISH` does **not** implicitly authorize a pending Git merge.

Production authorization does not substitute for host external-resource trust. If a publication resource is external to repository-owned bytes, any required current host approval/policy evidence must be present in the fresh plan under repository policy.

For multiple locale projections, success is established per variant and then aggregated; partial success is recovered from fresh Ghost reads and is never reported as whole-Article publication success. If a post write may have succeeded but final publisher revision/sync evidence is missing or invalid, recover it as reconciliation-required rather than not-projected.

Authorization is not a substitute for validation. A stale plan, changed canonical source, changed resource target/host policy evidence, changed Ghost state, or unresolved reconciliation condition requires re-planning/re-validation before the write.

## Authoring and projection safety

The [claim-proof contract](../article-claim-proof.md), [integration gates](integrations.md),
[authoring contract](../authoring.md), and [publication contract](../article-publication.md)
own their respective evidence and mutation requirements. Distinguish measurement,
observation, inference and opinion; the user is not the default domain fact
checker. Apply claim proof before READY; recommendations require stronger
evidence, cross-claim consistency and independent adversarial review. Apply
PUBLIC_SANITIZATION before the first durable public write derived from non-public
material and again after material changes; apply PUBLIC_EXAMPLE_RESEARCH before
drafting a concrete example and before durable public writes, using independently
constructed public evidence rather than superficial renaming of private scenarios.

Never expose credentials, personal secrets, private/customer/company details,
raw transcripts, private provenance or organization-specific implementation
identifiers. Preserve publisher-owned `#ox0-*` state tags; authors must not add
them manually. Never put Ghost Admin credentials in source, logs, examples,
issues or PRs. Use read-only/dry-run planning before first mutation where
supported. Projection success is per locale, not inferred from partial writes;
missing final publisher revision/sync evidence is reconciliation-required.
A published managed projection is not a routine draft-staging surface; preserve
published visibility unless an explicitly authorized production-impacting
operation says otherwise.

## Active implementation

The active implementation is the Article + LocaleVariant architecture. The earlier one-file frontmatter/`:::lang`/path-derived-identity/data-URI publication path is retired. Issues #3, #4, #5, #6, #7, and #8 remain the architecture/history references for the Article model, compiler, integration, state machines, and bootstrap contract. Do not reintroduce retired compatibility mechanisms without an explicit new design decision.

## Fail-closed bootstrap

If required workflow documents are missing, contradictory, or declare an unsupported contract version, do not guess. Preserve current durable state and report the policy conflict before mutation.
