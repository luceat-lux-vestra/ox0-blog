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

Fork pull requests never receive Ghost mutation authority. The trusted Article draft-staging path is intentionally limited to same-repository pull requests and executes base-branch tooling rather than pull-request-controlled tooling or dependencies.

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

Development commits may move normally. Merge judgment is exact-final-HEAD proof work. CI green is necessary but insufficient; `UNKNOWN`, `UNVERIFIED`, and `INSUFFICIENT EVIDENCE` are FAIL.

The live repository policy is already applied: `main` is pull-request-only,
linear-history, and squash-only with required review-thread resolution and
one non-strict required context, `Merge Gate`. Final validation is a PR-path
proof obligation; it is not repeated merely because the reviewed tree was
squash-merged to `main`.
