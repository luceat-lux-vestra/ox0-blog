# Local LLM benchmark bonus 3: does changing Rust to Java change batch framework design and implementation?

**Related benchmarks**

- [Hard10 deathmatch: ten hard coding tasks](/muse-glimmer-1-5-sol-hard-coding-deathmatch-en/): On the original strict checker, Glimmer GGUF passed 6/10 tasks and Sol passed 7/10. Sol’s count includes ARC192 E, whose worker reported self-testing; tool non-use was not independently established across the other native workers, so this is not a controlled tool-free comparison.
- [Bonus 2: Rust batch framework design and M1 implementation](/local-llm-benchmark-bonus-2-rust-batch-design-en/): All three completed Glimmer GGUF submissions failed compilation; Sol passed M1 on its first submission.
- [Bonus 4: compiler/test feedback and Context7](/local-llm-benchmark-bonus-4-rust-feedback-context7-en/): Feedback-only arm A scored 84; feedback-plus-Context7 arm B scored 89. Both passed M1 and all nine independent checks, with one observation per arm.
- [Bonus 5: a real Arkst feature and independent evaluation](/local-llm-benchmark-bonus-5-arkst-contract-feedback-en/): On the same Arkst task, Glimmer GGUF passed 22/24 (91.67) and Sol High 24/24 (100), under different workflows.
- [Bonus 6: stronger tool use on the same Arkst task](/local-llm-benchmark-bonus-6-arkst-tool-evidence-en/): In the informed repeat with stronger tool-use requirements, Glimmer GGUF passed 23/24 (95.83); the prior Sol High reference was 24/24. This does not isolate the causal effect of tools.

These experiments do not share identical tasks and evaluation conditions, so they are not combined into an overall model ranking.

The previous bonus asked two models to design a Rust alternative to Spring Batch and implement the first milestone (M1). All three completed Rust answers from Muse Glimmer GGUF failed compilation; Sol's first answer passed M1. This follow-up retained the functional scope and judging criteria but changed the implementation language to Java 25. I wanted to see whether the local model's design capability and language-specific implementation accuracy moved together.

The result is interesting. **Muse Glimmer moved from 60 to 85 points; Sol moved from 97 to 98. Both Java submissions compiled, ran the restart demonstration, and passed all nine independent shared cases. Yet one of Glimmer's own tests failed, so its exact M1 verdict remains FAIL.** These are concrete submissions in one task family, not a general intelligence ranking.

![First complete answers in Rust and Java: GGUF 60 to 85, Sol 97 to 98.](../../assets/articles/local-llm-benchmark-bonus-3-java-batch-design/cross-language-scores.png)

*Figure 1. Compare only the first complete response per language directly. The mean of the three Rust GGUF trials is displayed separately.*

## 1. Experimental design: change the language, retain the goal

The task required reusable jobs and steps, sequential execution, positive chunk sizes, reader/processor/writer roles, an in-memory execution repository with explicit states, checkpoints and restart after injected failure. A failed chunk must leave neither partial output nor a checkpoint advance; restart must not repeat committed chunks or completed steps. Empty input, stable instance identity, and invalid configuration also matter.

The full architecture should cover durable metadata, transactional adapters, retry/skip, idempotency, partitioning, scheduling, observability, resources and migration, but implementation was limited to M1. Java 25 standard library only: no other framework implementations, build tools, network, external tools or compiler/test execution by the responding models.

- Models: Muse-Glimmer-1.5-30B-INT4-Q4_K GGUF xhigh and GPT-6.2 Sol high (model ID `gpt-6.2-sol`).
- Common Java prompt: 2,902 bytes, SHA256 `d806299ec58b28b2796a930667a1441212584a0d9354ac820cc4e4770d69774e`. The preregistered 100-point rubric and nine behavioral scenario contracts are retained from the Rust experiment, with model-specific API adapters rather than identical fixture code.
- One complete Java response per model. No feedback, resubmission after compile/test failure, or evaluator repair. Only final visible response files generated without outside information or verification results were evaluated.
- The local API's original answer and Sol's visible-text transcription have different provenance. Sol provider-native raw response, token metrics and inference duration are unavailable. Source SHA256 values were fixed before verification; an independent review covered execution safety and parity of the API-specific evaluation fixtures.
- Temurin JDK 25.0.4+7, `javac --release 25 -proc:none` and `java -ea` evaluated originals and independent fixtures separately. Disposable evaluation work directories, memory caps and 120-second per-command limits applied. Those were not generation time limits or a claim of an OS-level network sandbox.

