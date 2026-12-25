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
publication. This contract PR adds validation only: no Ghost mutation, no
Page content, and no publication workflow. Publisher support and explicit
operator adoption of an existing Ghost Page — asserted by exact Ghost page
ID and expected `updated_at`, never inferred from a slug match — are
separate follow-up work.
