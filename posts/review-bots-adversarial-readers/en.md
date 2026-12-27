I adopted several review bots across the repositories I manage — knowledge and publishing projects, product repositories such as MarkFlow, zMyBatis, oxide-batch, erdMaid, and zed-spring-tools, and private governance/research repositories I only count in aggregate below. I enabled CodeRabbit, HeyDeer, Kilo, Qodo, cubic, Gitar, PR Lens, and, briefly, Greptile on my pull requests.

My conclusion after about five weeks of living with them: review bots are useful as adversarial readers. They are not merge authorities. The value does not come from the bots alone; it comes from triage discipline.

## Scope: managed targets, from adoption to today

This is not a sample of every repository I own, and it is not a latest-5 sample. The scope is the managed target registry I maintain through Engineering Portfolio (EP, a GitHub Project registry) and a private governance registry: 18 repositories. I recounted every pull request in those repositories where a review bot commented, from when I adopted each bot to 2026-12-27: **332 PRs and 1,839 review threads** (1,834 attributed to the eight bots below, plus 5 whose author the recount could not attribute).

- Knowledge and publishing: engineering-knowledge, ox0-blog, ox0-uk, ox0-research, ox0-press
- Governance and research (private, aggregate counts only): two private repositories
- Product repositories: zed-spring-tools, MarkFlow, oxide-batch, oxide-batch-workloads, zMyBatis, erdMaid, crossinput, arkst, payment-reference
- Profile and organization meta: luceat-lux-vestra (profile), .github

I adopted them in stages, which matters for any comparison. I started with CodeRabbit on 2026-11-19, then adopted PR Lens, Qodo, Kilo, HeyDeer, and Gitar on MarkFlow on 2026-11-22. I rolled them out across the other managed repositories mainly between 2026-12-13 and 2026-12-20, as I created repositories or enabled each bot per repository. I adopted cubic on 2026-12-11. Greptile was a short trial: I enabled it only on 2026-12-12/13, for zMyBatis #598/#601/#602 and MarkFlow #701, and did not roll it out further in this scope. So if a bot is absent from a repository in November, that usually means I had not enabled it there yet. The counts below cover my whole adoption-to-today window, not a controlled same-period trial.

### Full-window counts (adoption to 2026-12-27, 332 PRs)

| Bot | PRs present | Threads | Resolved | Owner replies in threads |
|---|---:|---:|---:|---:|
| CodeRabbit | 328 | 563 | 543 | 293 |
| PR Lens | 252 | 32 | 30 | 16 |
| Qodo | 209 | 102 | 94 | 27 |
| HeyDeer | 186 | 461 | 442 | 174 |
| Kilo | 164 | 373 | 350 | 209 |
| Gitar | 113 | 160 | 157 | 73 |
| cubic | 43 | 139 | 136 | 64 |
| Greptile | 4 | 4 | 3 | 2 |

![Bar chart of review threads by bot: CodeRabbit 563, HeyDeer 461, Kilo 373, Gitar 160, cubic 139, Qodo 102, PR Lens 32, Greptile 4; bars total 1,834 attributed threads, plus 5 unattributed for 1,839 total. Bar color shows tier: S deep gold, A teal, B blue, C gray, unknown purple.](../../assets/articles/review-bots-adversarial-readers/threads-by-bot.svg)

![Bar chart of review threads by repository: zMyBatis 419, ox0-uk 259, MarkFlow 246, oxide-batch 218, erdMaid 149, ox0-blog 141, engineering-knowledge 107, two private repositories aggregated 87, oxide-batch-workloads 63, arkst 60, crossinput 35, zed-spring-tools 30, payment-reference 24, ox0-press 1.](../../assets/articles/review-bots-adversarial-readers/threads-by-repo.svg)

Thread volume by repository shows where the serious work is: zMyBatis 419 threads, ox0-uk 259, MarkFlow 246, oxide-batch 218, erdMaid 149, ox0-blog 141, engineering-knowledge 107. The remaining repositories account for 300 threads: oxide-batch-workloads 63, arkst 60, crossinput 35, zed-spring-tools 30, payment-reference 24, ox0-press 1, and the two private repositories combined 87, with ox0-research, the profile, and .github at 0. Distinct PRs by repository: MarkFlow 62, zMyBatis 42, oxide-batch-workloads 31, oxide-batch 28, erdMaid 27, ox0-blog 27, engineering-knowledge 26, arkst 14, zed-spring-tools 12, ox0-uk 10, crossinput 9, payment-reference 5, profile 2, ox0-research 1, ox0-press 1, .github 1, and the two private repositories combined 34. So the public, reader-verifiable part is 298 PRs and 1,752 threads; the private aggregate I can only report, not link, is 34 PRs and 87 threads. Presence is activity, not quality; resolution is not validity. Method limits: I found PRs by bot commenter search, so a bot that only edited a description or ran a check without commenting is missed; thread fetch was capped at 100 threads per PR; and adoption dates are first-observed in this scope, a proxy for when I enabled each bot. These totals are a dated snapshot as of 2026-12-27: the commenter searches that found the PRs carry no date bound, so rerunning them later will return a different, larger set and will not reproduce these historical totals — the per-repository breakdown above is the dated record. But this is the full managed window, not five recent PRs.