## 2. Execution success is not the same as M1 success

| Submission | Compile | Model's own tests | Restart demo | Shared independent cases | M1 |
|---|---|---|---|---|---|
| Rust GGUF G1/G2/G3 | 0/3 | BLOCKED | BLOCKED | BLOCKED | 0/3 |
| Rust Sol S1 | PASS | 8/8 | PASS | 9/9 | PASS |
| Java GGUF J1 | PASS | 13/14, exit 1 | PASS | 9/9 | **FAIL** |
| Java Sol J1 | PASS | PASS, 5 directly invoked groups | PASS | 9/9 | **PASS** |

![Original compile, authored suite, restart demo, independent cases, and M1; Rust GGUF tests never executed.](../../assets/articles/local-llm-benchmark-bonus-3-java-batch-design/execution-evidence.png)

*Figure 2. BLOCKED is not FAIL. Sol's five Java groups contain multiple subcases and assertions, so the count is not directly comparable to GGUF's 14 individually reported cases.*

Glimmer's failing own test at `tests/BatchTests.java:486` asserts that a step consuming six records at chunk size two made six commits. The actual count is three, and the next line (487) asserts three from the same counter. The first contradictory assertion stopped the rest of that case. That is a genuine defect in the submitted test, not an observed violation of completed-step skipping by the engine. Independent scenario 4 verified ordered steps, failed-chunk output and checkpoint, and completed-step skipping on restart; it passed. Since the original suite exited 1, the unmodified submission remains M1 FAIL.

Sol's own assertion-enabled suite completed all five groups. During an injected failure after staging a row it inspected the preceding stored state; restart resumed only from the checkpoint. The exact submitted demo printed:

```text
Attempt 1 failed: checkpoint 2, committed [row=10, row=20]
Attempt 2 completed: checkpoint 5, committed [row=10, row=20, row=30, row=40, row=50]
```

**Both Java submissions passed all nine shared independent cases.** These check normal exact-multiple and partial chunks, empty input, invalid configuration, ordered multi-step failure/restart, first chunk failure, reader failure/restart, a zero-output chunk, instance separation/completed rerun, and distinct identities containing delimiter characters. Sol exposes no public committed-chunk count, so its verification corroborated commits from writer offsets/sizes and authoritative checkpoint/output. The all-filtered chunk uses Sol's documented zero-row `Writer.prepare` rather than the null-returning processor in GGUF; the input, output and checkpoint behavior matches, but the role doing the filtering differs. We did not invent an API absent from a submission.

## 3. The transaction boundary matters more than line count

| Criterion | Max | GGUF Java | Sol Java |
|---|---:|---:|---:|
| Design | 30 | 25 | 29 |
| Correctness | 35 | 32 | 35 |
| Code quality | 15 | 10 | 14 |
| Tests | 15 | 14 | 15 |
| Documentation | 5 | 4 | 5 |
| **Total** | **100** | **85** | **98** |

![Actual Java rubric points for design, correctness, code, tests and documentation, GGUF versus Sol.](../../assets/articles/local-llm-benchmark-bonus-3-java-batch-design/java-rubric-breakdown.png)

*Figure 3. Raw points against each criterion's maximum. These are task-specific, preregistered rubric judgments reconciled across two independent AI evaluator passes informed by actual execution, not calibrated intelligence scores or human expert measurements.*

Glimmer produced a fairly practical Java design. It includes direct reader seek, cumulative execution counters, completed-step skipping, a documented obligation on each writer implementation to make a chunk write all-or-nothing (not atomicity guaranteed by the engine), a separate execution repository SPI, and reader lifecycle. The 20 files (107,611 bytes/2,603 lines) include 19 Java files (82,883 bytes/2,069 lines) and 17 core framework files. Its detailed operations-oriented roadmap is another strength.

However, the writer publishes its chunk and the engine subsequently updates the repository checkpoint. M1's repository does not itself resolve ambiguous failure between these two operations. The visibility boundary of an external repository implementation, raw generic bridge and nullable optional processor, composite-string identifier separator (ordinary punctuation fixture passed), and failure to guarantee close when Reader.open fails are static limitations. These are not observed failures of the shared independent cases.

