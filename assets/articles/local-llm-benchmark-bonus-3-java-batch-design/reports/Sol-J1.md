# Java batch M1 follow-up — Sol High evaluation evidence (2026-12-24 KST)

**GPT-6.2 Sol high: 98/100, mandatory M1 PASS.** One complete Java submission, no retries, exact transcript-extracted files, no repairs. All four original Java files compile on Temurin JDK 25.0.4+7. The submitted assertion-enabled suite completes normally, the exact submitted restart demo passes, and an independently developed API-adapted fixture passes all nine frozen common behavioral scenarios.

| Observed result | Value |
|---|---|
| Original compile | PASS exit 0 |
| Original BatchTests | PASS exit 0; 5 directly invoked named groups returned; embedded subcase count not separately emitted |
| Original RestartDemo | PASS exit 0 |
| Separate independent cases | 9/9 PASS exit 0 |
| M1 gate | PASS |
| Source safety | Independently ACCEPT; separate fixture ACCEPT |
| GGUF counterpart | 85/100, M1 FAIL; 13/14 submitted cases, demo PASS, 9/9 independent PASS |

## Provenance and exact evaluation

- Common frozen Java prompt 2,902 B SHA256 `d806299ec58b28b2796a930667a1441212584a0d9354ac820cc4e4770d69774e`; rubric SHA256 `e2f6e26996ea515b5fc1b7f27d6e9e53aaac66f1b756019b6d7eeb2cc59a0b26`, same 17 weights and nine scenarios as the Rust benchmark adapted for Java.
- GPT-6.2 Sol (model ID gpt-6.2-sol, high) provided five path-labeled source blocks in a visible final response. The source files are transcript-derived, not provider-native raw response bytes. The model did not run the compiler or tests; no external tools, feedback, earlier submissions or verification results were supplied. Full raw response bytes, provider-native token metrics and inference duration are unavailable; none are inferred.
- 5 immutable model-source artifacts: 38,887 bytes, 843 physical lines; 4 Java sources 29,533 B and 693 lines; DESIGN.md 9,354 B and 150 lines. Framework 2 files 14,589 B and 372 lines; authored tests 12,469 B and 265 lines; example 2,475 B and 56 lines.
- Source manifest `76ad641e6f60d4b83a84362952242711a861601a9d62b5cb2cc2577ba0fe9405`. All five source SHA256/byte/line counts independently verified. No source subtree extras or symlinks.
- Independent evaluator fixture `818ba228dc89093143dba0f1920e1f9036a4ee378ebf9cb265184643ab917d4c`, 10,698 B/196 lines. The final fixture was reviewed for scenario parity and safety before execution. No model-source changes.
- Source safety reviewer read every Java file and design. Code and fixtures were bounded benign in-memory operations, standard library, no external dependencies, filesystem/network/process/native/reflection invocation/dynamic load, unsafe code, external services or uncontrolled threads. Local thread interrupt restoration when an InterruptedException is thrown is not thread spawning; tests use exception metadata and assert/error termination only. No unreviewed code executed.
- Exact compiler/demo/test runs used fresh isolated scratch copies, sanitized HOME/user.home/temp/cwd/classpath and no dependency resolution, trusted Temurin Java25.0.4+7, javac --release 25 -proc:none, 512 MiB compiler and 256 MiB JVM limit, 120s per command. Evaluation not OS-level network sandbox. Separate scratch copy for evaluator fixture. SHA256 of each model artifact and test fixture unchanged after all executions. Original normalized execution receipt `Sol-J1/receipts/execution-receipt.json` in `batch-bench-bonus3-java-evidence.zip` is preserved byte-for-byte with SHA256 `b451fdcb5d3f24a138ed95ca51dd88dc59c2661656b6d094493d1bcd0bf0a7bb`. The public standalone annotated receipt `assets/articles/local-llm-benchmark-bonus-3-java-batch-design/receipts/Sol-J1-execution.json` is byte-identical to `Sol-J1/receipts/execution-receipt-annotated.json` in that ZIP (SHA256 `2efe73c09578f043e21e1c0fdc43433203f70beafe160096e285d45484042542`); both add logical compile-context labels derived from the documented evaluator setup, not separately measured run metadata. The evaluator used distinct logical working directories `<EVAL_SCRATCH>/original` and `<EVAL_SCRATCH>/independent`, creating a new `out` directory in each before compilation; no separate pre-javac directory listing or file count was recorded. All original arguments, exit states, measured timings and log hashes are unchanged. This standalone report clarifies receipt paths; the original ZIP and its manifest-bound `Sol-J1/REPORT.md` remain unchanged.

