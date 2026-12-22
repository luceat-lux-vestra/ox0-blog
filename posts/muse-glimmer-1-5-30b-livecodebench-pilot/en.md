# Muse Glimmer 1.5 30B on an M1 Max: Ten LiveCodeBench Problems, and the Limits of a Small Benchmark

A local coding model is interesting only if it can solve problems, not simply generate plausible code quickly. So I tested a 30B Muse Glimmer checkpoint on a 64 GB M1 Max Mac against a fixed slice of LiveCodeBench (LCB) v6.

Among ten retained, scored programs, **9 out of 10 passed the strict comparator**, including all four selected hard problems. The cohort used mixed attempt histories, described below. The only strict wrong answer was a tiny difference in floating-point numeric representation; a separate tolerance-aware check accepted the same generated program.

That is encouraging. It is not a 90% score on the full LCB benchmark, nor proof that this local model outperforms a frontier model.

## 1. What was actually measured?

This was a single-model pilot with one retained scored response per item, not a uniform first-attempt experiment, a formal pass@1 measurement, a full leaderboard submission, or a direct cloud-model race.

| Component | Configuration |
| --- | --- |
| Host | Apple M1 Max, 64 GB unified memory, macOS 27.0.1, arm64 |
| Serving ID | `Muse-Glimmer-1.5-30B-INT4-Q4_K` |
| Serving stack | oMLX 0.8.8 + Splash 1.9.1-m1; int8 KV |
| Speculative decoding | DFlash2 with official `Muse-Glimmer-1.5-30B-assistant`; activity observed in runtime logs |
| Reasoning | effective `xhigh` (GUI Max), thinking enabled, preserve_thinking false |
| Sampling | temperature 1.0, top-p 0.95, top-k 64; no generation seed requested |
| Generation limits | natural runs used no per-request max_tokens or artificial generation timeout; one retained capped diagnostic used 4,096 tokens as its request limit and completed naturally; configured engine limits remained 262,144 output tokens and 1,048,576 context tokens (not a validated model context capability) |
| Dataset | LiveCodeBench code-generation-lite v6 (`test6.jsonl`) |
| Selection | 10 AtCoder items; selection seed 20261222, sorted IDs within each difficulty pool; bounded prefix of 35 complete AtCoder rows; 3 easy, 3 medium, 4 hard (January–February 2025 contests) |
| Evaluation | custom restricted harness: last fenced-block extraction, exact stripped-line/Decimal-token comparison, 6 s per test, first-failure stop; not an unmodified official runner |

The source prefix was bounded because the range download timed out. Selection was locked before inference; the selection seed is not a seed for model generation.

The target GGUF file was Muse-Glimmer-1.5-30B-INT4-Q4_K.gguf (15,686,273,440 bytes), with download-metadata repository ID meta-models/Muse-Glimmer-1.5-30B-GGUF. The selected official assistant was model.safetensors (5,544,328,424 bytes) from meta-models/Muse-Glimmer-1.5-30B-assistant. The exact recorded download revisions and ETags are listed below. These local metadata fields were rechecked after the run; weight bytes were not newly hashed and inference-time revisions were not independently snapshotted.

The speculative assistant is part of this measured configuration. There is no paired no-draft result, so neither the accuracy nor the speed improvement can be attributed to DFlash2 from this experiment alone.

A separate QAD/MLX trial remained incomplete and is outside this article. No quantization comparison is made. The larger 25-item expansion was deferred.

## 2. Correctness: strict score first

| Difficulty (LCB labels) | Strictly passed | Selected |
| --- | ---: | ---: |
| Easy | 3 | 3 |
| Medium | 2 | 3 |
| Hard | 4 | 4 |
| **Total** | **9** | **10** |

The selected IDs and strict outcomes were:

| Difficulty | Problem IDs | Strict outcomes |
| --- | --- | --- |
| Easy | `abc390_b`, `abc388_b`, `abc387_b` | Pass, pass, pass |
| Medium | `abc389_d`, `abc392_d`, `abc390_c` | Pass, wrong answer, pass |
| Hard | `abc390_f`, `abc388_f`, `abc391_e`, `abc389_g` | Pass, pass, pass, pass |

