# Local LLM benchmark bonus 4: reading documentation versus actually building software

**Related benchmarks**

- [Hard10 deathmatch: ten hard coding tasks](/muse-glimmer-1-5-sol-hard-coding-deathmatch-en/): On the original strict checker, Glimmer GGUF passed 6/10 tasks and Sol passed 7/10. Sol’s count includes ARC192 E, whose worker reported self-testing; tool non-use was not independently established across the other native workers, so this is not a controlled tool-free comparison.
- [Bonus 2: Rust batch framework design and M1 implementation](/local-llm-benchmark-bonus-2-rust-batch-design-en/): All three completed Glimmer GGUF submissions failed compilation; Sol passed M1 on its first submission.
- [Bonus 3: Java 25 batch framework design and M1 implementation](/local-llm-benchmark-bonus-3-java-batch-design-en/): Both Java submissions compiled and passed all nine independent shared cases; Glimmer GGUF failed one of its own tests, so its M1 verdict remained FAIL.
- [Bonus 5: a real Arkst feature and independent evaluation](/local-llm-benchmark-bonus-5-arkst-contract-feedback-en/): On the same Arkst task, Glimmer GGUF passed 22/24 (91.67) and Sol High 24/24 (100), under different workflows.
- [Bonus 6: stronger tool use on the same Arkst task](/local-llm-benchmark-bonus-6-arkst-tool-evidence-en/): In the informed repeat with stronger tool-use requirements, Glimmer GGUF passed 23/24 (95.83); the prior Sol High reference was 24/24. This does not isolate the causal effect of tools.

These experiments do not share identical tasks and evaluation conditions, so they are not combined into an overall model ranking.


In the [earlier Rust batch-framework design and implementation benchmark](/local-llm-benchmark-bonus-2-rust-batch-design-en/), the local 30B model produced substantial design documents and plausible-looking code, but did not pass compilation. This time, I tried something closer to practical software development: **could the model complete the task itself when given actual compiler and test feedback, rather than merely access to documentation?**

## 1. Earlier results: Context7 alone was insufficient

I reused the same Rust M1 task: design a practical Rust alternative to Spring Batch, outline the complete architecture and phased roadmap, and implement M1 using only the standard library. The requirements include chunk processing, execution metadata and explicit state, failed-chunk rollback, checkpoint-based restart, and not replaying completed work.

| Condition | Observations | Rubric scores | M1 passes | Actual documentation use |
|---|---:|---|---:|---|
| GGUF one-shot, no tools | 3 | 60, 64, 56 | 0/3 | 0/3 |
| Context7 offered, no feedback | 3 | 60, 75, 64 | 0/3 | 0/3 |
| Context7 required, no feedback | 1 | 61 | 0/1 | 1/1 |
| Compiler/test feedback (A) | 1 | 84 | 1/1 | No tools |
| Feedback + Context7 (B) | 1 | 89 | 1/1 | 1/1 |
| Earlier Sol High one-shot reference | 1 | 97 | 1/1 | None |

![Observed rubric scores on the same task. Earlier GGUF and Context7 one-shot observations failed M1; feedback A and B and the prior Sol reference passed.](../../assets/articles/local-llm-benchmark-bonus-4-rust-feedback-context7/historical-scores.png)

The three optional Context7 attempts **never actually called the tools**. They do not measure documentation-assisted performance. One submission compiled its library, ran the example and passed all nine shared cases, but its own tests did not compile, so M1 still failed. The other two libraries did not compile.

In a separate required-document experiment, three real calls (two documentation queries) delivered 11,841 UTF-8 bytes, yet the final library still contained E0310 errors. Neither the 15 submitted tests nor the nine independent tests could execute. Those were compilation blocks, not failed test assertions.

Documentation did not make the compiler unnecessary.

## 2. Goal-achievement feedback experiment

I started two independent sessions: A received compiler and authored-test feedback only; B received the same feedback plus native Context7 documentation access. Both used Muse-Glimmer-1.5-30B-INT4-Q4_K GGUF / Splash / official assistant, xhigh, and the same stable Rust/Cargo 1.100.1 on the Mac. The original task was identical; only the separately recorded feedback/document treatment differed. The original prompt and rubric were unchanged. Separately recorded treatment instructions replaced the one-shot submission constraint with actual diagnostic-driven corrections for both arms and made a narrow exception to the external-tool prohibition for B only. After a real compiler/test failure, B was required to retrieve relevant public Rust documentation via Context7 when available (at most 12 tool attempts and 32,768 delivered UTF-8 bytes). The submitted implementation remained standard-library-only, with no network or external services; no other model tools were permitted.