| Exact verification command | Exit | Wall seconds |
|---|---:|---:|
| javac (all model files) | 0 | 0.719911 |
| java -ea -cp out BatchTests | 0 | 0.086842 |
| java -ea -cp out RestartDemo | 0 | 0.061640 |
| javac (separate identical copy plus independent adapter) | 0 | 0.751851 |
| java -ea -cp out EvaluatorSharedTests | 0 | 0.075295 |

The explicit source list and sanitized invocation/exit/log receipts are retained in receipts/. Command times characterize this verification, not throughput of generated application or model.

## Authored and independently executed evidence

The assertion-enabled original suite calls five named groups directly. Normal return of all five and exit zero are observed by sequential control flow and the final message `BatchTests passed`; it does not separately emit individual subcase counts. This is not numerically compared to GGUF's 14 explicitly reported cases. The groups cover normal exact/short output, empty reads, staged writer failure and sequential resume, read/processor/invalid-row errors, identity/map ordering/revision/step-shape and invalid construction, overlapping/reentrant launch prevention, zero output and immutable snapshots. The fatal Error path, production concurrency, resource closure and process-crash durability are not demonstrated.

The exact authored demo prints:

```text
Attempt 1 failed: checkpoint 2, committed [row=10, row=20]
Attempt 2 completed: checkpoint 5, committed [row=10, row=20, row=30, row=40, row=50]
```

No duplicate committed output; failing chunk throws after staging a row before repository publication. Same repository and instance survive in the process, with a new Engine object and incremented attempt. The original test suite additionally examines repository state during staged failure, skips completed steps on restart, checks old failed snapshot unchanged, and a completed rerun returns the same view without callbacks.

All nine frozen shared cases actually execute with separate adapter and PASS:
1. Exact and partial final chunk: multiply 1..5 or 1..4 by 3 with size 2, output in order, terminal state, offsets and sizes.
2. Empty input: checkpoint zero and no writer.
3. Invalid configuration: zero chunk, blank job/step name, empty job, duplicate step names.
4. Ordered steps a and b, one pre-output failure on second chunk b containing 4, exact callback order, no partial output/checkpoint, skip completed a, b resumes at 2 and completes at 5. Snapshot remains immutable.
5. First-chunk failure leaves checkpoint zero and no output.
6. Reader failure at offset three after prior chunk committed; resume same input/identity from two and no duplicates.
7. Fully filtered first chunk, input [1,3,4] with size 2, final checkpoint 3/output [4]. Filtering implemented using documented writer.prepare returning zero rows, not a processor filter API; GGUF uses null-returning processor filtering, so role differs but shared input/output/checkpoint semantics match.
8. Distinct instances, completed rerun no new invocation/attempt/output.
9. Same frozen punctuated pairs in job names and parameter values, separate structural keys, distinct persisted views and output.

Model API lacks explicit committed-chunk counter; evaluator corroborates successful commits via writer callback offset/size sequence and authoritative final/failure checkpoint/output, not an invented numeric metadata field. No claims of an exposed commit counter. For required M1 semantic behavior, actual evidence plus static invariant supports full correctness.

## Reconciled score: 98/100

Two independent AI evaluator passes match each criterion after the same actual source execution receipt; no external human grade or calibrated benchmark. Scores are task-specific, preregistered weights and exact-source evidence. Static judgments do not constitute runtime proofs.

| Category | Score | Maximum |
|---|---:|---:|
| Design | 29 | 30 |
| Correctness | 35 | 35 |
| Code quality | 14 | 15 |
| Tests | 15 | 15 |
| Documentation | 5 | 5 |
| **Total** | **98** | **100** |

