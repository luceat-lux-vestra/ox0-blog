# ox0-blog

Canonical Git-backed Article source and controlled Ghost projection workflow for <https://blog.ox0.uk/>.

## Source contract

One logical Article owns stable identity and required localized variants:

```text
posts/<article>/
  article.json
  ko-KR.md
  en.md

assets/
  ...
```

`article.json` stores stable Article/LocaleVariant identity, locale-source mapping, source-owned projection metadata, reviewed translation checkpoint, and Article-readiness evidence. Repository paths and public slugs are not identity. Ghost is a projection target, not an editing source.

Every Markdown file under `posts/` must be owned by an Article manifest. The former one-file/frontmatter/`:::lang` publisher is no longer a supported runtime path.

## Core invariants

- Git source is canonical; Ghost is a recoverable projection.
- Translation synchronization, Article semantic readiness, Git state, Ghost projection state, and RTA state are independent.
- Translation generation alone never produces `SYNCED`; an exact-current review checkpoint is required.
- Article `READY` never implies merge or production-publication authorization.
- Production publication authorization is supplied by a trusted control surface and bound to the exact Article plus every required locale projection fingerprint. A reviewed merge to `main` authorizes publication of the exact affected Article source; manual dispatch remains an explicit recovery/operations path.
- PR validation produces HTML previews only and cannot read Ghost credentials.
- Planning is read-only. New Articles can stage an unpublished post only in the exact reviewed main publication run; exact readback and Ghost's version check are required before promotion.
- Existing public Articles are updated in place only against an explicitly bound prior Git revision and their reviewed public Ghost IDs.
- Partial locale failure is never aggregate success. Unknown outcomes stop later writes and require reconciliation.

- Unmanaged Ghost content is never adopted merely because a slug matches.

## Validation

`package.json#engines.node` is the canonical Node.js runtime contract.

```bash
npm ci --ignore-scripts
npm test
npm run validate
```

`npm run validate` validates the complete Article repository. It rejects malformed manifests, invalid compiler/resource inputs, duplicate Article/variant IDs and public slugs, nested Article bundles, symlinks, unclaimed Markdown, and invalid local asset evidence.

Article-specific readiness checks are also available:

```bash
npm run validate:articles
npm run validate:articles -- --ready
npm run validate:articles -- posts/example/article.json
npm run validate:articles -- --ready posts/example/article.json
```

Normal validation permits work-in-progress states such as `DRAFT`, `UNREVIEWED`, and `INCOMPLETE`. `--ready` additionally requires `translation=SYNCED` and `readiness=READY`; it still does not authorize merge or publication.

## Planning and synchronization

Use the existing GitHub Actions control surface on protected `main` for read-only planning or explicitly authorized public revisions. Direct Ghost CLI mutation and the old Ghost-draft verifier have been retired.

## Pull-request Article preview

For non-draft pull requests with affected Articles, the `Validate source` job in `.github/workflows/validate.yml` produces an exact-HEAD browser-review artifact before source tests and validation, reusing the same exact checkout and locked dependency installation. The artifact is acceptance evidence only if both `Validate source` and `Merge Gate` succeed.

The workflow compiles the affected Article set through the repository compiler boundary and uploads one unarchived `article-preview.html` file. The Actions job summary links to that artifact; the file can be opened from the artifact UI for full-document review without mutating Ghost.

Local/manual generation uses the same operation:

```bash
npm run preview:articles -- \
  --output /tmp/article-preview.html \
  --resource-base-url https://raw.githubusercontent.com/OWNER/REPO/SHA/ \
  --source-revision SHA \
  posts/example/article.json
```

The preview operation is source/compiler-neutral above the `DocumentCompiler` boundary. Manifest v1 remains Markdown-only; future Quarkdown/Typst source support requires an explicit versioned authoring contract but should not require redesigning the PR-preview workflow.

See `docs/article-preview.md`.

## Automatic Article publication lifecycle

`.github/workflows/article-publication-lifecycle.yml` publishes only after an exact reviewed merge to `main`. It selects the affected Article bundles, checks `READY + SYNCED`, uses the GitHub push's explicit previous SHA as a baseline, and requires the selected source still to be current before Ghost writes. It shares one concurrency group with the manual workflow.

For an Article absent at the previous source, attempt 1 stages each new Ghost post after the merge and verifies its exact returned ID, slug, body and metadata before promotion. This is not PR draft staging. Existing Articles require separately reviewed published bindings and compare against the exact prior compiled projection. A slug collision, changed Ghost version, partial locale failure or unknown response stops; no blind retry, implicit adoption or automatic deletion. After a successful automatic batch the existing profile refresh dispatch remains available.

