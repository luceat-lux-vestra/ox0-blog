# Contributing to ox0-blog

This repository is both public Article source and a controlled Ghost publication system. Content correctness and workflow trust boundaries are reviewed together.

## Pull requests

Keep one coherent purpose per pull request. Run:

```bash
npm ci --ignore-scripts
npm test
npm run validate
```

GitHub Actions additionally validates workflow syntax/security, dependency changes, and security analysis where applicable.

All pull requests receive only credential-free HTML preview and source validation. No PR stages a Ghost draft or receives Ghost mutation authority. The two existing protected-main Article workflows own Article publication under the reviewed [published-only contract](docs/published-only-workflow.md). Existing Page operations remain separate, dispatch-only from exact main, with explicit Page adoption and publication confirmations.

## Article changes

Public content must satisfy the repository's source, translation, readiness, public-sanitization, and claim-proof contracts. Private/company/chat material must not be copied into public Article source without the repository's explicit public-sanitization process.

## Workflow and security changes

Changes under `.github/workflows/`, publication code, host-runtime boundaries, or authorization logic require explicit review of:

- effective GitHub token/environment permissions;
- source/code provenance;
- exact SHA binding;
- failure and recovery behavior;
- whether untrusted data can become executable code;
- whether secrets can reach a pull-request-controlled execution path.

Third-party GitHub Actions must use immutable full commit SHAs. The actual workflows are scanned by actionlint and zizmor; when scanner tooling changes, qualify the replacement with an invalid workflow and verify the expected diagnostic in the scanner-change PR's review evidence instead of running a smoke fixture for the same checksum-pinned binary on every PR. The Article preview renders and uploads before source tests in the same read-only PR job; after a successful locked install, source checks still run if preview fails, but the failure keeps Merge Gate closed. A preview artifact is not acceptance evidence unless Validate source and Merge Gate subsequently succeed. CodeQL job ownership is checked against parsed workflow steps (including YAML aliases) using the hosted runner's Ruby/Psych parser, not textual action mentions. Before publication or changes to the privileged event policy, verify the live scope of Actions exception 5156 against `.github/repository-policy.json`; missing evidence is unverified, not a match.


Research, experiment, migration, and temporary workflows should stay off protected default branch where practical. For an exceptional temporary workflow, record its owner and removal condition in the owning issue or PR. There is no filename/header convention gate. Historical Actions runs/artifacts are not automatically evidence. Preserve them when a concrete issue, PR, R2A campaign, security/release decision, benchmark, or migration record consumes them as immutable proof. Orphaned temporary/research/one-off history with no such consumer may be deleted after exact workflow-ID/path/run-count validation; never delete evidence-bearing history solely for sidebar cosmetics. Old run history is not a reason to keep or recreate obsolete workflow source.

## Merge

Development commits may move normally. Merge judgment is exact-final-HEAD proof work. CI green is necessary but insufficient; `UNKNOWN`, `UNVERIFIED`, and `INSUFFICIENT EVIDENCE` on required material obligations block the dependent operation, without implying an actual test failure.

The live repository policy is already applied: `main` is pull-request-only,
linear-history, and squash-only with required review-thread resolution and
one non-strict required context, `Merge Gate`. Final validation is a PR-path
proof obligation; it is not repeated merely because the reviewed tree was
squash-merged to `main`.

### Scoped settings verification

Ordinary PRs use native mergeability, applicable required checks and review,
and readable live branch/ruleset enforcement. Do not require an administrator
inventory or human shell readback solely because a PR, commit or workflow file
changed. Never bypass active native rules.

Verify all affected controls against the checked-in repository policy, using
the appropriate evidence method, at initial adoption, on actual setting or material trust-boundary
changes (including required contexts, bypass rights, privileged events/tokens,
untrusted-code access or cache/artifact publication authority), concrete
relevant drift or incident/recovery evidence, and explicit release or external
obligations. A source-only change within an existing trusted workflow with
unchanged boundaries is not itself a trigger. Use authorized targeted read-only
access, not the complete inventory.

Missing or inaccessible fields remain UNVERIFIED, never PASS. Unrelated
unreadable fields do not block ordinary merges; known material relevant drift
or missing evidence for a triggered required control blocks the affected
operation. Retain explicit verification of the live Actions exception 5156
before publication or changes to its privileged event policy. For a PR whose
merge authorizes or can trigger Ghost publication, obtain that evidence
before merge; verify affected publication scope and block the merge if the
required evidence is missing or mismatched. For direct publication/recovery,
verify before the first publication mutation. All Article, Ghost, privacy,
readiness and task-scoped authorization obligations remain binding.
Initial-adoption evidence in #99 remains separately owned and unverified where
missing. No recurring or blanket manual audit, replacement checker, new
required context or dedicated credential. Out-of-band settings drift may not
be detected immediately. This adopts [EG #59](https://github.com/luceat-lux-vestra/engineering-governance/issues/59).

Page changes follow `docs/page-manifest-v1.md`: bilingual READY + SYNCED before publish/adoption, no slug-inferred adoption, and no Ghost mutation from ordinary PR validation.
