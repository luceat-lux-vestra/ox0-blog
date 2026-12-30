# Authoring contract

## Source of truth

Ghost is a publishing target, not an editing source.

Each logical Article is stored as one directory:

```text
posts/<article>/
  article.json
  claim-proof.json   # required for READY, may be absent while still DRAFT
  ko-KR.md
  en.md
```

`articleId` and `variantId` are stable logical identities. Repository paths and Ghost slugs are presentation/routing details and may change without changing identity.

Every Markdown file under `posts/` must be claimed by an Article manifest. One-file/frontmatter posts, source publication `status`, `:::lang`, and path-derived source identity are not supported authoring contracts.

## Locale content

Each LocaleVariant owns its own Markdown body and localized metadata such as title/excerpt/slug. Required locales are declared by the Article manifest.

Translation synchronization is evidence-driven. Generating two locale files does not make them equivalent. Current locale fingerprints must be accepted by the translation-review checkpoint before translation state becomes `SYNCED`.

## Semantic readiness

Article readiness is independent from translation state. A reviewed Article requires both exact source evidence and durable claim proof.

`claim-proof.json` classifies material claims, records source roles/counter-evidence, applies stronger recommendation proof, and records cross-claim/adversarial review PASS. Its covered translation fingerprints must match the exact current source.

Readiness checkpoint v2 binds both the Article semantic-source fingerprint and claim-proof fingerprint. Source or proof changes recover as `REVIEW_REQUIRED` until reviewed again. A new Article may remain `DRAFT` before claim proof exists; claim proof becomes mandatory for READY.

`SYNCED + READY` means the current Article is eligible for production planning. It does not authorize merge or publication.

See `docs/article-claim-proof.md`.

## Markdown and compiler boundary

Locale Markdown is compiled through:

```text
DocumentCompiler.compile(LocaleVariant, ProjectContext)
  -> CompiledDocument
```

The current backend is `MarkedCompiler`. Raw HTML and unsafe/ambiguous active URLs are rejected. Compiler output is derived state and is not stored as canonical Article source.

## Internal Article links

Managed Blog Articles use normal Markdown links in canonical source. Ghost remains a projection target; do not create relationship truth only in the Ghost editor.

A link to another managed Article variant uses that target variant's public slug as a root-relative route:

```markdown
Retry behavior also depends on [idempotency](/idempotency-and-retry/).
```

Rules:

- the root single-slug namespace `/<slug>/` is reserved for managed Article links;
- the slug must exist in the current repository Article corpus;
- the target must use the same locale as the source variant;
- the canonical form includes the trailing slash;
- prefer contextual links in the paragraph that explains why two Articles are related;
- do not add links merely to increase graph density and do not require a minimum link count;
- `/` and multi-segment Ghost routes such as `/tag/engineering/` are outside this managed Article-link namespace.

An optional `## Related Articles` section may provide secondary navigation. When present, it contains Markdown bullet links to managed same-locale Article routes. It must not contain plain-text pseudo-links, external links, or a self-link.

```markdown
## Related Articles

- [Payment Retry](/payment-retry/)
- [Idempotency](/idempotency/)
```

Repository validation derives the target set from Article manifests and fails closed on broken, non-canonical, cross-locale, or malformed managed Article links. No Ghost core or theme mutation is required for these links: the compiled HTML contains ordinary anchors. Canonical Markdown and review previews retain root-relative links. Targeted Ghost planning checks the requested Article's managed links, directly referenced targets and relevant duplicate identity claims independently of unrelated bundle loading or compilation. Repository-wide structural and confinement checks still apply, and unreadable manifest metadata fails closed because its identity claims cannot be checked. Unrelated malformed JSON or UTF-8 manifests do not supply identity claims in targeted checks; full corpus validation rejects them and remains the repository-wide CI gate. During Ghost publication planning only, validated managed Article links are rendered against the public HTTPS root origin returned by the Ghost Admin API site resource (not the Admin host). Ghost may otherwise expand those links during storage. This derived representation participates in the exact projection fingerprint and strict Lexical readback; unsupported or missing public origins fail before Ghost mutation.