After each complete submission, independently safety-reviewed exact files were evaluated with offline Cargo check and Cargo test in a clean temporary project. This was the same independently safety-reviewed, offline Mac workflow as before; it is not a claim of OS-level network isolation. On failure, the model received only the actual normalized diagnostic output. No prior answers, Sol output, manually written fixes or independent evaluation fixtures were supplied. Rather than setting a correction-count limit, the loop continued until the actual submitted tests passed, subject to preregistered unchanged-source, three repeated diagnostics, objective no-progress, safety and technical stop conditions.

After both sessions ended, I evaluated only their last submissions, running the restart demonstration and the same nine independent behavioral checks (with API-specific adapters) once per arm. Separating own-test feedback from independent evaluation and reviewing changes to authored tests reduces the risk of test weakening while withholding the held-out cases from model corrections.

## 3. The correction process made a difference

![A passed 12 submitted tests after three corrections; B passed 14 submitted tests after one correction including a real Debug documentation query. Both later passed nine independent tests.](../../assets/articles/local-llm-benchmark-bonus-4-rust-feedback-context7/goal-progression.png)

A started with four E0599 errors. The model added the needed generic trait bounds after reading the real diagnostics. The library then compiled, but the example and tests still contained E0310 and E0282. Stepwise fixes to the example lifetime and test type annotations led to 12/12 passing on the fourth submission. It did not remove or weaken the submitted tests: the original inputs, assertions and failure injections were preserved.

B's initial library compiled, but the authored-test target hit E0277: Step had no Debug implementation, required by a call to Result::unwrap_err. After receiving the diagnostic, the model selected a Context7 query about the Rust Debug implementation. Two real native calls succeeded (resolve and query-docs), delivering 662 bytes and 5,178 bytes respectively. Its query concerned fmt::Formatter, debug_struct, and finish_non_exhaustive.

The next submission added manual Debug implementations on Step, StepBuilder, Job and JobBuilder, matching the retrieved API. Not one byte in the authored tests or example changed. The second submission passed 14/14. This establishes that relevant documentation was actually delivered and the output aligned with it, not that retrieval caused the successful correction.

| Final observed measure | A — feedback | B — feedback + Context7 |
|---|---:|---:|
| Complete submissions / corrections | 4 / 3 | 2 / 1 |
| Submitted tests | 12/12 | 14/14 |
| Restart demonstration | Pass | Pass |
| Common independent cases | 9/9 | 9/9 |
| Final M1 | Pass | Pass |
| Total time to goal | 33m 54.846s | 24m 48.448s |
| Total model-request wall time | 30m 51.684s | 23m 15.387s |
| Prompt tokens (including cached/repeated) | 104,639 | 65,545 |
| Completion tokens | 84,756 | 59,409 |
| Total tokens | 189,395 | 124,954 |
| Reported reasoning-token count | 19,911 | 21,590 |
| Actual documentation calls / queries | 0 / 0 | 2 / 1 |
| Delivered documentation (UTF-8) | 0 B | 5,840 B |
| Documentation call time | 0s | 2.966s |

![Measured time to goal, provider-reported total tokens and correction count. B used less observed work in these two sessions; this is not a causal effect.](../../assets/articles/local-llm-benchmark-bonus-4-rust-feedback-context7/goal-work.png)

In these two sessions, B used 546.398 seconds (26.85%) less wall time to goal and 64,441 fewer reported total tokens (34.02%). Token totals include repeated and cached input and are not monetary charges. A's first request reported 34.03 seconds of model loading, whereas the sequential B session had different cache/load conditions. Other local activity could also introduce timing noise.

## 4. Passing automated tests does not replace design assessment

The earlier [Bonus 2 Sol High result](/local-llm-benchmark-bonus-2-rust-batch-design-en/) provides a useful historical reference on the same task and rubric: one one-shot submission, without the correction loop or Context7. I include it alongside A and B for final-artifact comparison, not as a third arm of this experiment.

| Rubric category | Maximum | A | B | Sol High (earlier S1) |
|---|---:|---:|---:|---:|
| Design | 30 | 25 | 26 | 29 |
| Correctness | 35 | 31 | 33 | 35 |
| Code quality | 15 | 10 | 11 | 14 |
| Tests | 15 | 14 | 15 | 14 |
| Documentation | 5 | 4 | 4 | 5 |
| Total | 100 | 84 | 89 | 97 |

| Final artifact measure | A — feedback | B — feedback + Context7 | Sol High — earlier one-shot |
|---|---:|---:|---:|
| Complete submissions / corrections | 4 / 3 | 2 / 1 | 1 / 0 |
| Authored tests | 12/12 | 14/14 | 8/8 |
| Restart demonstration | Pass | Pass | Pass |
| Common independent cases | 9/9 | 9/9 | 9/9 |
| Final M1 | Pass | Pass | Pass |
| Rust lines | 1,650 | 2,034 | 829 |
| Total project bytes | 68,950 | 84,933 | 36,956 |

