# Muse Glimmer 1.5 30B on an M1 Max: GGUF vs QAD Across 25 Selected LiveCodeBench Problems

A local coding model is useful only if it can produce correct, reviewable solutions within a practical time budget. I compared two Muse Glimmer 1.5 30B serving configurations on the same 64 GB M1 Max Mac, using a fixed 25-problem AtCoder sample from LiveCodeBench (LCB) v6.

The GGUF configuration returned a final response naturally for all 25 problems (zero user-stopped attempts), with **23 strict passes**. The QAD configuration returned 24 final responses and one user-stopped incomplete attempt, with **22 strict passes**. GGUF finished `abc397_e`, but the restricted evaluator did not execute its answer because of an execution-policy restriction; this is neither a wrong answer nor a user-stopped generation.

I also ran the same original ten public problem specifications through fresh independent GPT-6 Luna max and GPT-6.1 Terra medium tasks. Under the unchanged restricted evaluator, GGUF, QAD and Luna each demonstrated 9/10 strict passes; Terra demonstrated 8/10. The separate contest-tolerance diagnostic gives 10/10, 10/10, 10/10 and 9/10 respectively. These ten-task controls do not extend the hosted results to the 25-task local cohort or establish equivalent model capability.

This is an end-to-end serving experiment, not an isolated quantization comparison, full LCB score, or statistical ranking. The most revealing result is not the one-problem difference. It is how differently the two configurations spend reasoning tokens and how much testing and review their code still needs.

## 1. Experiment configuration

| Component | GGUF | QAD |
| --- | --- | --- |
| Serving ID | `Muse-Glimmer-1.5-30B-INT4-Q4_K` | `Muse-Glimmer-1.5-30B-QAD-INT4-MLX-4bit` |
| Backend | oMLX 0.8.8 + Splash 1.9.1-m1 | oMLX 0.8.8 native MLX |
| Recorded speculative drafter | Splash selected official `Muse-Glimmer-1.5-30B-assistant` | Native MLX attached separate `Muse-Glimmer-1.5-30B-QAT-INT4-DFlash2-MLX-4bit` (DFlash2) |
| Checkpoint metadata | Meta official GGUF, target file 15,686,273,440 bytes | `seudonym` QAD/MLX, four safetensor shards totaling 17,376,243,248 bytes |
| Host | Apple M1 Max, 64 GB unified memory | Same host |

Both configurations used the same fixed problem prompts, effective reasoning effort `xhigh` (GUI Max), thinking enabled, `preserve_thinking=false`, temperature 1.0, top-p 0.95 and top-k 64. No generation seed was requested. The natural-output requests omitted the per-request token cap. The server reported a configured output limit of 262,144 tokens and context limit of 1,048,576 tokens, not an independently validated model context capacity.

Successful recorded Splash startup events selected the official assistant; the QAD MLX startup logs show the separate DFlash2 drafter attached. An earlier alternative GGUF drafter load failed before retained results. Per-case records confirm the two backends, but do not independently measure per-request drafter identity or speculative-token acceptance. The presence of another draft file on disk does not establish its use. This experiment has no matched speculative-decoding-disabled run and does not isolate format, checkpoint origin, backend, drafter choice, or quantization effects. Runs were sequential on the same machine, not a fully controlled speed experiment.

## 2. A fixed sample, with an explicit evaluation boundary

The original ten problems were selected using seed 20261222 from 35 complete AtCoder rows in a retained bounded prefix of the v6 incremental dataset. Before the expansion, a fixed difficulty-stratified selection was made from the full release metadata, excluding the original ten IDs. Of the twenty added tasks selected, fifteen were AtCoder stdin problems and five were LeetCode function-call problems. The latter could not be safely evaluated with the established harness; they were not substituted or scored.

Thus the executable plan was **25 problems per model** (3 Easy, 7 Medium, 15 Hard). No finished answer was regenerated to improve a score. The original ten retained responses have mixed attempt histories: one naturally finished 4,096-token diagnostic, two natural-output responses after capped diagnostics, and seven first completed natural responses. Connection-interrupted attempts without final answers were separately recorded; the unsolved cases were resumed. The expansion used natural-output requests. This is not a uniform first-attempt or formal pass@1 protocol.

