# Local LLM benchmark bonus 5: how close can a local model get to frontier coding on a real Rust project?

**Related benchmarks**

- [Hard10 deathmatch: ten hard coding tasks](/muse-glimmer-1-5-sol-hard-coding-deathmatch-en/): On the original strict checker, Glimmer GGUF passed 6/10 tasks and Sol passed 7/10. Sol’s count includes ARC192 E, whose worker reported self-testing; tool non-use was not independently established across the other native workers, so this is not a controlled tool-free comparison.
- [Bonus 2: Rust batch framework design and M1 implementation](/local-llm-benchmark-bonus-2-rust-batch-design-en/): All three completed Glimmer GGUF submissions failed compilation; Sol passed M1 on its first submission.
- [Bonus 3: Java 25 batch framework design and M1 implementation](/local-llm-benchmark-bonus-3-java-batch-design-en/): Both Java submissions compiled and passed all nine independent shared cases; Glimmer GGUF failed one of its own tests, so its M1 verdict remained FAIL.
- [Bonus 4: compiler/test feedback and Context7](/local-llm-benchmark-bonus-4-rust-feedback-context7-en/): Feedback-only arm A scored 84; feedback-plus-Context7 arm B scored 89. Both passed M1 and all nine independent checks, with one observation per arm.
- [Bonus 6: stronger tool use on the same Arkst task](/local-llm-benchmark-bonus-6-arkst-tool-evidence-en/): In the informed repeat with stronger tool-use requirements, Glimmer GGUF passed 23/24 (95.83); the prior Sol High reference was 24/24. This does not isolate the causal effect of tools.

These experiments do not share identical tasks and evaluation conditions, so they are not combined into an overall model ranking.

Can a local 30B model approach a frontier model's results on a real software project when it receives enough actionable feedback? Our earlier [Rust experiment](/local-llm-benchmark-bonus-4-rust-feedback-context7-en/) showed that compiler and test feedback improved Glimmer's results. This time, the task was to implement a feature in an existing codebase.

**The result: Glimmer scored 91.67 (22/24), while Sol High scored 100 (24/24).** Both candidates passed all 25 public acceptance tests and the required Rust regression gate. Glimmer missed two independent held-out feature cases. The local 30B model came remarkably close on this particular task, although this does not establish equal unaided intelligence, efficiency, or coding ability across tasks.

![Glimmer passed 22/24 scored feature cases; Sol High passed 24/24. Both passed all 14 unscored controls.](../../assets/articles/local-llm-benchmark-bonus-5-arkst-contract-feedback/heldout-comparison.png)

## 1. Implementing a feature in a real project