Sol achieved the highest observed rubric score and passed M1 with a smaller submitted project, despite needing no correction round. A and B matched the observed nine-case independent execution result after feedback, but their higher authored-test counts do not establish superior test coverage. The scores, execution receipts and source sizes are available in the [published Bonus 2 measurement data](https://github.com/luceat-lux-vestra/ox0-blog/blob/f9fc310447b0c040edcfb63ddfb1b0bb3e22e4c3/assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/aggregate-metrics.json). This is one historical Sol observation, under a different treatment and without comparable native generation telemetry: no cross-model time, token or speed ratio is inferred.

Both passed the independent suite, but their designs were not identical. A uses checkpoint-based reader reset and sorted parameter representation. A reader with the default no-op reset may fail its restart contract, and the concatenated job-name/parameter representation has a static delimiter-collision risk outside the fixed tests. B creates fresh reader/processor/writer instances per attempt, length-prefixes the job name, and skips inputs to the recorded checkpoint. This is a clearer restart foundation, but adds read cost and leaves metadata growth.

Both implementations depend on a cooperative all-or-nothing writer contract, with the writer effect preceding a separate metadata checkpoint update. Process-death durability, real external transactions, restarting a changed job definition and resource bounds are later milestones. M1 passing therefore demonstrates the limited tested contract, not a completed production framework.

B's demonstration actually fails in the second chunk at value 6 with checkpoint 3, then restarts and outputs values 1–10 without duplication. Its comment incorrectly says the third chunk with six committed items; this is a documentation deficiency, not a demonstration failure. A demonstrates a writer failure at checkpoint 2 and a successful restart to checkpoint 6.

I preserved both final designs and implementations so readers can independently assess the work. A contains 1,650 Rust lines and 68,950 total project bytes; B contains 2,034 Rust lines and 84,933 total project bytes. The byte totals include design documentation and Cargo manifests. Size is not a quality measure. The [reader evaluation evidence package](https://raw.githubusercontent.com/luceat-lux-vestra/ox0-blog/a4ba0e4630e658695b6ed120107cf9b132956526/assets/articles/local-llm-benchmark-bonus-4-rust-feedback-context7/rust-m1-feedback-context7-reader-evidence.zip) contains the 23 exact final design/source files, two exact independent fixtures, rubric and normalized actual execution logs. Earlier corrections are represented by execution evidence and measurements rather than complete responses; third-party documentation text, private conversations and operational records are excluded. A [detailed report](https://github.com/luceat-lux-vestra/ox0-blog/blob/a4ba0e4630e658695b6ed120107cf9b132956526/assets/articles/local-llm-benchmark-bonus-4-rust-feedback-context7/REPORT.md) and [measurement data](https://raw.githubusercontent.com/luceat-lux-vestra/ox0-blog/a4ba0e4630e658695b6ed120107cf9b132956526/assets/articles/local-llm-benchmark-bonus-4-rust-feedback-context7/aggregate-metrics.json) are available. The archive hash lists (SHA256SUMS and the separate evidence-sha256s.json) contain relative paths for the 47 payloads inside the ZIP, not standalone repository files. The ZIP SHA256 is `7970ce881f46a6d2568265a2594b5767aaa8e8886419ef81a3315fcf99f95dda`. The generated manifests retain their MIT OR Apache-2.0 declarations but contain no separate license files; display for reader assessment grants no new license. Independently review applicable rights and code safety before running or reusing the artifacts.

## 5. Conclusion and next experiment

The important observation here was the actual feedback loop, not merely the presence of Context7. The one-shot offered/mandatory documentation experiments did not pass M1. Both actual compiler/test-feedback sessions subsequently passed their own suites and the same nine independent cases.

B actually retrieved relevant documentation and reached the goal with fewer corrections, which is useful evidence for practical agent workflow design. But their initial architectures, errors, authored test counts, execution order and cache state differed. With n=1 per arm, I cannot claim Context7 generally makes development 26.85% faster or 34.02% cheaper. The prior one-shot conditions also used different methods.

A workflow combining compiler diagnostics, actual tests, relevant documentation, and a separate final evaluator is a reasonable practical direction. A future experiment should randomize order and run repeated independent trials starting from equivalent failing states to estimate the contribution of actual retrieval to convergence and correction cost.

*The separate technical report and machine-readable evidence contain full measurements and all 17 rubric subscores. Private reasoning content and credentials are not included.*
