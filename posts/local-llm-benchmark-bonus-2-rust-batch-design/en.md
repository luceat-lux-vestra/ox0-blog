# Local LLM Coding Benchmark, Bonus 2: Designing and Implementing a Rust Batch Framework

**Related benchmarks**

- [Hard10 deathmatch: ten hard coding tasks](/muse-glimmer-1-5-sol-hard-coding-deathmatch-en/): On the original strict checker, Glimmer GGUF passed 6/10 tasks and Sol passed 7/10. Sol’s count includes ARC192 E, whose worker reported self-testing; tool non-use was not independently established across the other native workers, so this is not a controlled tool-free comparison.
- [Bonus 3: Java 25 batch framework design and M1 implementation](/local-llm-benchmark-bonus-3-java-batch-design-en/): Both Java submissions compiled and passed all nine independent shared cases; Glimmer GGUF failed one of its own tests, so its M1 verdict remained FAIL.
- [Bonus 4: compiler/test feedback and Context7](/local-llm-benchmark-bonus-4-rust-feedback-context7-en/): Feedback-only arm A scored 84; feedback-plus-Context7 arm B scored 89. Both passed M1 and all nine independent checks, with one observation per arm.
- [Bonus 5: a real Arkst feature and independent evaluation](/local-llm-benchmark-bonus-5-arkst-contract-feedback-en/): On the same Arkst task, Glimmer GGUF passed 22/24 (91.67) and Sol High 24/24 (100), under different workflows.
- [Bonus 6: stronger tool use on the same Arkst task](/local-llm-benchmark-bonus-6-arkst-tool-evidence-en/): In the informed repeat with stronger tool-use requirements, Glimmer GGUF passed 23/24 (95.83); the prior Sol High reference was 24/24. This does not isolate the causal effect of tools.

These experiments do not share identical tasks and evaluation conditions, so they are not combined into an overall model ranking.

Algorithmic coding problems measure something important, but designing a reusable framework is a different task. How well can a model turn an architectural idea into working software when it cannot consult an existing implementation or receive compiler feedback?

For this experiment, I asked Muse Glimmer 1.5 30B GGUF and GPT-6.2 Sol to design a Rust alternative to Spring Batch, then implement only the first milestone of their own roadmap. I also collected two additional complete Glimmer responses to the same unchanged prompt. This makes it possible to examine not just the first result, but variation between independently generated solutions.

**Glimmer scored 60, 64, and 56 points out of 100. All three submissions were blocked by Rust compilation errors. Sol scored 97/100 and passed the mandatory M1 execution gate.** The interesting part, however, is what the models got right and wrong about transaction boundaries, checkpoints and restart semantics.

## 1. Experimental setup

| Item | Condition |
|---|---|
| Local contestant | Muse-Glimmer-1.5-30B-INT4-Q4_K (GGUF), xhigh |
| Comparison contestant | GPT-6.2 Sol, high |
| Complete responses evaluated | Glimmer 3 (G1, G2, G3); Sol 1 (S1) |
| Task | Same frozen English prompt; each response is a standalone one-shot submission |
| Scope | Full architecture and phased roadmap; implement M1 only |
| Constraints | Blank project; stable Rust, Cargo and standard library only |
| During generation | No internet, external tools, existing framework source, or compiler feedback |
| Validation | Apple Silicon M1 Max, macOS 27.0.1 ARM64, Rust/Cargo 1.100.1, offline |

This was not a task to copy Spring Batch or oxide-batch. The models had to design the API and internals themselves. Required features included reusable reader, processor and writer roles, ordered multiple steps, a positive configurable chunk size, explicit execution state and an in-memory repository, stable job-instance identity and checkpoint/resume. Empty input and invalid configuration were mandatory cases.

The crucial invariant was:

> A failed chunk must leave neither partially committed output nor an advanced checkpoint. Restart must not repeat committed chunks or completed steps.

