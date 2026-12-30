# Article operations

Validate and review the Article in GitHub. For release authorization and partial failures, use the [published-only workflow contract](published-only-workflow.md). Neither local validation nor a preview authorizes a merge or a Ghost write.

## Validate repository source

```bash
npm run validate
```

The repository is Article-only. Validation scans `posts/` for exact-lowercase regular-file `article.json` manifests and requires every Markdown file under `posts/` to be owned by a manifest LocaleVariant.

Repository-wide checks include:

- strict manifest/source/path validation;
- compiler/raw-HTML/resource validation;
- local material-asset and feature-image confinement/hashing;
- unique stable `articleId` and `variantId` values;
- unique public Ghost slugs;
- no nested Article bundles;
- no unclaimed Markdown anywhere under `posts/`;
- no symlink source ownership;
- deterministic translation/readiness recovery.

Titles are presentation content, not repository identity.

## Validate Article state

```bash
npm run validate:articles
npm run validate:articles -- --ready
npm run validate:articles -- posts/example/article.json
npm run validate:articles -- --ready posts/example/article.json
```

Normal validation permits work-in-progress states such as Article `DRAFT`, translation `UNREVIEWED`, and translation `INCOMPLETE`.

`--ready` additionally requires every selected Article to recover as:

```text
translation = SYNCED
readiness   = READY
```

This is stronger evidence, not merge or publication authorization. Repository-wide Article invariants are always checked before a selected subset is returned.

## Review a PR

For a non-draft PR with affected Articles, open the `article-preview.html` artifact from `Validate source` and confirm both `Validate source` and `Merge Gate` passed on the current candidate. Draft PRs skip preview generation; PRs without affected Articles report that no preview is required in the job summary. Missing or expired artifacts are not approval evidence: see [Article previews](article-preview.md) for local generation. The preview renders the affected Articles without Ghost credentials, draft creation, or resource upload.

## Publish a reviewed merge

`.github/workflows/article-publication-lifecycle.yml` considers reviewed merges to protected `main` with changes under `posts/**` or `host/**`. It requires the exact merge commit to remain current, uses the push's previous commit as the baseline, and checks readiness, source, and publication guards.

Before the first Ghost-credentialed preflight, the workflow must independently verify that GitHub's successful HTTP 200 exact `refs/heads/main` commit response equals the reviewed source. The publication CLI repeats this check before preparation and mutations. An unrelated later `main` commit is not acceptable, even when the selected Article is unchanged. When scheduling a first publication, do not merge any other changes to `main` (or dispatch another publication operation) until the automatic publication run has finished and its real outcome has been verified.

If `main` advances before or during the run, keep the stopped/partial outcome as evidence; do not attempt first-create by rerunning or dispatching it manually. The later commit already contains the Article, and a run-local pre-write stop does not prove across runs that no Ghost creation was dispatched. Use the separately reviewed operator recovery and exact identity reconciliation in the published-only workflow contract. No automatic retries or rollback are implied.

For an Article not present at that baseline, only attempt 1 may create the unpublished in-run stage. Promotion requires exact Ghost readback of the returned ID and managed fields, using Ghost's current version. Known-post revisions use reviewed public bindings and the exact accepted prior source; they do not create drafts. Do not retry an ambiguous creation, infer ownership by slug, or change the visibility of an existing public post.

## Plan or publish a known revision manually

The existing `Article Ghost Control Surface` workflow runs only from protected `main`. It accepts:

| Input | Value |
|---|---|
| `manifest_path` | Exact repository-relative `posts/<article>/article.json` |
| `source_sha` | Exact current protected-main commit at dispatch |
| `previous_source_sha` | Exact previous approved source commit, distinct from and an ancestor of `source_sha` |
| `operation` | `plan-publish` (read-only) or `publish` (explicitly authorized known revision) |
| `publish_confirmation` | Empty for planning; for publish, `publish:<manifest_path>@<source_sha>:before:<previous_source_sha>` |

Planning may read actual Ghost state through the protected environment. It does not write to Ghost or authorize later writes. Before any independently authorized mutation, recheck the original source, public identity, exact managed content and live version. An unresolved identity, body difference, or doubtful response requires reconciliation, not guessing or replay. A manual dispatch cannot recreate a first publication.

PR draft synchronization, the former local Ghost planning/sync commands, and live-draft verification are retired. See the [current verification scope](live-verification-policy.md) rather than invoking those retired entrypoints.

## Deployment-owned runtime

A configured `.mjs` module under `host/` may supply asset delivery, compiler context, and external-resource approval. The protected-main runtime uses the configured module path, not one selected by Article text. The default GitHub Raw adapter verifies exact repository bytes and immutable delivery before Ghost mutation; no protected runtime or token is needed to review the PR HTML.

See [asset delivery](asset-publisher.md) and [remote-resource policy](remote-resource-policy.md).