Automatic backlinks and a graph view are a separate derived-index concern. If added later, their source must be this canonical Article link graph rather than Ghost editor state.

## PR review preview

A pull-request preview is a derived review projection, not canonical source and not Ghost state.

```text
Article source
→ source loader/compiler boundary
→ ArticlePreviewBundle
→ standalone HTML review artifact
```

The current source is Markdown and the current compiler is `MarkedCompiler`, but the preview workflow itself does not parse Markdown. This keeps the review operation reusable if a later versioned source contract adds Arkst/Quarkdown/Typst adapters.

Repository-local body images in CI preview are bound to immutable raw URLs for the exact PR head repository and SHA after the normal repository asset-confinement checks.

See `docs/article-preview.md`.

## Body assets

Repository-owned body images are referenced from locale Markdown and must resolve inside repository `assets/`. Source evaluation fingerprints their exact bytes.

Delivery is not owned by the compiler. A host `AssetPublisher` maps exact repository asset evidence to stable credential-free HTTPS delivery. Protected-main publication planning revalidates exact asset ref, digest, size and delivery target before Ghost mutation. PR HTML previews do not upload assets or access Ghost.

External HTTPS images remain authored URLs. Production use requires current explicit host `remoteResourcePolicy` approval.

## Feature images

Feature image metadata is stored per locale. A local feature image must resolve inside repository `assets/` and is fingerprinted by exact bytes. The published-only workflow accepts an unchanged local feature image only for a known public revision with an owner-reviewed source and actual public-delivery fingerprint binding; it does not upload or replace that existing cover. A separate first-attempt reviewed new-Article main-push path accepts a bounded 8-bit non-interlaced local PNG, uploads once to Ghost and requires exact pixel/delivery proof before creating and promoting the draft. Other first local cover formats, changed local covers, and unverified local feature images remain rejected. An external HTTPS feature image still requires current host approval.

## Authoring flow

A typical new Article flow is:

```text
create Article manifest + locale Markdown
→ validate
→ translation review/checkpoint
→ semantic readiness review
→ same-repository PR
→ credential-free PR HTML preview
→ explicit merge judgment + PASS + squash merge
→ first protected-main attempt stages an unpublished post, verifies exact Ghost readback, then publishes
```

An already-published Article revision remains public:

```text
edit source
→ revalidate/review as needed
→ PR HTML preview (published post remains live)
→ explicit merge judgment + PASS + squash merge
→ automatic exact-merge published-revision update
```

It is not temporarily unpublished merely to stage an edit.

## Validation

```bash
npm run validate
npm run validate:articles
npm run validate:articles -- --ready
```

Repository validation checks the complete Article corpus and rejects unclaimed Markdown, nested bundles, duplicate IDs/slugs, symlinks, invalid source/resource references, broken/non-canonical managed Article links, and compiler/evidence errors.

## Publication authorization

The active Ghost control surface accepts only `plan-publish` (read-only) and explicitly authorized `publish`; direct local publication and PR drafts are retired. Production publication authorization is not stored in `article.json`, inferred from Article readiness, or recovered from Ghost status. It comes either from an explicit manual/recovery publication task or from the approved Article lifecycle, where an explicitly authorized exact-HEAD Article merge that PASSes and is successfully squash-merged authorizes publication of that exact affected merged source.

See `docs/article-manifest-v1.md`, `docs/article-review-operations.md`, `docs/article-operations.md`, and `docs/article-publication.md` for the detailed contracts.

Managed Pages are authored as `pages/<page>/{page.json,ko-KR.md,en.md}`; see `docs/page-manifest-v1.md` for link, readiness, publisher, and adoption rules.