M1 deliberately did not require durability across process death. Later architectural milestones had to address persistent metadata, transactional adapters, retry/skip, idempotency, partitioning/concurrency, scheduling, observability, resource management, migration and extensions.

G1, G2 and G3 are the completed transmission attempts 3, 4 and 5. The earlier technical and user interruptions are not model errors, scored responses or part of the successful-run timing statistics. After evaluating G1, I decided to collect G2 and G3 and froze the repeat-trial protocol before inspecting their answers. The two additional Glimmer responses were fresh answers, not revisions prompted by compile errors. Each complete answer was preserved and evaluated without repair. Sol has only one complete response in this experiment; the sample sizes are unequal.

## 2. Rubric and variation between responses

The 100-point rubric and its category allocation were frozen before inspecting the implementations. Two separate AI evaluator passes, one static review and one including execution evidence, agreed on the reported scores. This is an in-house structured AI assessment, not independent human expert review, a standardized benchmark score, or a calibrated intelligence index.

| Criterion | Max | G1 | G2 | G3 | GGUF mean | Sol S1 |
|---|---:|---:|---:|---:|---:|---:|
| Architecture and design | 30 | 24 | 25 | 24 | 24.33 | 29 |
| Implementation correctness | 35 | 17 | 19 | 15 | 17.00 | 35 |
| Code quality | 15 | 8 | 9 | 7 | 8.00 | 14 |
| Tests | 15 | 8 | 8 | 7 | 7.67 | 14 |
| Documentation | 5 | 3 | 3 | 3 | 3.00 | 5 |
| **Total** | **100** | **60** | **64** | **56** | **60.00** | **97** |
| **Mandatory M1 gate** | | **FAIL** | **FAIL** | **FAIL** | **0/3 pass** | **PASS** |

![Glimmer trials G1–G3 scored 60, 64 and 56; Sol S1 scored 97.](../../assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/rubric-scores.png)

Figure 1. The rubric awards separate points for architecture, implementation, code, tests and documentation. The mandatory build and execution gate remains separate. Static partial credit for a substantive design or test intention does not amount to successful execution.

Here are the descriptive statistics across the three complete GGUF submissions. SD and variance use the sample denominator n−1; ranges are maximum minus minimum. Variance is expressed in squared points.

| Criterion | Mean | Median | Min | Max | Range | Sample SD | Sample variance |
|---|---:|---:|---:|---:|---:|---:|---:|
| Design | 24.33 | 24 | 24 | 25 | 1 | 0.58 | 0.33 |
| Correctness | 17.00 | 17 | 15 | 19 | 4 | 2.00 | 4.00 |
| Code quality | 8.00 | 8 | 7 | 9 | 2 | 1.00 | 1.00 |
| Tests | 7.67 | 8 | 7 | 8 | 1 | 0.58 | 0.33 |
| Documentation | 3.00 | 3 | 3 | 3 | 0 | 0.00 | 0.00 |
| **Total** | **60.00** | **60** | **56** | **64** | **8** | **4.00** | **16.00** |

The three design scores stayed close, while the correctness scores varied more in absolute points. None of the three submissions compiled. Repetition produced different code and different compiler errors, not a demonstrated path to a correct implementation. With only three GGUF samples and a single Sol sample, neither these statistics nor the score difference establish a population performance distribution, a success probability or a general model capability ratio. There is no defensible estimate of Sol's variance from one response.

## 3. What actually compiled and ran?

All submitted files were copied unchanged into disposable validation projects. Each executable source was independently reviewed for safety before compilation. The runner used a dependency-free standard-library environment, small in-memory fixtures, separate HOME/CARGO_HOME, Cargo offline mode, two build jobs and a 120-second limit per validation process. This limit applied to validation commands, not model generation.