One retained response was scored per item, but the attempt history is not uniformly first-attempt or retry-free:

- abc390_b: a retained diagnostic request capped at 4,096 tokens, which completed naturally in 84.796 s.
- abc389_d and abc390_f: retained natural-output runs following earlier capped diagnostics.
- The other seven: retained first completed natural-output responses. An earlier interrupted generation without completed output is excluded from the measured cohort.

The retained ten programs form the scored cohort; the earlier unscored capped or cancelled diagnostics do not. The 10 items have a nominal inventory of 427 tests. The strict runner stopped at the first wrong answer on one item: 385 passing fixtures on the nine accepted tasks and one failed public example, or 386 executed fixtures of 427 nominal. This is not a 385/427 independent per-fixture success rate, nor were all 427 tested under the strict rule.

### The one strict failure

On [ABC392 D — Doubles](https://atcoder.jp/contests/abc392/tasks/abc392_d?lang=en), the strict comparator distinguished the expected output `0.333333333333333` from the generated program's output `0.33333333333333331`.

AtCoder's problem-specific rule instead permits absolute or relative error up to 10⁻⁸. Keeping the generated code unchanged, a separate evaluation of that submission against the tolerance rule accepted all 42 tests. The absolute difference in the displayed values is 3.1 × 10⁻¹⁶. The other nine programs retain their 385 strict-passing fixtures. The separate contest-aware result therefore accounts for all 427 fixtures only across a mixture of the nine strict passes and the 42-tolerance-fixture run.

So there are two results, not one:

- **Primary strict result: 9/10.** This is the result used in the public-score comparison below.
- **Alternative, problem-aware result: 10/10.** This changes the comparison rule for the failed item and is reported separately, not substituted into the strict result.

The distinction matters. A change to the evaluator is not a second generation or an improvement in model intelligence. Nor is this a claim that all ten submissions were sent to AtCoder.

## 3. How does this compare with public model results?

For context, I used the official LiveCodeBench published per-problem score data at a pinned revision and restricted the calculations to the **same ten problem IDs**. The following figures for the other models are the mean published per-problem pass@1 values on that subset. They are not newly generated results from the local machine.

| Model / reported configuration | Same 10 items | Same 4 hard items |
| --- | ---: | ---: |
| Muse Glimmer 1.5 30B GGUF (this run, strict) | 90% (9/10) | 100% (4/4) |
| DeepSeek-R1-0528 | 83% | 57.5% |
| o3 High | 80% | 75% |
| EXAONE 4.0 32B | 70% | 50% |
| o3-mini High | 70% | 50% |
| OpenReasoning-Nemotron 32B | 69% | 50% |
| OpenCodeReasoning-Nemotron 1.1 32B | 67% | 42.5% |
| Claude Sonnet 4 Thinking | 60% | 25% |
| Gemini 2.5 Flash (May 20) | 60% | 25% |

The 32B-class references are useful size-adjacent comparisons; the cloud results provide additional context. The published data and the local run have different generation/evaluation conditions. A published pass@1 mean across problems is not the same estimator as the local selected scored outcomes. Because of the mixed attempt history, the local percentage is not a formal pass@1 result.

One different local outcome moves this pilot by ten percentage points, or 25 points within the four hard items. Selection from only an initial bounded prefix, rather than the whole release, also limits representativeness. These public 2025 tasks may have existed in training data; no contamination guarantee is made. No statistical ranking, model-size-normalized superiority, or general reasoning or coding-agent ability follows from these figures. The local score being numerically high is a reason to investigate further, not a reason to declare a winner.

## 4. Intelligence is not the only practical constraint

The natural-output requests used high reasoning effort without a per-request output cap; the retained 4,096-token diagnostic finished naturally. The resulting mixed scored workload exposes a practical consideration: some problems take a long time.

| Metric | Observed value |
| --- | ---: |
| Sum of elapsed time for retained scored runs (including cold starts) | 58m 01s |
| Completion tokens | 100,235 |
| Reported reasoning tokens within completion | 94,446 |
| Token-weighted decode throughput | 29.85 tok/s |
| Mean per-item decode throughput | 38.87 tok/s |
| Mean time to first token | 3.65 s |
| Four hard items, total elapsed | 43m 57s |
| Longest item | 25m 18s; 33,571 completion tokens |

### Per-item timing and token counts

| Problem | Elapsed (s) | Completion tokens | Reasoning tokens | Decode tok/s |
| --- | ---: | ---: | ---: | ---: |
| abc390_b | 84.796 | 1,275 | 1,141 | 41.93 |
| abc388_b | 21.300 | 891 | 724 | 49.92 |
| abc387_b | 16.548 | 763 | 649 | 55.75 |
| abc389_d | 323.813 | 10,205 | 9,837 | 35.90 |
| abc392_d | 345.991 | 11,780 | 11,125 | 34.41 |
| abc390_c | 51.662 | 1,647 | 1,440 | 34.63 |
| abc390_f | 170.122 | 6,745 | 6,168 | 40.57 |
| abc388_f | 1,518.370 | 33,571 | 32,448 | 22.17 |
| abc391_e | 204.037 | 7,800 | 7,066 | 38.93 |
| abc389_g | 744.579 | 25,558 | 23,848 | 34.50 |

Only two scored runs had cold loads (49.85 s for abc390_b and 36.59 s for abc389_d). Per-item time to first token ranged from 2.85 to 4.52 s. The median observed elapsed time was 187.079 s. All ten retained responses finished without truncation; the earlier unscored diagnostics are not in the table.

Token-weighted decode throughput is total output tokens divided by the sum of decode durations; the arithmetic mean gives each case equal weight. Cold starts and other elapsed overhead instead contribute to the sum of request elapsed times. The total retained scored duration was 3,481.218 s, including the 84.796 s scored abc390_b diagnostic. Earlier unscored capped or cancelled diagnostics were excluded; this is not the wall time of every experiment attempt. A display-topology change overlapped the longest hard generation (abc388_f), which makes its latency particularly unsuitable as a general speed estimate.

The reasoning-token count is aggregate runtime telemetry, not published reasoning text. At this reasoning setting, approximately 94% of reported completion tokens were attributed to reasoning. This observed workload would be easier to accommodate asynchronously; a 25-minute outlier presents a substantial latency constraint for interactive use. It does not establish productivity in real coding work.

## 5. Passing the tests is not the same as writing good code

An independent static review examined the ten GGUF answers for three properties: algorithm/resource fit (A), robustness (R), and clarity (C). In this deliberately coarse rubric, 0 denotes a demonstrated defect, 1 an unresolved concern or avoidable complexity, and 2 an appropriate solution. These are review categories, not a numeric model leaderboard.

| GGUF submissions | A/R/C | Review observation |
| --- | --- | --- |
| Three Easy items, `abc390_c`, `abc390_f` | 2/2/2 | Appropriate approaches and clear enough for the task |
| `abc389_d`, `abc392_d`, `abc388_f`, `abc391_e` | 2/1/1 | Algorithm appropriate; complexity or robustness concerns remain |
| `abc389_g` | 1/1/1 | Coarse upper-bound resource concern; maximum-constraint fallback latency not independently established |

No demonstrated contest-spec mathematical defect was found in these ten answers. That appraisal does not erase the strict floating-point wrong answer. Five answers also included optional NumPy paths, but NumPy was unavailable in the evaluator, so all five were graded through their pure-Python fallback. Their optional vectorized paths were not tested. For `abc389_g`, the review's coarse upper bound was O(N⁷) time and O(N⁵) memory at N ≤ 30. No time-limit failure was observed, but actual worst-case fallback latency remains unproven.

Three actual answers each from GPT-6-Luna-max and GPT-6-Terra-medium (Luna and Terra below) were examined separately. Each model received all three more-condensed problem specifications in a single no-tool turn; their prompts, tokens, and sessions were not identical to the local LCB protocol. Each passed 3/3 strict problems (129/129 matched fixtures per model) and received 2/2/2 on each reviewed answer. No comparable response timings or token counts were available. This is a small qualitative code audit under different conditions, not an additional matched leaderboard score.

- On `abc390_f`, all three approaches were O(N), but Luna's streaming single-array approach used less state than the GGUF and Terra positions/gaps approaches. Recorded line counts were Luna 25, GGUF 78, and Terra 62. Recorded line counts include blanks and comments. Line count alone does not determine quality, but here the simpler state representation makes the solution easier to inspect.
- On `abc389_d`, all three integer-geometry approaches were O(R). Luna used direct integer square roots (14 recorded lines), Terra a monotone scan (15), and GGUF a NumPy path with an exact integer fallback and axis correction (48). The cloud-control solutions are shorter and easier to audit.
- On `abc390_b`, all three used the appropriate O(N) exact integer cross-multiplication method (GGUF 19, Luna 8, Terra 8 recorded lines).

These observations resist the temptation to equate 9/10 strict correctness with equivalent engineering quality. A model may find an appropriate algorithm but still leave its reviewer more code, state and optional execution paths to understand and verify.

## 6. What this establishes, and what it doesn't

The experiment establishes that nine of ten retained programs from this exact serving configuration passed the strict comparator, including all selected hard items. Because the cohort contains a naturally finished capped diagnostic and two natural-output reruns, it does not establish first-attempt success. It also exposes a real evaluation-contract issue and a wide latency spread.

It deliberately does **not** establish full-release LiveCodeBench performance, an advantage over frontier models, correctness on unseen real repositories, or performance at other quantizations and reasoning settings.

A larger fixed sample, repeated generations, head-to-head tests under a shared evaluation protocol, and separate repository-level coding tasks would be needed to answer those questions. The current result is enough to justify the next experiment; it is not enough to replace one.

## Sources and reproducibility

- [LiveCodeBench code-generation-lite, exact dataset revision](https://huggingface.co/datasets/livecodebench/code_generation_lite/tree/0fe84c3912ea0c4d4a78037083943e8f0c4dd505), v6 `test6.jsonl`. A later independent retrieval verified the full 134,303,240-byte file SHA-256 `bb4c364f71921c4495a6ad15abe1a927350b720009f4933e2e71f8af0f6fd1f5`; the original local run used only the prefix identified below.
- LiveCodeBench official pinned [prompt](https://github.com/LiveCodeBench/LiveCodeBench/blob/28fef95ea8c9f7a547c8329f2cd3d32b92c1fa24/lcb_runner/prompts/code_generation.py), [extraction](https://github.com/LiveCodeBench/LiveCodeBench/blob/28fef95ea8c9f7a547c8329f2cd3d32b92c1fa24/lcb_runner/utils/extraction_utils.py), and [comparison](https://github.com/LiveCodeBench/LiveCodeBench/blob/28fef95ea8c9f7a547c8329f2cd3d32b92c1fa24/lcb_runner/evaluation/testing_util.py) source. The local evaluator is a restricted implementation of those comparison semantics, not the unmodified official runner.
- [LiveCodeBench published per-problem score data, pinned rendered build](https://github.com/LiveCodeBench/livecodebench.github.io/blob/f186ab5041d6b768733b8ae8145151c867942134/build/performances_generation.json), Git blob `4fa9459b4a3a4e638304e4a7d00ca3be49bbcf06`.
- [AtCoder ABC392 D — Doubles](https://atcoder.jp/contests/abc392/tasks/abc392_d?lang=en), the problem-specific acceptance rule used in the separate tolerance comparison.

The **prompt/selection manifest (prompt_manifest_sha256)** SHA-256 is `3597ba3f1c25f903ce87a9b358b71d1945baddc22bf51eb1c929c615b434863a`. The locally retained range prefix of 15,439,965 bytes has SHA-256 `d2c80830cfc449381ea7ca1893203a779b388141abf91360df7da2faa4a51f85`.

Runtime download metadata (not fresh weight-file hashes):

- Target GGUF: revision `916bf4e6737f6e99751310a7d4c569f21da516aa`, ETag `ded20b3bb3e98b9872a53e6e4c59b4b2e4c77d793c9559ac5c534d415addeb91`.
- Official assistant: revision `f8417c127ef82fd30337acd210ea2a89c9f9f65c`, ETag `8efd4ed1bdafd9f0b606a58a5c6d7fe36ae56cc0b64989140a0c5f1a8cbeecfa`.

Hidden tests, model weights, complete generated solutions and private reasoning traces are not redistributed here.