The task was [Arkst's public issue #198](https://github.com/luceat-lux-vestra/arkst/issues/198): a regular-expression transformation compatible with Quarkdown v2.5.1's `.match(content, pattern, replacement)`. It is more than string replacement. It involves existing parser and binding rules, callable execution, preserving inline content and source locations, and making failures atomic. The selected Typst output path was tested.

After strengthening the evaluation contract, both models used the same fixed baseline and test sets.

| Item | Condition |
|---|---|
| Baseline | Arkst [fixed commit](https://github.com/luceat-lux-vestra/arkst/commit/d4f04ad0272d77424d249b7b124a6693a1c698b7), 627 files |
| Public acceptance | Cumulative 7/13/19/25 cases, including explicit and contextual body callbacks |
| Regression floor | 1,992 existing tests in the selected Rust packages, plus model-authored tests |
| Independent held-out evaluation | 14 controls and 24 equally weighted feature cases, frozen in advance |
| Glimmer | Muse Glimmer 1.5 30B INT4-Q4_K GGUF, xhigh, Apple M1 Max 64GB, OMP 19.8.14 |
| Sol | GPT-6.2 Sol High, separate isolated working environment |
| Development tools | Rust/Cargo 1.101.0, actual Rust Analyzer and Context7 access available to both |

The models received the task contract, permitted source, public tests, and actual failure feedback. Independent reviews checked whether the source-grounding evidence was sound and whether source scope and test integrity were preserved. Reviewers did not provide implementation patches or held-out cases. Glimmer used native OMP, while Sol used a separate participant environment with an actual Rust Analyzer relay. The evaluation contract was identical, but this is not a perfectly symmetric, controlled A/B test of the agent workflows.

## 2. Improving the local model's result

The key was to split the work into small, end-to-end contracts and feed actual compiler, test, and ordinary tool errors back into the next revision. Instead of treating each failure as the end of the task, the model investigated the cause within the permitted scope and was tested again.

| Public verification stage | Actual Glimmer result |
|---|---:|
| S1: explicit and contextual callbacks | Compile block → 4/7 → 7/7 |
| S2: matching and callback execution | 13/13 |
| S3: inline structure and provenance | 19/19 |
| S4: diagnostics and failure atomicity | 22/25 → 24/25 → 25/25 |
| S5: comprehensive gate | 25/25 plus full regression pass |

The 24/25 S4 candidate repaired the earlier diagnostic failures but introduced a regression in one S3 case. The workflow returned to S3, verified 19/19 again, and then reached 25/25. The previous accepted behavior remained part of the cumulative gate.

S5 also executed the model-authored tests. After resolving compilation problems, one authored assertion failed. The model corrected the assertion using the actual failure feedback. Independent review confirmed that the previous test mistook required source echo for transformed output, and that the correction did not remove the test. The fixed public acceptance and existing tests were not weakened. Ultimately, all 2,011 tests passed, including the 1,992-test baseline and 19 additional authored tests. Those additional tests are regression checks, not independent held-out evidence.

![Public acceptance progressed through cumulative stages, with S4 improving from 22/25 to 24/25 and finally 25/25.](../../assets/articles/local-llm-benchmark-bonus-5-arkst-contract-feedback/public-progression.png)

## 3. The real gap appeared in the held-out evaluation

Passing every public test does not establish that the same candidate handles unseen inputs. Both final candidates were therefore frozen and evaluated exactly once against the same pre-frozen hidden set.

| Evaluation | Glimmer GGUF | Sol High |
|---|---:|---:|
| Public acceptance | 25/25 | 25/25 |
| Full regression | 2,011/2,011 | 1,995/1,995 |
| Model-authored tests above baseline | 19 | 3 |
| Independent controls (unscored) | 14/14 | 14/14 |
| Independent scored features | **22/24** | **24/24** |
| Task score (equal weighting) | **91.67/100** | **100/100** |

The score is 100 × passed feature cases / 24. All controls passed, all cases were executed, and source, dependency cache, and fixture identity were preserved. The observed gap on this task is 8.33 points. No held-out case identities or failure results were fed back to either model. Readers can examine the [public aggregate measurements](https://github.com/luceat-lux-vestra/ox0-blog/blob/6d50cdde3fa9cbcee5278215818d9d437bad59e5/assets/articles/local-llm-benchmark-bonus-5-arkst-contract-feedback/aggregate-metrics.json) and [evidence scope](https://github.com/luceat-lux-vestra/ox0-blog/blob/6d50cdde3fa9cbcee5278215818d9d437bad59e5/assets/articles/local-llm-benchmark-bonus-5-arkst-contract-feedback/EVIDENCE-SCOPE.md). The held-out case identities, failure details, candidate implementations, and raw records are withheld to preserve future test independence, so the public aggregate is not a fully reproducible copy of the hidden evaluator.

An earlier Glimmer candidate under a different evaluation condition passed 32/32 public cases but did not pass the comprehensive regression gate, and a separate held-out diagnostic returned 17/24. That result was a diagnostic of an ineligible candidate, not a formal score comparable to the new 22/24.

## 4. Applying this workflow in OMP

The local experiment ran with xhigh reasoning, a 262,144-token context and a 65,536 maximum output setting. Two actual Rust Analyzer queries succeeded out of three attempts; Context7 was available but was not called during the final Glimmer workflow. Sol successfully completed five Rust Analyzer queries and used Context7, although its documentation result arrived after its S2 submission. The experiment does not isolate causal effects of individual tools or settings.

To apply the same approach in an ordinary OMP session:

1. Fix the baseline branch and existing tests, and ensure language-aware navigation such as Rust Analyzer is available.
2. Start with a read-only contract map of the parser, binder, evaluator, output path and existing implementations. Require source evidence.
3. Request a small end-to-end feature slice with explicit acceptance conditions. For example, both explicit and body callback forms must work.
4. Independently compile and run public tests. Feed back actual failures so the model can investigate and revise. Return ordinary tool-input errors as feedback, while preserving source and security permission boundaries.
5. Keep the earlier accepted behavior in cumulative tests. Finally run the existing regression suite and model-authored tests, and retain additional acceptance cases that the model has never seen.

This is not a claim that OMP automatically provides this complete evaluation harness. In the experiment, an external verification controller managed stages and delivered actual results. The same workflow can be applied manually or connected through project-specific verification scripts. Preauthorizing carefully scoped source reads, edits and tests reduces repetitive interruptions without granting blanket approval for out-of-scope access.

## 5. Measured local effort and timing limits

The 15 normally completed local model-work windows added up to approximately **2 hours 35 minutes 21 seconds**. Across all 18 dispatched windows, including unsettled runs, dispatch-to-end time totaled about 3 hours 15 minutes 4 seconds. The calendar elapsed time from the first dispatch to the completed formal held-out evaluation was about 8 hours 40 minutes, including verification, review and waiting. The normally completed windows reported 116,697 output tokens. These windows include tool activity and context processing, so they are not measurements of pure token-generation speed.

Sol's execution interface and feedback trajectory differed, so equivalent pure model latency is not available. The independent evaluator itself took 41.09 seconds for Glimmer and 39.95 seconds for Sol. That measures validation of the completed candidates, not how long each model spent implementing them.

In the earlier [Rust batch one-shot experiment](/local-llm-benchmark-bonus-2-rust-batch-design-en/), all three Glimmer trials failed to compile, while Sol passed with 97 points. In the [Java batch task](/local-llm-benchmark-bonus-3-java-batch-design-en/), Glimmer scored 85 and Sol 98; Glimmer failed one of its own tests (M1 FAIL), while Sol passed. In the [Rust feedback experiment](/local-llm-benchmark-bonus-4-rust-feedback-context7-en/), Glimmer improved to 89 with documentation and feedback, compared with the earlier Sol reference of 97. These tasks use different rubrics; their scores should not be combined.

Together, the results show that a local model can read an existing project and perform substantial design, implementation, and debugging work with structured verification. Sol showed stronger completion across these observed tasks and passed more independent held-out cases on this task. The local run required sustained feedback and time; relative implementation time and cost were not measured.

## Conclusion

Glimmer passed every public case and the comprehensive regression gate on a real Rust project, then passed 91.67% of the frozen independent feature cases. On this task, it approached the frontier model Sol High's result. Two held-out cases nevertheless failed, and achieving the result required substantial work.

The practical opportunity is not simply to switch model names, but to build a workflow with verifiable contracts and real error feedback. A local model can take on independently testable development work, while more complex design changes and generalization require additional review. This experiment supports the usefulness of that combination. It does not establish a universal coding-intelligence score or immediate production readiness.