| Validation | G1 | G2 | G3 | Sol S1 |
|---|---|---|---|---|
| Original `cargo test --offline` | Build blocked | Build blocked | Build blocked | 8/8 passed |
| Declared integration tests | 17 | 18 | 16 | 8 |
| Declared authored doctests | 0 | 1 | 0 | 0 |
| Submitted tests executed | 0 | 0 | 0 | 8 |
| `cargo run --offline --example restart_demo` | Build blocked | Build blocked | Build blocked | Passed |
| Independent `cargo test --offline --test evaluator_shared` | 0/9 executed | 0/9 executed | 0/9 executed | 9/9 passed |

![All three GGUF builds blocked; no GGUF test executed. Sol passed 8 submitted tests, 9 independent cases and the demo.](../../assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/execution-evidence.png)

Figure 2. Missing runtime evidence is not the same as a failed executed test. Glimmer declared 51 integration tests and one authored doctest across the three submissions; compilation prevented all of them, and all 27 planned independent test cases, from executing. The mandatory M1 gate failed in each case, but the unexecuted tests must not be counted as runtime failures.

### G1: unconstrained type parameter and receiver mutability

The compiler reported two errors:

- **E0207**, `src/lib.rs:336`: `impl<T: Clone> ItemProcessor for IdentityProcessor` has an unconstrained type parameter. An association with the implementation's associated types is insufficient.
- **E0596**, `src/lib.rs:697`: `Job::run(self, ...)` tries to mutably borrow `self.steps` without declaring its owned receiver mutable.

### G2: option type mismatch

- **E0308**, `src/step.rs:144`: the `processor_factory` field expects an `Option<Box<...>>`, but the builder assigns a bare `Box<...>` after validating that it is present.

The restart example also imports `JobExecutionId` through a private module import (`examples/restart_demo.rs:14`). That is a separate static finding; it was not an observed compiler diagnostic because compilation stopped at the library.

### G3: unused generic parameters and a stray method reference

- **E0392** (twice), `src/chunk_step.rs:18`: type parameters `I` and `O` are unused in the struct's fields. Their presence in trait bounds does not satisfy the requirement.
- **E0615**, `src/job.rs:120`: the standalone expression `repo.update_step_execution_status;` refers to a method without calling it.

For each trial, the original test, example and independent-test commands exited with status 101 at compilation. No source was edited to get past these errors, and no hypothetical repaired code was scored.

### Sol: a real after-staging failure and restart

The submitted example actually ran:

```text
First attempt: step double failed: Write: injected failure after staging
After failure: checkpoint=2, committed=[2, 4]
Completed on attempt 2: checkpoint=5, committed=[2, 4, 6, 8, 10]
```

The failed chunk had already staged output, but only the previous committed output remained. Restart produced the remaining records without repeating the committed ones.

For fairness, independent API-specific fixtures were prepared for the same nine behavioral contracts:

1. Normal transformation, exact and partial final chunks
2. Empty input
3. Invalid chunk size or names, duplicate steps, and empty job
4. Ordered multiple steps, intermediate failure and skipping completed steps
5. First-chunk failure leaves checkpoint zero and output empty
6. Restart from the same input snapshot after a reader failure
7. A fully filtered chunk advances its input checkpoint
8. Job instances remain separate; completed instances are idempotent or explicitly rejected
9. Distinct valid identifiers containing punctuation remain distinct

Sol passed all nine. The three GGUF libraries blocked the independent suites before the cases could run. The additional static observations below are not substitutes for those missing runtime results.

## 4. What changed across the Glimmer designs?

### G1: a broad heterogeneous API, but conditional atomicity

G1 defined generic reader/processor/writer roles with associated types and a type-erased executable step supporting heterogeneous types. Its design document was extensive, and the state, attempts and milestones were clear.

The engine invoked the writer on buffered output and only then updated the checkpoint. It delegated all-or-nothing output to the writer; its failure fixture returned an error before appending any real output. This is a cooperative-adapter contract, not engine-enforced staging. G1 also constructed instance identity by joining unescaped names and parameters with separators, creating the possibility of ambiguous valid identifiers. Restart re-read and discarded the committed input prefix. The built-in collector was owned by the consumed job, with no straightforward access to its contents afterward.