The local harness extracts the last fenced Python block, performs a separate static safety review, then runs it with restricted stdin/stdout and imports inside the existing isolation boundary. The comparison uses exact stripped lines or equal Decimal tokens, with a six-second per-test limit and first-failure stop. The official runner itself was not executed. The archived evaluator deliberately made NumPy and Numba unavailable. For submitted code that handled their import failure, only its exact pure-Python fallback was exercised. Those results do not verify the accelerated implementation.

### Planned denominator and actual scoring

| Outcome | GGUF | QAD |
| --- | ---: | ---: |
| Planned tasks | 25 | 25 |
| Final responses | 25 | 24 |
| Strict passes | 23 | 22 |
| Strict mismatch accepted by separate contest tolerance | 1 | 1 |
| Other strict wrong answers | 0 | 1 |
| Evaluator policy: final answer, zero tests executed | 1 | 0 |
| User-stopped generation, no final answer | 0 | 1 |
| Proven strict passes / planned tasks | 23/25 (92%) | 22/25 (88%) |
| Separate contest-aware passes / planned tasks | 24/25 (96%) | 23/25 (92%) |

The fixed denominator preserves all planned tasks, including incomplete and ungraded dispositions. The ungraded GGUF output was generated normally; zero of 42 available tests were executed. It is neither a wrong answer, a demonstrated pass, nor a user-stopped generation. The user-stopped attempt is a practical nonpass within the plan, not an official WA or TLE. Each configuration had 24 actually evaluated answers, but these were not the same 24 tasks.

| Difficulty (LCB labels) | GGUF strict / planned | QAD strict / planned |
| --- | ---: | ---: |
| Easy | 3/3 | 3/3 |
| Medium | 6/7 | 6/7 |
| Hard | 14/15 (one ungraded) | 13/15 (one wrong, one stopped) |
| Original ten | 9/10 | 9/10 |
| Expanded fifteen | 14/15 (one ungraded) | 13/15 (one wrong, one stopped) |

For the **23 common actually evaluated problems**, excluding only `arc195_d` (QAD stopped) and `abc397_e` (GGUF evaluator-blocked), GGUF passed 22/23 strict and QAD 21/23 strict. The separate contest-aware result was 23/23 and 22/23. These matched-subset results are descriptive and selected by observed evaluability; they must not replace the planned-denominator view.

### The shared numeric mismatch

On ABC392 D, the strict comparison rejected both generated programs. AtCoder permits absolute or relative error of up to 10⁻⁸; a separate test using that published rule accepted both unchanged programs on 42/42 fixtures each. For the GGUF public example, the outputs differed by only 3.1 × 10⁻¹⁶. The strict result remains unchanged. The contest-aware result is a diagnostic of the evaluation contract, not an improved model answer.

### Same-task hosted controls: the original ten

I ran fresh, no-history native tasks for each of the original ten problem IDs at the selected efforts `gpt-6-luna` max and `gpt-6.1-terra` medium. Each task received the exact same public text as the local experiment, concatenating the original system message, two line breaks and the original user message. No tool use was observed, no hidden fixtures or solutions were supplied, and no submitted answer was revised after seeing its grade. The native task host's wrapper and role transport, sampling settings and tokenization are not the local API's controlled parameters. One Luna dispatch for ABC389 G accidentally truncated the prompt and was interrupted before returning an answer; it was excluded as an orchestration error, then the intact prompt was submitted to a fresh task. Thus this is not an entirely retry-free or formal pass@1 protocol.

The original ten already recorded for GGUF and QAD were reused, with their mixed attempt histories noted above. The new hosted responses were checked against the same original fixtures by the unchanged restricted evaluator, with separate safety review of the exact source before execution.

| Model / selected effort | Strict passes / 10 | Contest-aware / 10 | Easy strict / 3 | Medium strict / 3 | Hard strict / 4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| GGUF xhigh | 9/10 | 10/10 | 3/3 | 2/3 | 4/4 |
| QAD xhigh | 9/10 | 10/10 | 3/3 | 2/3 | 4/4 |
| GPT-6 Luna max | 9/10 | 10/10 | 3/3 | 2/3 | 4/4 |
| GPT-6.1 Terra medium | 8/10 | 9/10 | 3/3 | 2/3 | 3/4 |

