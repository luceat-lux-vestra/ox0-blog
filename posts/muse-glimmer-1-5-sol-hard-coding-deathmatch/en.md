# Ten Hard Problems, Two Very Different Coding Styles

**Muse Glimmer 1.5 30B GGUF (xhigh) vs. GPT-6.2 Sol (high) | A separate LiveCodeBench v6 hard-only pilot**

**Related benchmarks**

- [Bonus 2: Rust batch framework design and M1 implementation](/local-llm-benchmark-bonus-2-rust-batch-design-en/): All three completed Glimmer GGUF submissions failed compilation; Sol passed M1 on its first submission.
- [Bonus 3: Java 25 batch framework design and M1 implementation](/local-llm-benchmark-bonus-3-java-batch-design-en/): Both Java submissions compiled and passed all nine independent shared cases; Glimmer GGUF failed one of its own tests, so its M1 verdict remained FAIL.
- [Bonus 4: compiler/test feedback and Context7](/local-llm-benchmark-bonus-4-rust-feedback-context7-en/): Feedback-only arm A scored 84; feedback-plus-Context7 arm B scored 89. Both passed M1 and all nine independent checks, with one observation per arm.
- [Bonus 5: a real Arkst feature and independent evaluation](/local-llm-benchmark-bonus-5-arkst-contract-feedback-en/): On the same Arkst task, Glimmer GGUF passed 22/24 (91.67) and Sol High 24/24 (100), under different workflows.
- [Bonus 6: stronger tool use on the same Arkst task](/local-llm-benchmark-bonus-6-arkst-tool-evidence-en/): In the informed repeat with stronger tool-use requirements, Glimmer GGUF passed 23/24 (95.83); the prior Sol High reference was 24/24. This does not isolate the causal effect of tools.

These experiments do not share identical tasks and evaluation conditions, so they are not combined into an overall model ranking.

The original 25-problem comparison was not enough to tell whether a local 30B model and a hosted coding model differed in the way they solved hard problems. For this separate run, I selected ten previously unused hard-labelled problems and examined the submitted programs, not just the final answers.

The result is more interesting than a single win/loss score. Both models solved all seven shared executable tasks after excluding the disclosed tool-assisted case, under a problem-spec diagnostic. Sol nevertheless produced more compact and portable implementations. Its parent-observed response intervals were shorter than the local API observations, but these differ in timing protocol and are not a controlled inference-speed comparison. Two Glimmer submissions depended on NumPy, which the restricted evaluator deliberately does not permit.

## Experimental design