### G2: stronger identity and reusable factories

G2 separated the implementation into more modules, created fresh role adapters for each attempt, used a reusable immutable job, and shared a sink the caller could inspect. It did not exhibit G1's pass-through processor type pattern or receiver ownership issue. The instance key combined the job name with a canonical ordered parameter encoding; restricted separators made that encoding unambiguous for accepted values.

However, its compile error was different, not eliminated. The engine still called the writer before recording the checkpoint, and writer-failure tests still failed before output was appended. Resume still discarded the committed input prefix. A public custom-step trait depended on a concrete repository whose mutation methods were not available to outside implementations. A later persistence adapter would require interface changes.

### G3: direct seeking and real staging, but a restart regression

G3 took a different approach: a seekable reader, exact parameter-map equality, a shareable in-memory writer that staged output before checking its injected failure, and a mutable repository that restricted simultaneous access. Direct seeking avoids re-reading the whole committed prefix. The supplied writer's particular failure path is meaningfully stronger than the cooperative pre-append failures in G1 and G2.

But static review found a more serious restart-state problem. The previous checkpoint is copied into local counters, while each new step-execution record begins at zero. If the resumed attempt fails before committing its first new chunk, the recorded checkpoint stays zero. A third launch can therefore repeat already committed output. This is a counterexample to the claimed general restart invariant, identified from code inspection, not from an executed failure.

G3 also accepts duplicate step names; a second step with the same name could be skipped as already complete. Its optional NUL-delimited canonical-key helper is not unambiguous for arbitrary NUL-containing strings, although actual instance lookup uses exact map equality and is unaffected. The supplied writer copies the entire accumulated output on each chunk, making cumulative copying potentially quadratic for a fixed chunk size.

Two test expectations also conflict with their own fixtures: the filtering case has three nonempty output chunks but asserts two writes, and the resumed two-chunk case expects three cumulative commits. Neither test ran.

### Sol: a narrower API and stronger ownership boundary

Sol takes an engine-owned `ChunkOutput` staging buffer, preventing the writer from committing the framework's own output directly. The engine checks counters and reserves space before publishing output and its checkpoint together. This is demonstrable in the actual failure-injection example. Indexed reading resumes directly from the checkpoint. Job identity is structured and the framework validates the supplied definition revision, ordered step names and chunk sizes.

For later durability, the design clearly separates repository and unit-of-work interfaces, specifies same-store transactions for output, checkpoint and outbox, and discusses fencing, stable effect IDs and reconciliation after uncertain acknowledgements. Those mechanisms are design proposals, not database transactions implemented in M1.

Sol has trade-offs: a job-wide output type instead of arbitrary heterogeneous step outputs, retained in-memory output, limited attempt history, and callback/source-snapshot obligations on the caller. Its submitted tests omit direct reader-failure restart coverage (the independent case passed) and panic recovery is not exhaustively verified. Nor can it roll back arbitrary side effects inside application callbacks.

The useful distinction is not that a longer or more intricate design is inherently worse. It is where commit authority lives, how failure history is preserved, and whether the architecture is backed by runnable evidence.

## 5. Artifact size

Physical lines and UTF-8 file bytes (including whitespace and comments) are not token counts.

| Submitted material | G1 | G2 | G3 | Sol S1 |
|---|---:|---:|---:|---:|
| Project files | 5 | 16 | 15 | 5 |
| Total bytes | 71,123 | 102,510 | 78,786 | 36,956 |
| Total lines | 2,121 | 2,841 | 2,245 | 983 |
| Rust files (src/tests/example) | 3 | 14 | 13 | 3 |
| Rust bytes | 50,542 | 80,629 | 58,948 | 27,706 |
| Rust lines | 1,656 | 2,334 | 1,802 | 829 |
| Library source bytes | 21,932 | 49,692 | 34,629 | 14,828 |
| Library source lines | 710 | 1,479 | 1,106 | 500 |
| Design document bytes | 20,278 | 21,629 | 19,623 | 9,160 |
| Design document lines | 454 | 497 | 433 | 147 |