Severity labels the bots themselves assigned: CodeRabbit 121 Major / 432 Minor / 10 unlabeled; HeyDeer 72 High / 284 Medium / 105 Low; Kilo 16 Critical / 169 Warning / 184 Suggestion / 4 unlabeled; Qodo 102 High; cubic 10 P1 / 99 P2 / 30 P3; Greptile 1 P1 / 3 P2. Labels are not comparable across bots — Qodo calling everything High is itself a signal about calibration.

## What they caught

Serious cases from the major repositories, over the full window:

- **[MarkFlow #635](https://github.com/luceat-lux-vestra/MarkFlow/pull/635)**: Kilo flagged a critical fold-overlap check that counted MarkFlow's own folds from other controllers as foreign; HeyDeer caught a save/reopen proof reported from a second editor on the same document. **[MarkFlow #703](https://github.com/luceat-lux-vestra/MarkFlow/pull/703)**: HeyDeer flagged a workflow token passed into PR-controlled package production; Kilo and Qodo caught push/dispatch paths still rejected by helpers the PR claimed to widen.
- **[oxide-batch #749](https://github.com/luceat-lux-vestra/oxide-batch/pull/749)/[#760](https://github.com/luceat-lux-vestra/oxide-batch/pull/760)**: HeyDeer High findings on restart guarantees — a buffered PeekReader item promised across reopen, and uncertain writer outcomes (`UnknownCommit`) being replaced by plain failure when listeners/interceptors also failed. Those are exactly the semantics a batch framework must not blur.
- **[zMyBatis #601](https://github.com/luceat-lux-vestra/zMyBatis/pull/601)/[#602](https://github.com/luceat-lux-vestra/zMyBatis/pull/602)**: Qodo caught later errors hiding the first save failure and approval saves escaping the probe; Greptile's P1 and CodeRabbit's Major both hit successful CI runs hiding the API inventory. **[zMyBatis #581](https://github.com/luceat-lux-vestra/zMyBatis/pull/581)**: CodeRabbit flagged native result cell values being logged.
- **[ox0-blog #112](https://github.com/luceat-lux-vestra/ox0-blog/pull/112)/[#113](https://github.com/luceat-lux-vestra/ox0-blog/pull/113)**: Gitar flagged Ghost secrets running alongside pinned-checkout code that can write assets; cubic P1 showed a security invariant that stayed green if only the step label remained. Later, in the page publisher ([ox0-blog #128](https://github.com/luceat-lux-vestra/ox0-blog/pull/128)), bots found an undocumented Ghost payload field, confirmations not bound to an exact source SHA, and a 404 path that did not return null.
- **[ox0-uk #1](https://github.com/luceat-lux-vestra/ox0-uk/pull/1)**: HeyDeer High security findings — retention preserving references to repositories that became private, and same-name crates credited to unrelated projects.
- **[erdMaid #281](https://github.com/luceat-lux-vestra/erdMaid/pull/281)**: HeyDeer/Qodo caught Qodana workflow references that actionlint rejected, and incomplete SARIF being accepted as a clean verdict.
- **[engineering-knowledge #21](https://github.com/luceat-lux-vestra/engineering-knowledge/pull/21)/[#25](https://github.com/luceat-lux-vestra/engineering-knowledge/pull/25)/[#28](https://github.com/luceat-lux-vestra/engineering-knowledge/pull/28)**: CodeRabbit Major on transaction examples discarding pre-existing work on rollback; Kilo Critical on a hand-rolled YAML frontmatter parser diverging from Quartz.
- **[arkst #860](https://github.com/luceat-lux-vestra/arkst/pull/860), [crossinput #308](https://github.com/luceat-lux-vestra/crossinput/pull/308), [zed-spring-tools #241](https://github.com/luceat-lux-vestra/zed-spring-tools/pull/241)**: shell/config guard bypasses via multiline quoted commands, stale audit claims readers would trust, and a freshness fixture mutating the Java setting instead of Node.

CodeRabbit's full review repeatedly found majors the incremental bots missed — adoption revalidation and tracked-path quoting in ox0-blog are recent examples. That is why I put it last in my gate.

## False positives and noise

Also repeatedly:

- A bot repeatedly flagged a line-length rule as missing from a Markdown lint config that deliberately disabled every rule except a structural few. The warning was redundant with the config's stated intent.
- Duplicate findings are common: three bots flag the same line, and only one adds information.
- Comment floods are real. One long-lived zMyBatis PR accumulated hundreds of comments and reviews; minimizing collapsed them but did not reduce the count. Noise has a cost even when each comment is individually harmless.
- Bots confidently restate the diff back to you. When I read those, I learn nothing I did not already write.

## My merge gate

1. Triage every other bot first: apply valid findings, refute invalid ones with a stated basis, resolve every thread. Nothing unresolved.
2. Then request CodeRabbit full review as the final gate on public repositories. It is quota-limited — per account and per repository — so I disable auto-review with `.coderabbit.yaml` and spend the quota once, on the final head.
3. Private repositories do not get that gate; other bots and checks carry it.
4. A fix after the final review means a new final review. The gate binds to the exact head, or it is theater.

## Triage rules

- Valid finding: fix it, reply with the commit, resolve.
- Invalid finding: refute with basis — a test, a spec, a counterexample — then resolve. "Won't fix" without basis teaches nothing and convinces nobody.
- Duplicate: resolve pointing at the thread that carries the fix.
- Every thread resolved before merge. An unresolved thread is an unmade decision.

## My judgment, not a benchmark

This is not a controlled benchmark, and I did not adjudicate every thread for unique-valid, false-positive, or duplicate status. The ratings below are my maintainer judgment from triaging them, not measured rates. It is my own record: 332 PRs across the repositories I manage, from my first adoption on 2026-11-19 to 2026-12-27, one maintainer — me — and no blind scoring. Read it as field notes from the person who paid the triage cost.

| Bot | Unique valid | False positives | Duplicates | Severity of catches | Noise | Quota/cost |
|---|---|---|---|---|---|---|
| CodeRabbit (full) | High — majors others missed | Low | Low | Major/minor | Low when manual | Quota per account+repo; final gate only |
| HeyDeer | Medium-high — precise, actionable | Low | Medium | Minor/major | Medium | Free tier in my use |
| Kilo | Medium | Medium — redundant config warnings | High | Minor | High | — |
| Qodo | Medium — payload/API shape | Low-medium | Medium | Minor/major | Medium | — |
| cubic | Medium — P1 invariant catches, many neutral checks | Low | Medium | P1/P2 | Low | — |
| Gitar | Medium — real catches where I enabled it; I did not activate it consistently (absent from engineering-knowledge) | Low-medium | Medium | Minor/major | Medium | OSS program |
| PR Lens | Low-medium | Medium | High | Minor | Medium | — |
| Greptile | Insufficient evidence — 4 PRs, one P1 catch | Unknown | Unknown | P1/P2 | Unknown | Short trial only |

Compressed into a tier list, my judgment is — I rank Kilo high for raw reporting volume (373 threads, unverified and duplicate-heavy) despite its noise — that is my preference, not verified coverage; Qodo covered more PRs (209 vs 164) and cubic is cleaner but lower-volume:

| Tier | Bots |
|---|---|
| S | CodeRabbit |
| A | HeyDeer, Kilo |
| B | cubic, Qodo |
| C | Gitar, PR Lens |
| ? | Greptile — insufficient evidence |

Exact full-window counts are in the scope table above: 332 PRs, 1,839 threads, adoption to 2026-12-27. These are activity and noise counts, not unique-valid quality; resolution is not validity.

## Costs

Time triaging, quota waits, comment floods, and the temptation to merge because "bots are green." Green bots plus green checks still missed stale PR evidence that I caught reading the diff myself. The bots I adopted review the diff; I am still the only one who reviews my own claim.

## Verdict

For now I am keeping CodeRabbit as my final gate and HeyDeer and Qodo as first readers; the other bots stay on trial until their unique catches justify their noise. If you adopt duplicates, trial them for a bounded period, measure their unique valid findings, then drop the noisiest — that is the rule I am applying to my own stack. I also need to activate Gitar properly or remove it: a bot I got approved but did not actually enable everywhere is pure overhead. And I do not let a bot summary substitute for reading my own diff.
