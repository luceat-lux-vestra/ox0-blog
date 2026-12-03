# Crash-Recoverable Agent Work

This document defines repository-operation recovery after an agent session, connection, harness, or process interruption in `luceat-lux-vestra/ox0-blog`.

[EG-AI-001](agent-execution-policy.md) owns generic execution and CI observation; this document owns durable execution recovery. Content Workflow Contract v1 and its Git/publication policies own domain gates and authorization.

## Authority

Distinguish normative authority from descriptive facts. Current user authorization,
applicable policy and enforceable obligations bound permitted actions; live state
establishes what happened. Neither substitutes for the other. For descriptive
recovery prefer current GitHub state, then the owning Issue/checkpoint, portfolio
metadata and session memory. GitHub is authoritative for refs, PRs, checks,
reviews and merge state; Article/RTA/Ghost/resource authorities are scoped to
their own facts. Reconcile conflicts before dependent mutation.

## Durable checkpoint

For recoverable work, maintain one mutable owning-Issue comment marked:

```text
<!-- agent-resume-checkpoint:v1 -->
```

Use the following semantic fields for each work item. Markdown or structured
YAML is acceptable if the same information is explicit and unambiguous;
when a repository has a machine consumer, use its documented encoding. This
YAML is illustrative, not a second mandatory serialization format:

```yaml
schema: agent-resume/v1
repository: luceat-lux-vestra/ox0-blog
work_item: <issue-number>
work_unit: <stable-logical-id>
phase: <current lifecycle phase or documented repository-specific extension>
status: <current work state and per-obligation evidence judgments>
completed: <concise verified outcomes or links>
blockers: <specific outstanding obligations and owners, or none>
branch: <branch-or-null>
pr: <pr-number-or-null>
expected:
  branch_head: <sha-or-null>
  pr_head: <sha-or-null>
  base: <actual target branch or null>
  base_head: <observed base SHA or null>
last_verified:
  at: <timestamp>
  authority: github
next_safe_work_unit: <scope, evidence obligations and stop condition>
last_mutation:
  kind: <operation-or-none>
  outcome: verified | unknown | none
stop_condition: <governance-policy stop condition>
```

The semantic minimum is owner/work item, current unit/phase, relevant refs and
exact provenance, verified outcomes, present evidence status/blockers, last
mutation and authoritative read-back when relevant, next safe unit and STOP
condition. Use `PASS`, `FAIL`, `PENDING`, `UNVERIFIED`, `BLOCKED`, `NOT STARTED`
per obligation; `N/A` requires explicit scoped justification and is not PASS.
Use EG-AI-001's distinct adoption lifecycle for rollout reporting. A local
work item without GitHub uses the same semantic minimum in one approved,
access-controlled durable record outside production history, with nonapplicable
GitHub fields omitted or null. Discover or configure its location; do not create
competing local and GitHub records.

Do not commit the mutable checkpoint into a production branch. The checkpoint may summarize the **current** CI or portfolio judgment needed to resume safely, but it is never an authoritative mirror of those systems. Fresh-read GitHub and relevant live authorities before any decision that depends on them.

Checkpoint updates must not move the production PR HEAD. Deliberately stale checkpoints are test-only.

Do not intentionally leave checkpoints stale during normal work. Staleness is a recovery condition caused by interruption, lost response, concurrent movement, or failed checkpoint write.

### Rolling-checkpoint comment discipline

For each persistent owning work item, maintain **one canonical mutable rolling-checkpoint comment** when durable recovery is required, across all its work units. The marker `<!-- agent-resume-checkpoint:v1 -->` identifies that canonical comment.

The rolling checkpoint is a **latest-state snapshot, not an append-only log**.
Each edit replaces obsolete or superseded state. Keep completed work only as
concise results needed to understand the current situation; keep the current
state, blockers, next safe work unit, and stop condition. Do not retain old
`Step N`, prior CI snapshots, superseded HEAD states, or turn-by-turn progress
merely for chronology. Use Git commits, PR history, Issue events, review records,
and other independently durable evidence for history.

Before writing any checkpoint or progress status to an Issue:

