# Local LLM benchmark bonus 6: how much further can stronger tool use take a 30B model?

**Related benchmarks**

- [Hard10 deathmatch: ten hard coding tasks](/muse-glimmer-1-5-sol-hard-coding-deathmatch-en/): On the original strict checker, Glimmer GGUF passed 6/10 tasks and Sol passed 7/10. Sol’s count includes ARC192 E, whose worker reported self-testing; tool non-use was not independently established across the other native workers, so this is not a controlled tool-free comparison.
- [Bonus 2: Rust batch framework design and M1 implementation](/local-llm-benchmark-bonus-2-rust-batch-design-en/): All three completed Glimmer GGUF submissions failed compilation; Sol passed M1 on its first submission.
- [Bonus 3: Java 25 batch framework design and M1 implementation](/local-llm-benchmark-bonus-3-java-batch-design-en/): Both Java submissions compiled and passed all nine independent shared cases; Glimmer GGUF failed one of its own tests, so its M1 verdict remained FAIL.
- [Bonus 4: compiler/test feedback and Context7](/local-llm-benchmark-bonus-4-rust-feedback-context7-en/): Feedback-only arm A scored 84; feedback-plus-Context7 arm B scored 89. Both passed M1 and all nine independent checks, with one observation per arm.
- [Bonus 5: a real Arkst feature and independent evaluation](/local-llm-benchmark-bonus-5-arkst-contract-feedback-en/): On the same Arkst task, Glimmer GGUF passed 22/24 (91.67) and Sol High 24/24 (100), under different workflows.

These experiments do not share identical tasks and evaluation conditions, so they are not combined into an overall model ranking.

In [Bonus 5](/local-llm-benchmark-bonus-5-arkst-contract-feedback-en/), Muse Glimmer 1.5 30B GGUF scored 91.67 (22/24) on a real Rust feature implementation task. That was fairly close to GPT-6.2 Sol High’s 100 (24/24), even though the local model made limited use of Rust Analyzer and did not call Context7.

This time, the same local model repeated the task with stronger tool-use requirements. **It scored 95.83 (23/24), passing one more feature case than before and coming within one case of the previous Sol High reference.**

![The same 24 held-out feature cases: Glimmer B8 22/24, B9 23/24, and Sol High B8 24/24. All passed 14 unscored controls.](../../assets/articles/local-llm-benchmark-bonus-6-arkst-tool-evidence/heldout-comparison.png)

## 1. Same task, stronger tool use

The task remained the regular-expression transformation feature in [Arkst #198](https://github.com/luceat-lux-vestra/arkst/issues/198). We held the 627-file baseline, 25 cumulative public acceptance cases, 1,992 existing regression tests, 24 independent scored feature cases and 14 unscored controls fixed.

The local setup was also unchanged: Muse Glimmer 1.5 30B INT4-Q4_K GGUF on an Apple M1 Max with 64GB, OMP 19.8.14, xhigh reasoning, a 262,144-token context setting, 65,536 maximum output tokens, and Rust/Cargo 1.101.0.

The fresh session strengthened stage-specific source navigation and relevant documentation retrieval. Instead of treating tool availability as evidence of use, we checked whether actual returned evidence was relevant to the task. Compiler, test and ordinary tool errors remained actionable feedback for another revision. The new model session did not receive the previous candidate implementation or any hidden evaluation cases.

## 2. Actual results

| Evaluation | Glimmer B8 | Glimmer B9 | Sol High B8 |
|---|---:|---:|---:|
| Independent scored feature cases | 22/24 | **23/24** | 24/24 |
| Task score (out of 100) | 91.67 | **95.83** | 100 |
| Unscored controls | 14/14 | 14/14 | 14/14 |
| Public acceptance | 25/25 | 25/25 | 25/25 |
| Full regression | 2,011/2,011 | 1,997/1,997 | 1,995/1,995 |

B9 also passed cargo check. All three candidates passed the same 1,992 existing regression tests. Their additional tests were authored by the respective models, so differences in total regression counts are not measures of independently equivalent coverage.

Qualifying S1 required 11 native execution windows. S2 then reached 13/13, S3 reached 19/19, and S4 and S5 both reached 25/25. The result came from repeated verification and correction, not a one-shot implementation. The final unchanged candidate was evaluated once on the frozen independent cases; no results from that evaluation were fed back to the model.

## 3. Did the model actually use the tools?

| Actual calls | Glimmer B8 | Glimmer B9 |
|---|---:|---:|
| Rust Analyzer attempts / successful responses | 3 / 2 | **12 / 11** |
| B9 navigation results independently accepted as relevant | — | **9** |
| Context7 calls | 0 | **2** |

B9’s two Context7 calls formed one library-resolution and documentation-query pair. At S2, the returned public documentation for fancy-regex 0.16.2 was pertinent to lookahead and backtracking. The requested byte-offset API detail was not returned, so we do not credit that detail as verified. The earlier Sol High run also had five successful Rust Analyzer calls and two Context7 attempts; the documentation arrived after its S2 submission.

The 19 normally settled native execution windows totalled **1 hour 46 minutes 26 seconds** of native work. The elapsed calendar time from first dispatch to the independent score was **2 hours 48 minutes 54 seconds**. The model reported 93,615 output tokens, with zero manual approval requests. The absence of manual approval requests reflects the bounded, pre-authorized workflow, not blanket permissions.

Native work time includes tool and context processing; calendar time also includes verification, review and control intervals. Neither is pure generation speed or a matched cost comparison between models.

## 4. Conclusion

On this Rust feature task, under a workflow with stronger stage-specific verification and actual tool evidence, the local 30B model reached 23/24. The gap to the earlier Sol High reference was 4.17 points, or one scored feature case. This is measured evidence that a local model can deliver substantial results on a complex development task.

B9 was, however, an informed repeat of the same task under a stronger workflow. It was not independent generalization to a new task or a controlled experiment isolating the causal effect of tools. Its 95.83 score measures feature completion on this particular frozen task, not universal coding intelligence or equivalence to a frontier model.

For similar local coding tasks with objective, independently testable acceptance criteria, merely connecting tools is not enough. Verify the relevance of actual returned evidence, use small testable stages, turn failures into feedback, and retain a separate independent final evaluation.

Public evidence: [B9 aggregate results](https://github.com/luceat-lux-vestra/ox0-blog/blob/1777c32cae658f37d7843b18805bc3be4a09de2e/assets/articles/local-llm-benchmark-bonus-6-arkst-tool-evidence/aggregate-metrics.json) · [Evidence scope and evaluation limits](https://github.com/luceat-lux-vestra/ox0-blog/blob/1777c32cae658f37d7843b18805bc3be4a09de2e/assets/articles/local-llm-benchmark-bonus-6-arkst-tool-evidence/EVIDENCE-SCOPE.md). Hidden case details, candidate implementations, and raw execution records remain withheld to preserve future independent trials.