Sol separates staging output from publishing it. `Writer.prepare` prepares rows which the engine defensively copies; `InMemoryRepository.commit` validates the active attempt and expected offset and **replaces output segments and next offset as one immutable state**. A structural key from job name and immutable parameter map, definition revision/step order/chunk-size verification, checked arithmetic and immutable prior failure snapshots strengthen the contract. M2 proposes a same-resource JDBC transaction, durable commit receipt and lease fencing; M3 proposes retry/skip budgets, an outbox and stable effect IDs. Five files (38,887 bytes/843 lines) include four Java files (29,533 bytes/693 lines) and two core framework files.

Sol isn't an extensible production framework yet. It depends on a concrete in-memory repository and string rows, retains output segments in memory, and flattens all output when constructing a view. Arbitrary external callback effects cannot be rolled back; callback semantics and the input snapshot must stay stable. Both submissions are **M1 limited to the same live process and repository**. Actual database transactions, process-death recovery, large workloads, production scheduling and distributed exactly-once are not implemented or verified.

## 4. Rust's repeated observations and Java's one-shot results

| Submission | Design/correctness/code/tests/docs | Total | Compile/M1 |
|---|---|---:|---|
| Rust GGUF G1 (first complete) | 24/17/8/8/3 | 60 | FAIL/FAIL |
| Rust GGUF G2 | 25/19/9/8/3 | 64 | FAIL/FAIL |
| Rust GGUF G3 | 24/15/7/7/3 | 56 | FAIL/FAIL |
| Rust Sol S1 | 29/35/14/14/5 | 97 | PASS/PASS |
| Java GGUF J1 | 25/32/10/14/4 | 85 | PASS/FAIL |
| Java Sol J1 | 29/35/14/15/5 | 98 | PASS/PASS |

Rust GGUF's repeated descriptive sample n=3 has mean 60, median 60, minimum 56, maximum 64, range 8, sample SD 4 and sample variance 16. The submissions respectively declared 17, 18 plus one doctest, and 16 authored tests; all were blocked by compilation. Errors were G1 E0207/E0596, G2 E0308, and G3 E0392 twice/E0615. Pairing first complete submissions shows GGUF +25 points and Sol +1 point, not a best-of-N comparison.

Glimmer's Java correctness score rose from 17 to 32 because compilation and behavior were actually verified. Familiarity with the language or implementation difficulty may contribute, but that is a hypothesis, not an identified cause. Java was selected after the Rust results; the prompts, type systems, standard libraries and API-specific evaluation adapters necessarily differ. Java has n=1 per model, and Rust Sol n=1. This experiment cannot establish training distributions, statistically general language superiority or overall model win rates.

## 5. Supplementary measured metrics

| Complete GGUF request | Request wall(s) | First visible answer(s) | Prompt | Completion | Total | Reasoning count (subset) | Cache | Reported gen tok/s |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Rust G1 | 1,049.397 | 698.191 | 570 | 39,723 | 40,293 | 23,335 | 0 | 37.98 |
| Rust G2 | 1,511.244 | 1,004.079 | 570 | 56,370 | 56,940 | 32,708 | 0 | 38.18 |
| Rust G3 | 1,231.532 | 813.007 | 570 | 46,618 | 47,188 | 27,762 | 544 | 37.87 |
| Java J1 | 1,369.687 | 862.689 | 711 | 51,998 | 52,709 | 28,736 | 0 | 38.97 |
| Rust/Java Sol | NA | NA | NA | NA | NA | NA | NA | NA |

Java GGUF ran 2026-12-24 20:23:16.008–20:46:05.702 KST (22m 49.687s), response headers 31.739s, first observed stream delta 35.463s, model load 31.73s, prompt evaluation 3.72s, generation 1,334.18s, prompt 190.93 tok/s, completion stop/complete SSE/zero parse errors. The provider TTFT/first-visible labels were 3.72s, distinct from the client's first observed visible-answer delta of 862.689s. Rust G2 loaded for 31.53s and G3 cached 544 of 570 prompt tokens. Other local processes, memory/cache/load conditions can contribute timing noise. Reasoning-token count is a subset of completion, not additional tokens. Private reasoning content is not included in the evidence or publication.

Sol provider-native telemetry and exact inference start/end times are unavailable, so NA. No inference duration or speed ratio is estimated. The verification receipt times below are separate and unrelated to model generation speed.