1. fresh-read the Issue comments;
2. locate the canonical marker or reconcile an existing unmarked checkpoint for the same owning work item into the single canonical record;
3. if exactly one canonical checkpoint exists, **edit that comment in place**;
4. if none exists, create exactly one marked checkpoint only when the work unit actually needs a durable resume record;
5. if multiple checkpoint comments already exist, **do not create another**. Reconcile the existing duplicates first and select one canonical mutable checkpoint.

The following are checkpoint state and **must not create a new top-level Issue comment**: session/turn handoff, plan/status snapshot, phase change, candidate HEAD, CI progress/result summary, next safe work unit, merge-readiness state, housekeeping status, or any `Durable checkpoint` / `Rolling Checkpoint` equivalent. Update the canonical rolling checkpoint instead, replacing stale content rather than appending another historical section.

A new top-level comment is allowed only when it is **not checkpoint state** and has independent durable value, such as a user/human decision, review discussion, immutable external evidence that must retain its own permalink, or a repository-specific record explicitly required by policy. Never delete or rewrite user-authored comments, human decisions, review discussion, or immutable evidence merely to enforce the rolling-checkpoint rule.

Checkpoint scope follows work ownership: keep volatile execution state on the owning Issue. Parent/portfolio/tracker Issues may link or summarize the owning work item, but must not receive duplicate long-form checkpoint snapshots for the same state.

This rule is session-independent. A new chat, agent process, reconnect, resume, or model invocation does **not** justify a new checkpoint comment. Reuse the existing canonical comment ID across sessions and work units until the owning work item is done.

Use one designated writer. Where supported, use a lock/lease or version-checked atomic update and confirm the prior revision. On concurrent or uncertain writes, reread authority, reconcile and STOP; never use last-writer-wins or create a duplicate marker to bypass a conflict.

## Resume protocol

Before mutating interrupted work:

```text
read policy
-> discover open production PRs
-> identify owning Issue/checkpoint
-> fresh-read branch/PR/HEAD/base
-> read checks/reviews/publication state when decision-relevant
-> compare checkpoint with GitHub
-> classify
-> derive one bounded safe work unit
```

Classify as `MATCH`, `CHECKPOINT_STALE_BUT_RECONCILABLE`, `EXTERNAL_STATE_MISSING_RETRYABLE`, `CONFLICT`, or `UNKNOWN`.

Material `UNKNOWN`, `UNVERIFIED` or `INSUFFICIENT EVIDENCE` blocks dependent mutation, publication or merge; it is not an observed test FAIL. STOP permits bounded read-only diagnosis and truthful checkpoint persistence/readback, not another CI observation or dependent mutation. Expected negative controls are not unexpected gate failures.

## Mutation protocol

Every material external mutation follows:

```text
fresh precondition read
-> bounded mutation
-> authoritative read-back
-> classify postcondition
-> checkpoint after verified postcondition
```

If a response/session is lost, never replay a mutation only because the checkpoint is behind. Re-read authority first.

A coherent unit may contain multiple material mutations with separate readbacks; continue only until its declared stop condition. For create operations, search/read before retrying. For ref movement, re-read and record the verified SHA. For merge, pin the reviewed HEAD when supported and re-read PR/main before retrying an unknown outcome.

This recovery protocol does not weaken this repository's source/publication/privacy gates or authorize publishing merely because a checkpoint says it is next.

## Exact-HEAD evidence

Current PR HEAD is authoritative. Any HEAD movement invalidates prior HEAD-specific CI/review/publication-precondition evidence unless repository policy explicitly permits same-SHA reuse. Branch-history cleanup or another rewrite therefore requires fresh evidence for the new exact final HEAD.

## Base advancement with unchanged HEAD

This section clarifies evidence provenance when the PR HEAD is unchanged but `main` advances. It does not weaken ox0-blog's exact-HEAD rule, live merge gate, task-scoped merge authorization, content/publication/privacy gates, or publication authority boundaries.

Classify movement before deciding what prior evidence still proves:

1. **PR HEAD moved** — prior HEAD-specific CI/review/publication-precondition evidence is invalid. Validate the new exact final HEAD.
2. **PR HEAD unchanged; base unchanged** — apply the ordinary exact-HEAD merge gate when the current active task authorizes merge judgment.
3. **PR HEAD unchanged; base advanced** — prior evidence may still support claims that depend only on the unchanged HEAD, but it does not by itself prove the newly composed base+HEAD result or authorize merge.
4. **Material authority, semantic/publication interaction, or current resource state is unavailable or `UNKNOWN`** — fail closed and refresh/revalidate or re-plan as required.