Every Glimmer answer was substantially longer than Sol's. The long outputs offered genuine architecture and testing ideas, but code size did not establish correctness. G2 produced the largest artifact; it received the highest score of the three GGUF submissions, yet still failed the same mandatory execution gate.

## 6. Generation metrics and variability

All three completed GGUF requests returned HTTP 200, finish reason `stop`, SSE DONE and zero parse errors. The following are recorded generation metrics for those completed responses. Times are KST (24 December 2026).

| Metric | G1 | G2 | G3 |
|---|---:|---:|---:|
| Start | 16:58:33.592 | 18:17:03.021 | 18:42:14.814 |
| End | 17:16:02.995 | 18:42:14.272 | 19:02:46.354 |
| Client monotonic elapsed (s) | 1,049.397 | 1,511.244 | 1,231.532 |
| Response headers observed (s) | 0.010 | 31.538 | 0.010 |
| First observed streaming delta (s) | 3.365 | 34.782 | 0.458 |
| First observed visible-answer delta (s) | 698.191 | 1,004.079 | 813.007 |
| Provider-labelled TTFT / first visible token (s) | 3.35 / 3.35 | 3.24 / 3.24 | 0.43 / 0.43 |
| Reported model load (s) | Not reported | 31.53 | Not reported |
| Prompt tokens | 570 | 570 | 570 |
| Cached prompt tokens | 0 | 0 | 544 |
| Completion tokens | 39,723 | 56,370 | 46,618 |
| Reasoning tokens (subset of completion) | 23,335 | 32,708 | 27,762 |
| Total tokens | 40,293 | 56,940 | 47,188 |
| Prompt eval / generation duration (s) | 3.35 / 1,045.99 | 3.24 / 1,476.42 | 0.43 / 1,231.05 |
| Prompt / generation tok/s | 170.05 / 37.98 | 175.69 / 38.18 | 60.01 / 37.87 |

![Three observed GGUF request timelines distinguish streaming, visible answer and total elapsed time.](../../assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/gguf-request-timeline.png)

Figure 3. The provider's first-token labels and the client's first observed visible-answer delta do not mean the same thing. The period before the first visible answer cannot be equated with isolated reasoning time. Reported completion-token throughput includes the reasoning-token count, not just final visible answer text. Only aggregate token counts are disclosed, never private reasoning contents.

For completeness, the following statistics summarize the three GGUF observations. Sample SD and variance use n−1; variance has squared units. Figures are rounded for display.

| Metric | Mean | Median | Min | Max | Range | Sample SD | Sample variance |
|---|---:|---:|---:|---:|---:|---:|---:|
| Client elapsed (s) | 1,264.06 | 1,231.53 | 1,049.40 | 1,511.24 | 461.85 | 232.64 | 54,119.11 |
| First visible-answer delta (s) | 838.43 | 813.01 | 698.19 | 1,004.08 | 305.89 | 154.52 | 23,876.49 |
| Provider generation duration (s) | 1,251.15 | 1,231.05 | 1,045.99 | 1,476.42 | 430.43 | 215.92 | 46,620.60 |
| Completion tokens | 47,570.33 | 46,618 | 39,723 | 56,370 | 16,647 | 8,364.26 | 69,960,856.33 |
| Reasoning tokens | 27,935 | 27,762 | 23,335 | 32,708 | 9,373 | 4,688.89 | 21,985,729.00 |
| Total tokens | 48,140.33 | 47,188 | 40,293 | 56,940 | 16,647 | 8,364.26 | 69,960,856.33 |
| Generation tok/s | 38.01 | 37.98 | 37.87 | 38.18 | 0.31 | 0.16 | 0.0247 |
| Cached prompt tokens | 181.33 | 0 | 0 | 544 | 544 | 314.08 | 98,645.33 |

