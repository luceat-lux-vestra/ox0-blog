# Page manifest v1

Git is the canonical source for managed Ghost Pages, as it is for Articles.
A Page bundle mirrors the Article bundle without generalizing Articles into
polymorphic content:

```text
pages/<page>/
  page.json
  ko-KR.md
  en.md
```

## Manifest

`page.json` v1 has the Article manifest shape with `pageId` instead of
`articleId`: `version`, `pageId`, `requiredLocales`, `variants`,
`translationCheckpoint`, and `readiness`. Unknown fields fail closed.

- `requiredLocales` is exactly `["ko-KR", "en"]`. Bilingual Pages are
  mandatory; there is no English-only Page exception.
- Exactly one variant per required locale. Variant `source` is
  `<locale>.md` inside the bundle.
- `pageId`, `variantId`, and `slug` are lowercase hyphenated identifiers,
  unique across Articles and Pages.
- Publication metadata is restricted in v1: `tags` is `[]` (internal
  identity tags are publisher-owned), `featured` is `false`, `visibility`
  is `public`, and `featureImage`, `featureImageAlt`, and `canonicalUrl`
  are `null`.
- Pages have no claim-proof document. Page content is a link index, so the
  link rules below replace claim proof.

## Link rules

Raw HTML is not allowed in Page bodies. Every Markdown link in a Page
variant must have non-empty text and an absolute, credential-free HTTPS
URL on an allowlisted host:

- `github.com/luceat-lux-vestra` or one repository under it, excluding the
  private `engineering-governance` and `research-to-action` repositories
- `plugins.jetbrains.com`
- `blog.ox0.uk`
- `ek.ox0.uk`
- `ox0.uk`

## Repository validation

Every Markdown file under `pages/` must be claimed by a `page.json`
variant. Nested bundles and symlinks are not allowed. A missing `pages/`
directory is valid and means no managed Pages yet.

Run `npm run validate:pages`, or `npm run validate` for Articles and
Pages together.

## READY, SYNCED, and publication

READY (semantic review) and SYNCED (translation checkpoint) keep their
Article meanings and remain independent; neither authorizes merge or
publication. Publish and adoption require READY + SYNCED.

## Publisher and adoption

Managed Pages use publisher-owned internal tags `#ox0-page-…`,
`#ox0-locale-…`, `#ox0-source-…`, plus revision and sync evidence. Drift
outside Git refuses overwrite, as with Articles. Both locales are planned
before the first Ghost mutation.

`.github/workflows/page-ghost.yml` is the dispatch-only control surface:
exact current-main SHA, `plan-draft`, `draft`, `plan-publish`, `publish`,
and `adopt`. Publish requires `publish:<manifest>@<source_sha>`. Local draft, publish, and
adoption mutations likewise require exact-source confirmation
(`draft:`/`publish:` in `OX0_PAGE_CONFIRMATION`, `adopt:` in
`OX0_PAGE_ADOPT_CONFIRMATION`) bound to a clean working tree at that HEAD;
draft synchronization is a Ghost mutation, not a read-only plan.

An existing unmanaged Ghost Page is never adopted by slug match. Adoption
requires operator-asserted exact Ghost page ID, expected `updated_at`, and
slug, plus `adopt:<manifest>@<source_sha>`. The adopted locale keeps its
current status, receives the Git body and identity tags in the publisher
mutation, and the sibling locale is published. Stale `updated_at`, slug
mismatch, existing ox0 tags, or an already-owned identity refuse adoption.