## Manual GitHub Actions control surface

`.github/workflows/article-ghost.yml` accepts the manifest, exact current `source_sha`, explicit already-reviewed `previous_source_sha` and `plan-publish` or `publish`. Publish requires confirmation `publish:<manifest_path>@<source_sha>:before:<previous_source_sha>`. Manual dispatch can plan or update known public posts; it never reattempts an unresolved first create. The existing `inspect-prior` operation is a separate bounded read-only diagnostic for the approved prior inventory; it neither publishes nor authorizes activation.

## Compiler and resource boundary

Canonical compilation is asynchronous:

```text
DocumentCompiler.compile(LocaleVariant, ProjectContext)
  -> CompiledDocument
```

`MarkedCompiler` is the current backend. Arkst remains a later backend after semantic/resource parity gates are available.

Local body assets are source evidence. A host-owned `AssetPublisher` supplies stable HTTPS delivery. External HTTPS images require explicit current host trust approval for production publication. A known, unchanged local Ghost feature image is preserved only when an owner-reviewed public binding and exact prior/source and delivery provenance pass verification; it is not reuploaded. First, changed, removed, or unverified local covers remain blocked pending separately reviewed provenance. The existing public remote-image approval policy still applies.

Optional deployment-specific dependencies are loaded from an operator-controlled repository module:

```text
OX0_HOST_RUNTIME_MODULE=host/runtime.mjs
```

The path must be an exact unaliased repository-relative `.mjs` file under `host/`; Article source cannot select it.

## Ghost projection and recovery

Public topic tags are sourced from the Article; each Ghost post gets exactly one internal language tag. The publisher no longer stores identity, revision or drift state in Ghost tags. It does not transparently migrate old posts.

For revisions, an owner-reviewed `published-bindings.json` binds only already-public Ghost IDs to stable Article/LocaleVariant identities. See [published-only workflow](docs/published-only-workflow.md) for the data boundary, evidence limits, and manual recovery procedure.

## Documentation

- `docs/article-manifest-v1.md` — canonical source representation
- `docs/article-claim-proof.md` — material-claim/source-role/recommendation proof contract
- `docs/translation-fingerprint-v1.md` — translation-equivalence evidence
- `docs/article-readiness-v1.md` — semantic readiness
- `docs/article-review-operations.md` — review/checkpoint operations
- `docs/article-operations.md` — validation/planning/control entrypoints
- `docs/article-publication.md` — Article-level publication orchestration
- `docs/asset-publisher.md` — body-resource publication contract
- `docs/remote-resource-policy.md` — external resource trust policy
- `docs/live-verification-policy.md` — current verification and activation evidence; the former live-draft verifier is retired
- `docs/workflow/` — durable state, authorization, Git, and RTA policy

## Verification status

Tests and workflows existing in the tree are not proof by themselves. Merge
review, when explicitly started, is exact-HEAD proof work.

The PR merge gate is one direct DAG in `.github/workflows/validate.yml`:
source validation/tests, Workflow Security (actionlint, zizmor, repository
security boundaries), and Dependency Review retain independent semantic checks.
The Article Preview remains the normal non-draft exact-HEAD review artifact,
produced within source validation. The unconditional fail-closed `Merge Gate`
requires every upstream job to succeed; preview steps are not run on drafts. `Protect main`
requires only `Merge Gate`; no workflow-run REST polling or readiness evidence
correlation is used.

Final/exhaustive validation is intentionally **not repeated on a resulting
`main` push**. Post-merge workflows remain responsibility-specific:
the Article Publication Lifecycle handles relevant Article-changing `main`
pushes. Repository settings follow the [scoped settings verification contract](CONTRIBUTING.md#scoped-settings-verification); no scheduled repository drift audit.
CodeQL runs for JavaScript/TypeScript and Actions only on a weekly schedule or
manual exact-current-main dispatch; it is not a routine PR or Ghost publication
gate.

CI green is necessary development evidence; strict merge judgment still
requires exact-head proof, zero unresolved review threads, fresh live
branch/ruleset enforcement readback, and any triggered settings evidence
under the merge gate.

Managed Pages live under `pages/<page>/page.json` with bilingual Markdown; see `docs/page-manifest-v1.md`. Page Ghost operations use the dispatch-only `.github/workflows/page-ghost.yml` control surface, including explicit adoption by exact Ghost page ID and expected `updated_at`.