The provider-reported generation rates in these three requests were close to 38 tok/s. The client elapsed values varied considerably, but the runs were not controlled for identical loading and caching conditions. G2 alone reported a 31.53-second model load, and G3 reported 544 cached tokens out of 570. Background machine activity can also contribute timing noise. Therefore these latency distributions are descriptive observations, not a controlled throughput benchmark.

Sol's visible response was preserved, but native start/end timestamps, token counts, cache statistics and inference-rate telemetry were not available. I did not infer Sol's latency or token usage from its file size. No relative generation-speed, cost or efficiency ranking against Sol is justified by this data.

## 7. Inspect the submissions and reproduce the verification

The [complete evidence download](https://raw.githubusercontent.com/luceat-lux-vestra/ox0-blog/13c1b8d00bc61b807c48ec430be2774001598781/assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/batch-bench-bonus2-repeated-trials-evidence.zip) provides the frozen task and rubric, preserved visible answers, extracted project files, evaluator fixtures, per-criterion assessment, aggregate metrics, and path-normalized compiler/test/example receipts. Review any generated source before executing it, and use a disposable isolated environment. The public evidence ZIP has SHA-256 `85b2ecdf780faa2a5270b1a17a6f969a99cd3213a6d0df1a6c07377dfdd8864b`. The original code, scoring rubric and metrics are unchanged; the published repeat-protocol excerpt omits only one non-benchmark operational hold sentence.

The frozen prompt SHA-256 is:

```text
bfad7f50cb339fe3794b51cc5ff0578afb1fd26809e77004ea674b8f6bb3493d
```

The preserved GGUF visible-answer artifacts have the following sizes and SHA-256 digests. A runner's visible stream-byte count and extracted project bytes are distinct from the stored answer's byte count.

| Trial | Stored visible-answer bytes | Visible stream bytes | SHA-256 of stored answer |
|---|---:|---:|---|
| G1 | 71,259 | 71,127 | `c89c3ade9e11225c5f35ab1b7cbb01bf08112a7df0fa7de8acb28993e9b27472` |
| G2 | 102,981 | 102,457 | `449f75c3802c33453145806cfe80036a725384c6c7002c0ebdc3b4ad542f2480` |
| G3 | 79,302 | 78,998 | `030acc8a8a96a294bb1c25e223b76bc0c949f71a2e456c8812f94b83fbf6c313` |

Sol's five files were preserved from displayed fenced blocks without intentional modifications. Raw message bytes were unavailable, so byte identity to the original raw response cannot be independently certified. Checksums verify the preserved files used for evaluation. No submission was repaired, and no private reasoning stream is included.

A licensing note: the G1 and Sol Cargo manifests do not declare a license; G2 declares `MIT OR Apache-2.0` and G3 declares `MIT`. Neither G2 nor G3 includes license texts. These declarations are part of the preserved model output, not certification of reuse rights. The evidence is provided for benchmark inspection, not as a released production framework or a new software-license grant. Rights and reuse conditions need review before publication or redistribution.

## 8. Conclusion

All three Glimmer responses proposed useful architectures. They improved different features: G2 improved identity and reusable factories, and G3 introduced direct seek and a genuinely staged in-memory writer. But new errors appeared in each fresh implementation, and none of the submitted projects compiled.

Sol's single submission was considerably shorter. It demonstrated the core failure/restart invariant, passed the 8 submitted tests, all 9 independent cases and the example. Its design explicitly assigns the framework ownership of the commit boundary and makes future transactional recovery responsibilities clear.

There is no reason to dismiss local-model design drafts: the three Glimmer responses contain useful concepts and test ideas. What this particular engineering exercise highlights is the gap between a convincing design and an executable, verified artifact. Compiler feedback and tests are natural next verification steps for this task, but this intentionally one-shot evaluation did not measure an iterative coding-agent workflow.

The result remains bounded: one task, three fresh GGUF responses, one Sol response, and one structured in-house rubric. The scores, aggregate statistics and execution gates describe these exact artifacts, not general intelligence, a normalized frontier ranking or a claim about every future response.