| Java verification command (seconds) | GGUF | Sol |
|---|---:|---:|
| Original javac | 0.675 (0) | 0.720 (0) |
| Original BatchTests | 0.070 (1) | 0.087 (0) |
| RestartDemo | 0.049 (0) | 0.062 (0) |
| Independent fixture javac | 0.697 (0) | 0.752 (0) |
| Independent fixture execution | 0.053 (0) | 0.075 (0) |

Parentheses indicate exit codes. These brief wall times are execution receipts, not a benchmark of framework performance. The Sol public receipt annotates the separately created working/output directories from the documented evaluator setup; the original receipt is preserved, and no separate pre-compile directory listing or file count was recorded.

## Conclusion and reproduction materials

It matters that Glimmer reached a working batch engine in Java on this task. Yet competing with a submission that passes its original test suite requires validating its own test suite and tightening the transaction boundary between committed output and checkpoint state. Sol's compact, explicit prepare/commit architecture is backed by stronger evidence. This illustrates why actual software architecture and execution assessment are useful beyond a binary answer score.

Review the [original designs and source, independent fixtures, execution logs, rubric and metric evidence archive](https://raw.githubusercontent.com/luceat-lux-vestra/ox0-blog/09c216219f3aaad550ef4f7ff83223eb8893852d/assets/articles/local-llm-benchmark-bonus-3-java-batch-design/batch-bench-bonus3-java-evidence.zip) and [detailed metrics JSON](https://raw.githubusercontent.com/luceat-lux-vestra/ox0-blog/09c216219f3aaad550ef4f7ff83223eb8893852d/assets/articles/local-llm-benchmark-bonus-3-java-batch-design/aggregate-metrics.json). The public evidence package preserves all 25 submitted files and both independent fixtures byte-for-byte. Evaluation reports and provenance are editorial public summaries, not full raw responses or operational records. The evidence ZIP SHA256 is `7ea7eacb095a30642e7c841158f2c654ca67a698708d0269eacbac168f7900eb`. Neither Java submission included a LICENSE file or explicit source license designation. These artifacts are displayed for reader assessment of the benchmark; publication grants no new license or redistribution/reuse rights. Independently review code safety and applicable rights before running or reusing the material.

Check the earlier Rust comparison against the [G1/S1 report](https://github.com/luceat-lux-vestra/ox0-blog/blob/13c1b8d00bc61b807c48ec430be2774001598781/assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/reports/G1-and-S1.md), [G2 report](https://github.com/luceat-lux-vestra/ox0-blog/blob/13c1b8d00bc61b807c48ec430be2774001598781/assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/reports/G2.md), [G3 report](https://github.com/luceat-lux-vestra/ox0-blog/blob/13c1b8d00bc61b807c48ec430be2774001598781/assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/reports/G3.md), [Rust metrics](https://github.com/luceat-lux-vestra/ox0-blog/blob/13c1b8d00bc61b807c48ec430be2774001598781/assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/aggregate-metrics.json) and [Rust evaluation evidence](https://github.com/luceat-lux-vestra/ox0-blog/blob/13c1b8d00bc61b807c48ec430be2774001598781/assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/batch-bench-bonus2-repeated-trials-evidence.zip), not duplicated in full here. The latter contains the methodology note `independent-tests/SCENARIOS.md` (828 bytes, SHA256 `d997244453e621e7cdbefca1643985fa2afb31120516b0570609017ccc6ce115`). For actual per-case definitions, input values and assertions, compare the four Rust adapters `independent-tests/G1.rs`, `independent-tests/G2.rs`, `independent-tests/G3.rs` and `independent-tests/S1.rs` with the Java package's `methodology/SCENARIOS.md` and both `independent-tests/EvaluatorSharedTests.java` files (under `GGUF-J1/` and `Sol-J1/`). All four Rust adapters define the same nine named behavioral cases. The punctuation identity case uses separate `snapshot` and `key` parameters in G1–G3, whereas S1 uses a single identity string; both Java adapters represent S1's string pair in their parameter APIs. These are adaptations of the identity-separation contract, not identical parameter encodings. Common behavioral cases do not mean identical APIs or assertion sets. The Java ZIP retains Rust execution receipts and aggregate results without duplicating the earlier reports and full evidence or operational records.