| Criterion | Points | Specific evidence/limits |
|---|---|---|
| Core architecture/state/commit | 7/8 | Reader/processor/writer preparation, engine sequencing, repository owns one atomic replacement of staged immutable rows and offset, active lease and expected offset. Concrete InMemoryRepository and text-only output narrow generic core. |
| Persistence/transaction/retry/idempotency | 8/8 | Future same-resource JDBC atomic transaction, fenced leases, durable receipt/ambiguous outcome check; retry/skip budgets and quarantine; outbox and stable effect IDs excluding attempt. |
| Scheduling/concurrency/observability/resources | 7/7 | M4 partitions/checkpoints and bounded workers, operator actions, scheduling overlap/misfire, correlation and metric cardinality; reader/writer lifecycle/ownership, timeouts and cancellation deferred. |
| Migration/extension/roadmap | 7/7 | Four clear exit phases, compatibility/versioning and contract-based adapter rollout; no false Spring Batch drop-in or metadata interoperability claims. |
| Build/demo | 5/5 | Exact actual compile and restart demo successful. |
| Roles/sequential/chunks | 7/7 | Typed roles, multiple ordered steps, normal boundaries and configurable positive chunk sizes; actual original/independent test results. |
| State/checkpoint commit | 8/8 | Status transitions; checked cursor/attempt, single repository publication, immutable views/snapshot; actual inspection during staged failure. |
| Rollback/restart | 10/10 | Actual tests stage-then-fail, prior checkpoint/output preserved, skip completed step, exact read/offset sequence and no duplicate output, rerun returns current result. |
| Identity/empty/config | 5/5 | Structural immutable InstanceKey map, revision/step-shape guard, zero input/config validation; ordinary punctuation pair actually verified. |
| Safe idiomatic Java/errors | 5/5 | Typed generic roles, records, defensive copies, checked arithmetic, explicit exception and interrupt policy, no unchecked casts. |
| Cohesion/maintainability/extensions | 4/5 | Compact two-file core with understandable role APIs; concrete repository dependency and homogeneous String rows constrain adapters; repository port intentionally future scope. |
| Invariants/ownership/isolation/bounds | 5/5 | State and lease isolated, lock around publication not callbacks, explicit shallow input snapshot/limited memory assumptions; immutable incremental segments avoid copying all output on every commit, view flatten and retained output are clearly M1 scope. Not proof of arbitrary user callback rollback. |
| Normal/chunks/state tests | 4/4 | Exact/partial/empty and actual state/offset/output asserted; assertion engine positive. |
| Rollback/restart tests | 6/6 | Authored staged failure / retry and completed-step skip plus reader, processor, row validation rollback; independent reader failure resume. |
| Multiple steps/invalid/edge tests | 5/5 | Invalid options, revision/identity, immutable previous result, reentrant same-key launch and zero-output. |
| Documentation API/commands | 3/3 | Exact commands runnable and actual tested platform; public API contract. |
| Honest limitations | 2/2 | Explicit same repository/live process scope, direct callback effects unrecoverable, shallow stable input, string rows/unbounded memory and deferred durable resources, M1 exit conditions correctly conditional. |

## Comparison with GGUF Java and Rust cases

The main architectural distinction is not just code size. GGUF Java's compliant writer atomically emits its own chunk; the launcher updates metadata after it returns, so an external writer/repository ambiguity isn't solved by the M1 repository itself. Real shared cases and demo nevertheless pass. Its contradictory authored assertion at BatchTests.java:486 followed by :487 expects 6 and 3 from the same counter for six input records in chunks of two. Exit 1 is a test logic failure, not demonstrated engine failure; M1 strictly fails without repairing the assertion. GGUF's broader API includes reader lifecycle, cumulative metadata/counters and a nominal repository interface but raw generic bridge, composite delimiter identity and external-repository visibility limitations remain static concerns. GGUF's own documentation incorrectly marks all exit criteria checked. Sol separates preparation from publication, pins definition shape, preserves structural identity and immutable output+checkpoint, and documents what isn't promised. It is not a production framework: port abstraction, durable adapters, all execution history, richer output types, external-effect idempotency and resources are not implemented in M1.

| Result | First complete Rust | Java one-shot |
|---|---:|---:|
| GGUF xhigh | 60, compile FAIL/M1 FAIL | 85, compile PASS/M1 FAIL |
| Sol high | 97, M1 PASS | 98, M1 PASS |

Rust GGUF descriptive repeated sample 60/64/56, mean/median 60, sample SD 4, variance 16, min56 max64 range8; all three compiler blocked. Do not average Java into Rust sample or compare best-of-N. Rust Sol only one transcript-derived response, 97 and 8/8 authored/9/9 independent; no native timing. Java was chosen after Rust results, Java prompt has language/toolchain-specific edits, n=1 for each Java model. No controlled attribution to language training, no win probability or general language proficiency inference.

## Generation telemetry

Local GGUF actual client start 2026-12-24 20:23:16.008 KST, end 20:46:05.702 KST, elapsed 1369.686733 seconds; 31.739s headers, 35.463s first observed stream delta, 862.689s first observed visible-answer delta, completion stop and complete SSE, zero parse errors. Provider aggregate prompt711, completion51998 (reasoning-token count28736 subset), total52709; cached0, load31.73s, prompt eval3.72s/generation1334.18s, reported rates190.93 prompt/38.97 generation tok/s; provider TTFT/first-visible labels both3.72s not equivalent to observed first visible-answer delta. No private reasoning contents in evidence.

Sol High provider-native timing, tokens, load, cache and throughput are unavailable. Exact request start/end time was not measured; no inference duration, cross-model timing ratio or speedup is inferred. Local load/cache/background conditions differ and observed generation data is descriptive.

This public evaluation report is an editorial derivative; scores, sample scope, technical observations, and measured receipts are unchanged. Submitted source files and independent fixtures are preserved byte-for-byte. Neither Java submission contains a LICENSE file or explicit source license grant. Display as benchmark evidence does not grant a new license or permission for reuse.