- **Local model:** Muse-Glimmer-1.5-30B-INT4-Q4_K, reasoning effort xhigh, oMLX/Splash on an Apple M1 Max Mac with 64 GB unified memory. Each problem was submitted sequentially, once, using the model's native configured limits; no artificial inference cutoff or reduced output cap was imposed.
- **Hosted model:** GPT-6.2 Sol high, fresh independent native workers, with overlapping requests. The observable elapsed time is from dispatch to recorded final response, including scheduling, tool/agent overhead where applicable, transport and recording. Internal inference latency, TTFT and token counts were unavailable.
- **Dataset:** [LiveCodeBench v6 code generation lite, pinned revision](https://huggingface.co/datasets/livecodebench/code_generation_lite/tree/0fe84c3912ea0c4d4a78037083943e8f0c4dd505). Ten distinct AtCoder hard-labelled tasks were deterministically selected from 45 remaining eligible candidates, stratified across ABC F/G and ARC C/D/E contest positions; the original 25 problems were excluded. The selection and task hashes were recorded before model results. Contest strata are diversity proxies, not independent measurements of difficulty.
- **Evaluation:** the same restricted Python harness and pinned fixtures, with unchanged strict text/numeric comparator and resource guard. The code was inspected before execution. Independent reviewers assessed anonymous paired source code against public specifications, without access to model identities, hidden fixtures or dynamic grades.
- **Protocol limitations:** the native worker transport was manually transcribed: one malformed example explanation was excluded before scoring and its fresh corrected attempt recorded separately, one whitespace-only difference was retained, and one worker reported running its own tests (ARC192 E). A subsequent no-tool instruction was separately recorded for ARC196 D. Tool non-use cannot be independently established across remaining native workers. This is a local pilot, not a reproduced official leaderboard run.

The local configuration used the server's existing 1,048,576-token context limit and 262,144-token output limit. All ten final responses were received without inference cancellation. The final problem took more than 48 minutes.

Actual observation window (KST, UTC+09): local first dispatch 2026-12-23 21:41:31.974 → final receipt 2026-12-24 00:15:03.367; native first dispatch 2026-12-23 21:42:55.816 → final receipt 21:53:41.634. These timestamps identify observation windows, not isolated inference intervals.

## Correctness: strict results and what the diagnostics show

![Strict GGUF 6 passes and Sol 7; separately spec-valid diagnostic 8/8 and 9/9 executed, two and one ungraded; Sol includes the disclosed tool-assisted ARC192 E.](../../assets/articles/muse-glimmer-1-5-sol-hard-coding-deathmatch/deathmatch-outcomes.svg)

| Outcome across ten tasks | Glimmer GGUF | Sol high |
|---|---:|---:|
| Strict PASS | 6 | 7 |
| Wrong answer (strict comparator) | 1 | 1 |
| Runtime error (strict harness) | 3 | 1 |
| Not executed by strict guard | 0 | 1 |
| Final code response | 10 | 10 |
| Separate problem-spec diagnostic: passed / executable | 8/8 | 9/9* |
| Separate problem-spec diagnostic: ungraded | 2 | 1 |

*Sol's nine includes ARC192 E, for which the native worker disclosed self-testing. It is retained as a diagnostic, not a no-tool controlled comparison.*

Why do the strict and diagnostic outcomes differ?

- **ARC191 C** accepts any valid mathematical witness. The strict reference-output comparator rejected an alternative, but an independent mathematical checker verified each model's witnesses on both fixtures.
- **ABC392 F** has two pinned fixtures outside the published input-rank constraint. Both models fail on these invalid fixtures; both pass all 40 in-spec fixtures. The original runtime-error result remains unchanged.
- **ABC394 G:** Sol used a benign special-method access rejected by the unchanged execution guard; Glimmer used mandatory NumPy and therefore encountered the restricted module error. Neither implementation was graded as mathematically incorrect.
- **ARC196 D:** Sol passed all 42 strict fixtures; Glimmer again required NumPy (no pure-Python NumPy replacement). Its algorithm could not be dynamically evaluated under the approved restrictions.

Across the independently checked, spec-valid fixtures actually executed, Glimmer passed 298/298 and Sol 340/340. These are diagnostic denominators, not official benchmark scores, and exclude guard/dependency-blocked tasks. In the shared-executable subset excluding the disclosed tool-assisted ARC192 E, both passed 7/7 under the separate diagnostic and 5/7 under the original strict comparator. This does **not** prove that both models have equal general coding intelligence.

## Per-task results and inference resources

![Ten per-task observed wall times on a logarithmic seconds scale; GGUF 270.1–2896.7 seconds, Sol parent observations 33.4–152.7 seconds, distinct protocols.](../../assets/articles/muse-glimmer-1-5-sol-hard-coding-deathmatch/deathmatch-wall-time.svg)

The following table retains strict outcomes alongside the measured resources. WA is the original text mismatch, RE is the original runtime error, and NE means the strict harness did not execute the submitted program. Sol's wall-time values are parent observations, not model-only inference times.

| Task | GGUF strict | Sol strict | GGUF API wall (s) | Sol observed wall (s) | GGUF completion tokens | GGUF reasoning tokens | GGUF gen. tok/s |
|---|---|---|---:|---:|---:|---:|---:|
| arc191_c | WA | WA | 270.1 | 46.6 | 6,959 | 6,821 | 30.34 |
| abc393_f | PASS | PASS | 365.6 | 33.4 | 10,997 | 10,464 | 30.42 |
| abc392_f | RE | RE | 572.9 | 33.7 | 18,321 | 17,410 | 32.16 |
| arc190_d | PASS | PASS | 551.9 | 152.7 | 18,942 | 17,549 | 34.60 |
| abc394_g | RE | NE | 757.6 | 108.4 | 24,206 | 22,747 | 32.22 |
| arc194_c | PASS | PASS | 686.9 | 61.2 | 25,126 | 24,524 | 36.86 |
| abc390_g | PASS | PASS | 448.9 | 63.0 | 16,116 | 15,199 | 36.15 |
| arc192_e | PASS | PASS* | 1400.3 | 84.0 | 48,637 | 46,715 | 34.83 |
| abc388_g | PASS | PASS | 1260.2 | 86.7 | 39,827 | 38,688 | 31.74 |
| arc196_d | RE | PASS | 2896.7 | 131.5 | 83,814 | 81,651 | 29.00 |

*ARC192 E native tool-assisted response, as disclosed above.*

**Local runtime:** the ten sequential observed API requests sum to 9,211.119 seconds (2h 33m 31s); median 629.902 seconds, range 270.079–2,896.684 seconds. Glimmer generated 292,945 completion tokens, of which 281,768 (96.18%) were reported reasoning tokens. Across generation periods, the weighted rate was 32.09 tokens/s. Median reported TTFT was 4.28 seconds. The final response alone used 83,814 completion tokens, including 81,651 reasoning tokens, and took 48m 16.684s.

**Hosted observation:** Sol's first dispatch to last recorded result took 645.814 seconds (10m 45.814s) because the workers overlapped. The sum of ten selected dispatch-to-receipt intervals was 801.290 seconds, with a median of 73.496 seconds. All ten were shorter than the corresponding local API interval, but the two timing protocols differ. Neither a controlled inference-speed ratio nor a token-efficiency ratio is available.

The local machine was not a controlled dedicated measurement system. Background activity varied during the run, and Sol's initial grading briefly used the same host while local inference was in progress. These are sequential local observations, not a hardware benchmark.

## Beyond pass/fail: source quality

![Mean blind static dimensions GGUF/Sol: complexity 2.3/3.0, boundaries 3/3, clarity 1.9/2.7, portability 2.2/3.0; no composite.](../../assets/articles/muse-glimmer-1-5-sol-hard-coding-deathmatch/deathmatch-code-quality.svg)

Each anonymized pair was independently examined on four 0–3 ordinal dimensions: complexity feasibility, boundary handling, clarity and portability. No weighted composite was calculated.

| Mean rubric rating (0–3) | GGUF | Sol | Pair preference count (Sol / GGUF / tie) |
|---|---:|---:|---:|
| Complexity feasibility | 2.3 | 3.0 | 7 / 0 / 3 |
| Boundary handling | 3.0 | 3.0 | 0 / 0 / 10 |
| Clarity | 1.9 | 2.7 | 8 / 0 / 2 |
| Portability | 2.2 | 3.0 | 6 / 0 / 4 |

The reviews identified no concrete algorithmic defect on in-spec inputs in either model's final programs. That is static review evidence, not proof of dynamic correctness for blocked code. The largest difference was the strategy used to realize the solution:

- **ABC393 F:** Sol used the patience-sorting LIS tails invariant and binary searches. Glimmer used coordinate compression, a Fenwick tree and sorted query processing. Both solve the problem, but the tails approach is simpler and performs fewer Python-level operations.
- **ARC190 D:** Sol packed matrix rows into carry-free integer slots, permitting fast standard-library matrix multiplication. Glimmer used optional NumPy with a cubic Python fallback. Both pass the strict fixtures; their implementations differ substantially in practical overhead.
- **ABC394 G:** Sol's union-by-size forest stores merge heights directly, using linear auxiliary storage. Glimmer constructs a maximum spanning tree and vectorized binary-lifting tables, with higher asymptotic memory and a mandatory dependency. Neither code was dynamically verified in the harness.
- **ABC388 G:** Sol used a segment-tree prefix search, O(N+Q log N) time and O(N+Q) memory including I/O. Glimmer chose a sparse table plus binary search, O(N log N+Q log N) time and O(N log N+Q) memory, with optional NumPy and a pure-Python fallback. Both passed.
- **ARC196 D:** Sol derived pairwise conflicts and used a sliding window with laminar-interval trees. Glimmer used CDQ sweeps and a sparse table; its mandatory NumPy dependency prevented dynamic grading. The static reviewer preferred the simpler Sol implementation.

Median submitted source size was 124.5 lines and 3,445.5 bytes for Glimmer, versus 58.5 lines and 1,621 bytes for Sol. Smaller programs are not intrinsically better, but here the differences follow independently reviewed strategies rather than formatting alone. Sol was generally better at selecting a compact, portable algorithm. The local model frequently took a much longer route, adding optional acceleration paths and fallback branches.

## Conclusion

Glimmer's hard-task solving ability surprised me. Its executable programs passed every in-spec fixture I could verify in this pilot, and both models tied on the shared executable diagnostic subset. That is meaningful evidence that a local 30B quantized model can derive difficult algorithms.

However, this is not parity with Sol as a coding agent. Sol's shorter, more portable programs and better independent static complexity and clarity assessments matter in practice. Its shorter parent-observed workflow intervals in this experiment also inform iteration planning, without establishing isolated inference speed. The local model's lengthy reasoning and required dependencies also make it less attractive for short interactive feedback loops. I would use Glimmer for private, patient offline analysis or experimentation, and prefer the hosted workflow in this tested setup when iteration time and portable deliverables matter.

This is a ten-task hard-only pilot, not a normalized frontier score, and not a population estimate. The original 25-problem experiment remains separate; the two experiments are not merged or extrapolated. The pinned dataset revision, selection manifest hashes, strict and diagnostic aggregates, timing observations, and anonymized rubric results are preserved. Raw candidate source and hidden fixtures are not published.

[Immutable public experiment receipt](https://github.com/luceat-lux-vestra/ox0-blog/blob/68832b77df3e78f55011c6e83da3950d450c07bd/posts/muse-glimmer-1-5-sol-hard-coding-deathmatch/deathmatch-summary.json).