Before relying on same-HEAD evidence after base advancement, fresh-read the current PR HEAD, `main`, merge-base, live ruleset, required checks, review threads, mergeability, and any publication-specific state material to the change. Determine whether the evidence was produced for the unchanged HEAD itself or for an old synthetic merge/base+HEAD composition.

For ox0-blog specifically, the live `Protect main` ruleset requires the GitHub Actions `Merge Gate` with `strict_required_status_checks_policy=false` as observed at adoption. Fresh-read actual rules at each merge judgment rather than assuming strict latest-base enforcement. Current-composition evidence remains mandatory. `AGENTS.md` and `docs/workflow/git-policy.md` also make merge/merge-judgment authorization task-scoped and keep publication authorization separate except for the approved reviewed-Article merge-publication lifecycle. Those stricter requirements remain authoritative. Same-HEAD evidence reuse therefore never authorizes an out-of-date or otherwise invalid current composition and never revives expired merge or publication authority.

Evidence reuse is claim-scoped, not blanket merge or publication authorization:

- exact-HEAD evidence may remain useful when its producer and claim are independent of the base movement;
- evidence tied to an old synthetic merge result or old base+HEAD tree is not proof for the newly composed tree;
- different filenames alone do not establish semantic independence;
- Article/locale identity, translation/readiness fingerprints, claim-proof and public-sanitization evidence, shared semantic assets, workflow/publication policy, dependency/tooling changes, generated publication metadata, and merge-publication lifecycle behavior require revalidation when material;
- a prior PublicationPlan, host/resource approval, or Ghost projection snapshot is not durable mutation authority merely because PR HEAD is unchanged; if source, resource target, host-policy evidence, Ghost state, or task/session authority changed, re-plan/fresh-read before any new publication write;
- recovered Git/PR/checkpoint state does not reconstruct task-scoped merge authorization after task/session loss;
- conflicts, changed required checks, policy/ruleset drift, or unresolved material semantic/publication interaction require fresh validation rather than reuse. Bounded non-CI reconciliation may resolve temporary unknown mergeability; if unresolved, STOP. Record REUSE, REVALIDATE or BLOCKED_UNKNOWN and the applicable proof obligations. No automatic rebase, reuse or rerun.

If bringing the branch up to date, rebasing, conflict resolution, history cleanup, content regeneration, or any other action changes the PR HEAD, the resulting SHA becomes a new exact-HEAD proof unit and all prior HEAD-specific PASS evidence is invalid.

Do not change CI workflows, `.github/repository-policy.json`, Article/publication lifecycle policy, claim-proof/public-sanitization requirements, Ghost state, publication plans/resource targets, or live rulesets merely to make prior evidence reusable.

## Failure handling

- Read-only interruption: fresh-read and continue.
- Local-only/unpushed edits: not recoverable from GitHub.
- Lost response after remote mutation: infer outcome from authority.
- Stale checkpoint/HEAD movement: current GitHub state wins after ownership is proven.
- Concurrent actor: no last-write-wins assumption.
- Partial multi-step work: recover existing objects and complete only missing steps.
- Async CI/review/publication changes: read current evidence for current HEAD/state.
- Authority unavailable or ownership ambiguous: fail closed.
- Missing/corrupt checkpoint: reconstruct only when one work unit is unambiguous.

## Post-merge and privacy

Merged is not done. Verify merged-main tree, applicable post-main CI (including Repository Drift for policy/checker changes), branch/PR and publication/status housekeeping. Reconcile source adoption, actual instruction loading, mechanical enforcement and each acceptance obligation separately. Residual transfer is not PASS or waiver. Close only when justified and STOP at the selected work-unit boundary; do not start another target without separate authorization. No Article publication claim for policy-only changes.

Checkpoint content must follow repository visibility/privacy rules. Never store credentials, tokens, hidden reasoning, raw private prompts/transcripts, personal secrets, confidential data, or unrelated private provenance.