![Original ten AtCoder tasks by difficulty. GGUF, QAD and Luna pass nine strictly; Terra passes eight. ABC392 D is tolerance-only for all four; Terra returns no code on ABC389 G, zero tests executed. Contest-aware totals 10, 10, 10, 9 of ten.](../../assets/articles/muse-glimmer-1-5-30b-livecodebench-pilot/original-ten-outcomes.svg)

*Figure 1. Same original-ten public problem text, different native host transport. TOL preserves a strict failure and adds a separate problem-tolerance pass; NO CODE is a model-declared unsolved response, not an observed wrong answer or TLE. The 25-task local benchmark and published scores are separate.*

The per-problem pattern matters more than the tied nine-pass totals: the four-way numeric-comparator mismatch is shared, while the graph problem separates one unsolved hosted submission from three passing implementations. This is a narrow comparison of these submissions, not an overall capability rank.

| Problem | Difficulty | GGUF | QAD | Luna max | Terra medium |
| --- | --- | --- | --- | --- | --- |
| abc390_b | Easy | Pass | Pass | Pass | Pass |
| abc389_d | Medium | Pass | Pass | Pass | Pass |
| abc390_f | Hard | Pass | Pass | Pass | Pass |
| abc388_b | Easy | Pass | Pass | Pass | Pass |
| abc392_d | Medium | Strict fail¹ | Strict fail¹ | Strict fail¹ | Strict fail¹ |
| abc388_f | Hard | Pass | Pass | Pass | Pass |
| abc387_b | Easy | Pass | Pass | Pass | Pass |
| abc390_c | Medium | Pass | Pass | Pass | Pass |
| abc391_e | Hard | Pass | Pass | Pass | Pass |
| abc389_g | Hard | Pass | Pass | Pass | No solution² |

¹ The unchanged separate contest-tolerance evaluator accepted all four solutions to ABC392 D on 42/42 fixtures. Strict grades remain failures. ² Terra returned a final response explicitly stating it had not found a suitable Python solution, with no fenced program. Zero of the 43 available tests were executed. This is an unsolved problem within the ten-task denominator, not an observed wrong answer or time-limit failure.

Observed request-to-reported-result turnaround for the parallel hosted-control work was approximately **11m25s** (684.8 seconds). The archived prompt-manifest final write to final grade write spanned 9m33.785s; the first-to-last answer archival interval was 8m52.858s. These are recorded workflow intervals including orchestration, parallel generation, review, archiving, grading and reporting where applicable. They are not per-model or per-task start-to-finish wall-clock times, and cannot be compared to the sum of the local sequential request elapsed times.

Native completion/reasoning token counts, time to first token, model inference elapsed time, decode throughput and finish-reason metadata were not exposed. I therefore do not report a hosted-vs-local generation-speed comparison. The [separate turnaround receipt](https://github.com/luceat-lux-vestra/ox0-blog/blob/f0a90b32c14ff0cb7c2c74eb4dd7d0487b5258ef/posts/muse-glimmer-1-5-30b-livecodebench-pilot/frontier-original10-turnaround-receipt.json) preserves the observed interval boundaries and precision limitations. The reproduction receipt separately records **evaluator runtime** where measured; that is the time spent evaluating submitted code, not the time a model took to generate it.

An earlier, separate control used three condensed specifications in one turn per model (GPT-6 Luna max and GPT-6 Terra medium, not the verified GPT-6.1 model ID of the new control); each passed 3/3 (129/129 fixtures per model). That exploratory comparison is not pooled into the new ten tasks. None of these runs is a published LCB leaderboard score.

## 3. Speed, latency, and the reasoning-token budget

For the 23 common actually evaluated problems, the same problem IDs give the clearest descriptive comparison.

| Metric (common 23) | GGUF | QAD |
| --- | ---: | ---: |
| Sum of completed request elapsed times | 8,642.807 s | 15,056.124 s |
| Completion tokens | 262,065 | 287,750 |
| Token-weighted decode throughput | 31.0955 tok/s | 19.3934 tok/s |
| Mean time to first token | 3.7422 s | 7.9843 s |
| Median request elapsed time | 277.750 s | 347.423 s |

The observed weighted decode ratio was approximately 1.60×, and GGUF's request elapsed time was lower in 20 of these 23 cases. Token-weighted throughput is total completion tokens divided by total generation duration; it is not the ratio of median times. The elapsed-time sums include cold starts and other completed-request overhead. This comparison does not control for different token counts, speculative-drafter configurations, or host load.

![23 common locally evaluated tasks, paired GGUF and QAD elapsed seconds and completion tokens on logarithmic axes. GGUF lower elapsed in 20/23. Excludes arc195_d (QAD stopped) and abc397_e (GGUF ungraded).](../../assets/articles/muse-glimmer-1-5-30b-livecodebench-pilot/local-common23-request-cost.svg)

*Figure 2. Paired completed requests on the same 23 evaluated IDs. Elapsed times include model loading and other completed-request overhead; both axes are logarithmic. The excluded stopped/ungraded cases and full-cohort outlier remain reported elsewhere. Neither native hosted generation latency nor an isolated backend-speed experiment.*

The paired plot also makes the distinction between request duration and token volume concrete: on ABC392 D QAD generated fewer completion tokens (2,218 versus 11,780) and completed sooner, but both answers share the same strict mismatch. This is an observed task-specific timing and token-count difference, not an isolated inference-efficiency result.

The complete planned cohort gives a different view.

| Metric (completed replies only) | GGUF (25) | QAD (24) |
| --- | ---: | ---: |
| Sum of elapsed times | 16,676.276 s | 15,533.584 s |
| Completion tokens | 471,121 | 297,045 |
| Reported reasoning tokens | 456,259 | 282,725 |
| Token-weighted decode throughput | 28.6338 tok/s | 19.4041 tok/s |
| Mean per-item decode throughput | 34.8932 tok/s | 22.5212 tok/s |
| Mean time to first token | 3.7324 s | 7.9267 s |
| Median request elapsed time | 299.452 s | 412.442 s |

The QAD stopped attempt occupied at most 10,158 seconds from recorded start to cancellation verification. This is excluded from the completed-reply aggregates, as are interrupted attempts without final answers. GGUF's exceptionally long `arc195_d` completed in 6,746.986 seconds (1h52m27s), consuming 172,522 completion tokens, including 171,713 reported reasoning tokens. It did pass both available fixtures (2/2), but this very small fixture count does not establish exhaustive correctness. QAD produced no final answer before the user stopped its attempt after about 2h49m. GGUF naturally finished before the subsequently agreed equivalent cutoff. The completed-reply sum is therefore longer for GGUF despite higher measured decode throughput. Ignoring this outlier or the stopped attempt would misrepresent practical latency.

### Per-item retained outcomes

Elapsed seconds and completion-token counts are reported together. An absent final response has no token measurement. Exact per-item reasoning-token counts, durations, and decode metrics are retained in the sanitized reproduction receipt.

| Problem | Difficulty | GGUF result | GGUF seconds / tokens | QAD result | QAD seconds / tokens |
| --- | --- | --- | ---: | --- | ---: |
| `abc390_b` | Easy | Pass | 84.8 / 1,275 | Pass | 47.9 / 809 |
| `abc389_d` | Medium | Pass | 323.8 / 10,205 | Pass | 486.8 / 10,208 |
| `abc390_f` | Hard | Pass | 170.1 / 6,745 | Pass | 347.4 / 7,485 |
| `abc388_b` | Easy | Pass | 21.3 / 891 | Pass | 37.5 / 647 |
| `abc392_d` | Medium | Strict fail¹ | 346.0 / 11,780 | Strict fail¹ | 116.9 / 2,218 |
| `abc388_f` | Hard | Pass | 1,518.4 / 33,571 | Pass | 1,998.1 / 33,893 |
| `abc387_b` | Easy | Pass | 16.5 / 763 | Pass | 28.7 / 774 |
| `abc390_c` | Medium | Pass | 51.7 / 1,647 | Pass | 79.9 / 1,977 |
| `abc391_e` | Hard | Pass | 204.0 / 7,800 | Pass | 610.5 / 11,865 |
| `abc389_g` | Hard | Pass | 744.6 / 25,558 | Pass | 2,618.6 / 50,009 |
| `abc397_c` | Medium | Pass | 98.1 / 2,208 | Pass | 78.7 / 1,971 |
| `abc388_d` | Medium | Pass | 190.9 / 6,492 | Pass | 260.8 / 6,048 |
| `abc394_c` | Medium | Pass | 277.8 / 8,218 | Pass | 323.3 / 6,335 |
| `abc396_c` | Medium | Pass | 88.7 / 2,974 | Pass | 113.4 / 2,902 |
| `arc195_d` | Hard | Pass | 6,747.0 / 172,522 | User-stopped³ | ≤10,158 / — |
| `abc389_e` | Hard | Pass | 820.3 / 24,730 | Wrong answer | 1,014.6 / 18,984 |
| `abc391_f` | Hard | Pass | 299.5 / 9,309 | Pass | 1,473.2 / 28,525 |
| `arc195_b` | Hard | Pass | 477.8 / 15,271 | Pass | 616.0 / 12,563 |
| `abc393_d` | Hard | Pass | 89.8 / 3,071 | Pass | 92.0 / 2,065 |
| `arc194_d` | Hard | Pass | 521.9 / 14,511 | Pass | 923.9 / 16,357 |
| `abc394_e` | Hard | Pass | 630.3 / 20,098 | Pass | 663.6 / 13,329 |
| `abc390_e` | Hard | Pass | 192.6 / 6,103 | Pass | 341.1 / 6,970 |
| `abc397_e` | Hard | Ungraded² | 1,286.5 / 36,534 | Pass | 477.5 / 9,295 |
| `abc388_e` | Hard | Pass | 558.4 / 17,478 | Pass | 1,101.0 / 20,686 |
| `arc192_d` | Hard | Pass | 915.7 / 31,367 | Pass | 1,682.2 / 31,130 |

¹ Separate problem tolerance accepts the same code; the strict outcome remains a failure. ² Final answer generated; evaluator policy excluded execution. Zero of 42 available tests ran, so no correctness verdict was assigned. ³ User-stopped incomplete; the number is an upper bound on elapsed time to cancellation verification, not measured decoding duration.

## 4. Looking beyond correctness

The actual answers reveal useful differences that a binary score hides. These are bounded static-review examples, not proof of general engineering quality. Recorded line counts include blanks and comments.

**ABC389 E — Square Price.** Both answers search marginal-price thresholds. QAD's solution omitted the residual-budget purchase of a subset of next-priced tied items, and failed after 38 of 42 fixtures. For the independent example of two product types both priced at one yen and a one-yen budget, that omission yields zero instead of one by static deduction, not a new execution of the example. GGUF accounts for the tied marginal prices and residual budget and passed all 42 fixtures. Neither optional NumPy path was executed.

**ABC391 F.** Both passed 43/43. The GGUF solution used 52 lines of pure Python heap traversal; QAD's 185 lines added a custom optional NumPy/Numba heap path that was not exercised. GGUF took 299.452 seconds and QAD 1,473.160 seconds. Here the simpler tested implementation is easier to review; the optional acceleration cannot be credited without verification.

**ABC397 E.** QAD's 72-line residual tree-path solution passed 42/42. GGUF produced a 176-line set-valued tree DP with lazy offsets and small-to-large merging. The latter was excluded by the evaluator's existing execution policy after generation completed. Zero tests ran; neither correctness nor failure is inferred. A static comparison can still identify greater complexity. The restriction was not relaxed just to obtain a score.

### Same-task code quality examples

The common first nine tasks, which all four configurations passed under the contest-aware view, also show a difference in source size. These counts include blank lines and comments; smaller code is not necessarily better code.

| Source lines (common nine) | GGUF | QAD | Luna max | Terra medium |
| --- | ---: | ---: | ---: | ---: |
| Total | 542 | 435 | 219 | 213 |
| Median | 48 | 47 | 19 | 27 |

![Common nine contest-aware passes, source physical line totals/medians: GGUF 542/48, QAD 435/47, Luna 219/19, Terra 213/27; nine submissions each.](../../assets/articles/muse-glimmer-1-5-30b-livecodebench-pilot/common-nine-source-lines.svg)

*Figure 3. All four passed the nine tasks in the contest-aware view. Counts include blank lines and comments. ABC389 G is outside this matched source-size comparison because Terra supplied no code; fewer lines are not inherently better.*

On the matched nine, both native groups had substantially smaller median source sizes than the local groups. This illustrates how different implementations can reach the same contest-aware verdict; it does not measure engineering correctness or maintainability independently.

**ABC388 F — Dangerous Sugoroku.** Luna used a bit-state recurrence with cycle detection (52 lines), while Terra used a bitmask with a full-state shortcut and rotation for fixed-length jumps (49 lines). The local answers were 147 and 110 lines, including optional acceleration and fallback paths. All four passed 43/43 under the same restricted evaluator. The simpler tested source is easier to inspect here, without proving general maintainability or the speed of an untested acceleration path.

**ABC390 F and ABC391 E.** Luna's previous/next-blocker arrays and Terra's position-list traversal are distinct linear-time counting approaches for the former. For the latter, both use bottom-up majority and minimum-flip costs, but Luna uses a compact byte array plus integer array, whereas Terra uses byte arrays and cost lists. Both hosted solutions to each problem passed the strict comparator. Their source representations are useful review contrasts, not a universal quality metric.

**ABC389 G — Odd Even Graph.** Luna produced 98 lines of Python using shortest-distance-layer polynomial DP in the basis `y = 1 + x` followed by a binomial transform; it passed 43/43. The local GGUF and QAD answers (175 and 307 lines respectively) also passed 43/43. Terra returned no solution. A single difficult contest problem can discriminate these particular submissions, but the ten-task sample cannot establish a general intelligence ordering.

### Published context: selected hosted model settings

For a reference point on more recent agentic benchmarks, Artificial Analysis (AA) reported the following model-level results (lookup: 2026-12-23). All rows use the same AA Intelligence Index v5.1, Terminal-Bench 4.1 and FrontierCode-AA 2.0 versions.

| Published model and effort | Intelligence Index v5.1 | Terminal-Bench 4.1 | FrontierCode-AA 2.0 |
| --- | ---: | ---: | ---: |
| Muse Glimmer 1.5 xhigh | 31 | 34.8% | 26.2% |
| GPT-6 Luna max | 24 | 12.6% | 25.2% |
| GPT-6.1 Terra medium | 34 | 31.8% | 34.5% |
| Claude Haiku 5.5 xhigh | 31 | 28.8% | 29.9% |
| Claude Haiku 5.5 max | 34 | 33.3% | 34.9% |
| Gemini Helium medium | 40 | 39.4% | 23.8% |

![Artificial Analysis published six model/effort rows on Terminal-Bench 4.1 and FrontierCode-AA 2.0: Glimmer xhigh 34.8/26.2%, Luna max 12.6/25.2%, Terra medium 31.8/34.5%, Haiku xhigh 28.8/29.9%, Haiku max 33.3/34.9%, Helium medium 39.4/23.8%.](../../assets/articles/muse-glimmer-1-5-30b-livecodebench-pilot/published-aa-context.svg)

*Figure 4. Model-level published AA results, looked up 2026-12-23: Terminal-Bench 4.1 is 66 tasks and mean pass@1; FrontierCode-AA 2.0 is 132 tasks and mean rubric-based percentage. Separate evaluation protocols and task sets, not this local AtCoder cohort or the local quantizations; do not infer a general rank from either metric.*

The panel contrast illustrates why these results should not be reduced to a single rank. Among these selected settings Helium medium has the largest Terminal-Bench entry, while Terra medium and Haiku max have larger FrontierCode-AA scores than Helium medium. Terra medium is above Luna max on both published AA panels, but below Luna on the selected ten here. This reversal illustrates that two reference points do not establish a reliable mapping across task families. I do not project a local Glimmer percentage onto either published benchmark.

The values are from the evaluator's [Glimmer report](https://artificialanalysis.ai/articles/meta-muse-glimmer-1-5), [Terra–Luna comparison](https://artificialanalysis.ai/models/comparisons/gpt-6-1-terra-vs-gpt-6-luna), [Terra–Haiku comparison](https://artificialanalysis.ai/models/comparisons/gpt-6-1-terra-vs-claude-haiku-5-5), and [Helium–Hydrogen comparison](https://artificialanalysis.ai/models/comparisons/gemini-helium-vs-gemini-4-hydrogen). Glimmer's public agentic results are competitive with selected hosted settings in these measures: for example, its FrontierCode-AA 2.0 score is near that of Luna max, while Terra medium and Haiku max are higher on that measure. This does not establish equivalent overall engineering proficiency. The index mixes nine evaluations. AA uses [Terminal-Bench 4.1](https://artificialanalysis.ai/evaluations/terminalbench-4-1) with 66 tasks and the mini-swe-agent harness, reporting mean pass@1 across three attempts per task; [FrontierCode-AA 2.0](https://artificialanalysis.ai/evaluations/frontiercode-2-0) uses 132 tasks, the Stirrup harness and mean rubric-based scores across three attempts, with a failed blocking criterion scoring zero. Neither benchmark is our local AtCoder study. The AA model-level Glimmer results do not identify the two quantized M1 Max serving configurations measured here. The ten-task hosted control above measures the selected native Luna and Terra settings on our sample; AA’s published benchmark values are separate experiments. The earlier three-task Terra control also must not be identified as the published GPT-6.1 Terra score.

For the LCB task family itself, Google DeepMind's March 2026 [Gemini 3.1 Flash-Lite model card](https://deepmind.google/models/model-cards/gemini-3-1-flash-lite/) reports its own evaluation of 175 UI tasks in the January 1–May 1, 2025 window. The selected hosted settings reported in that table were:

| Published model and effort (Google evaluation) | LCB code generation, 175 UI tasks |
| --- | ---: |
| Gemini 3.1 Flash-Lite High | 72.0% |
| GPT-5 mini High | 80.4% |
| Claude 4.5 Haiku Extended Thinking | 53.2% |

Google's [evaluation methodology](https://deepmind.google/models/evals-methodology/gemini-3-1-flash-lite) specifies self-computed LCB results for all models and a single-attempt Gemini protocol (unless noted) using the preview API with high thinking and default sampling. These are historical published results, not newer Luna/Terra or Haiku 5.5 LCB measurements. I did not identify exact published LCB scores for the current Luna/Terra settings. The 175-task evaluation and our selected 25 AtCoder problems differ in selection, protocol and harness; comparing percentages (for example, 92% here versus 72% there) as model ranks would be invalid.

## 5. What I would take away from this experiment

The observed GGUF/Splash/assistant configuration was faster in most comparable cases and produced one fewer demonstrated algorithmic error in this small paired sample. It also completed a hard problem that the QAD attempt did not finish within the practical cutoff. But the cost of that result was almost two hours of reasoning, and one apparently ordinary answer could not be executed by our evaluator.

The ten-task comparison adds a narrower reference point: the three configurations with nine strict passes also completed the particularly difficult ABC389 G, while Terra medium did not submit a solution. The hosted solutions to the common nine tasks were substantially shorter in this sample. I would not extrapolate the result to general intelligence or equate the locally measured throughput with hosted inference latency.

For this particular Mac and these serving configurations, the measurements make GGUF an interesting candidate for local coding assistance. That is a bounded engineering judgment, not a claim of inherent checkpoint superiority. In practical work I would still want a suitable reasoning/time budget, a test-and-review workflow, and a way to escalate difficult cases rather than silently wait for unbounded reasoning. A larger preregistered sample, repeated independent generations, identical evaluation coverage, a matched speculative-decoding-disabled control, and repository-level tasks would be needed to make a stronger conclusion.

## Sources and reproducibility

- [LiveCodeBench code-generation-lite, exact dataset revision](https://huggingface.co/datasets/livecodebench/code_generation_lite/tree/0fe84c3912ea0c4d4a78037083943e8f0c4dd505), v6 incremental `test6.jsonl`. A separate full-file verification measured 134,303,240 bytes, SHA-256 `bb4c364f71921c4495a6ad15abe1a927350b720009f4933e2e71f8af0f6fd1f5`.
- LiveCodeBench pinned [prompt](https://github.com/LiveCodeBench/LiveCodeBench/blob/28fef95ea8c9f7a547c8329f2cd3d32b92c1fa24/lcb_runner/prompts/code_generation.py), [extraction](https://github.com/LiveCodeBench/LiveCodeBench/blob/28fef95ea8c9f7a547c8329f2cd3d32b92c1fa24/lcb_runner/utils/extraction_utils.py), and [comparison](https://github.com/LiveCodeBench/LiveCodeBench/blob/28fef95ea8c9f7a547c8329f2cd3d32b92c1fa24/lcb_runner/evaluation/testing_util.py) sources. The local evaluator is a restricted implementation of the comparison semantics, not the official runner as shipped.
- [Meta GGUF checkpoint](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-GGUF/tree/916bf4e6737f6e99751310a7d4c569f21da516aa), [official assistant](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-assistant/tree/f8417c127ef82fd30337acd210ea2a89c9f9f65c), and [QAD MLX checkpoint](https://huggingface.co/seudonym/Muse-Glimmer-1.5-30B-QAD-INT4-MLX-4bit/tree/d9104ae7bbff869ab182e12ae97e244d275c18b5). Revisions are recorded download metadata, not fresh hashes of loaded weights.
- [AtCoder ABC392 D — Doubles](https://atcoder.jp/contests/abc392/tasks/abc392_d?lang=en), [ABC389 E — Square Price](https://atcoder.jp/contests/abc389/tasks/abc389_e?lang=en), and [ARC195 D — Swap and Erase](https://atcoder.jp/contests/arc195/tasks/arc195_d?lang=en).
- AtCoder: [ABC388 F — Dangerous Sugoroku](https://atcoder.jp/contests/abc388/tasks/abc388_f?lang=en), [ABC390 F — Double Sum 3](https://atcoder.jp/contests/abc390/tasks/abc390_f?lang=en), [ABC391 E — Hierarchical Majority Vote](https://atcoder.jp/contests/abc391/tasks/abc391_e), [ABC389 G — Odd Even Graph](https://atcoder.jp/contests/abc389/tasks/abc389_g?lang=en).

The original prefix was 15,439,965 bytes, SHA-256 `d2c80830cfc449381ea7ca1893203a779b388141abf91360df7da2faa4a51f85`. The original prompt manifest SHA-256 is `3597ba3f1c25f903ce87a9b358b71d1945baddc22bf51eb1c929c615b434863a`; the expansion manifest is `fdb800c931d5c510548c02edf4ee05dd6d12f00c51866ad4cebc6b5661099718`. The expansion selection used SHA-256 order within difficulty pools with seed `ox0-glimmer-lcb-v6-expanded-20261223-v1`; the five selected but not evaluated LeetCode IDs are 3753, 3811, 3795, 3737, and 3687.

The [immutable reproduction receipt](https://github.com/luceat-lux-vestra/ox0-blog/blob/a0f620f200737dcf813a6226c0b51f2384b308c9/posts/muse-glimmer-1-5-30b-livecodebench-pilot/reproduction-receipt.json) records selected task IDs, prompt hashes, metric definitions, outcomes, checkpoint metadata and code-size/hash evidence. The separate [corrected immutable original-ten comparison receipt](https://github.com/luceat-lux-vestra/ox0-blog/blob/377eaad01a124851108bf43266b59790e98683e8/posts/muse-glimmer-1-5-30b-livecodebench-pilot/frontier-original10-comparison-receipt.json) records all 40 final responses by disposition, the 39 code-source metrics and hashes, native prompt hashes, strict and tolerance outcomes, and absence of comparable native inference metrics. SHA-256: `2fc9740ad035f5ce318d8597f928aa5fe2e01ce514f03689d633bcd645727d92`. For the 20 retained local original-ten requests, model-load durations come from the original response usage field `model_load_duration` when present. The earlier archive defaulted 15 absent fields to zero; those are now null (no observed duration), not measured zeros. The five explicit positive values remain unchanged. This supersedes the [previous immutable comparison receipt](https://github.com/luceat-lux-vestra/ox0-blog/blob/2a2a2bb291d280037385cbcad3154bf365a6bb7d/posts/muse-glimmer-1-5-30b-livecodebench-pilot/frontier-original10-comparison-receipt.json), which remains in history and is the version linked by the timing receipt. No request elapsed time, throughput, token count, correctness outcome, source hash or observed workflow interval changed. The four in-body figures are generated deterministically from the two SHA-verified signed benchmark receipts using a [source-only figure generator](https://github.com/luceat-lux-vestra/ox0-blog/blob/2a3a2fccca596c48e8580c1b0ac1d58c23fafe80/assets/articles/muse-glimmer-1-5-30b-livecodebench-pilot/generate-benchmark-figures.py). It adds no measurements; the outcome matrix uses only the original-ten records, source sizes use the nine shared contest-aware solved tasks, the elapsed/token plot uses the common 23 local tasks, and the AA panel uses independent published rows. Exact data remain in the tables. Hidden fixtures, model weights, complete generated solutions and private reasoning traces are not redistributed. The result is not a full-release LCB submission, a contamination-controlled score, a general coding-agent ranking, or evidence for other hardware and settings.
