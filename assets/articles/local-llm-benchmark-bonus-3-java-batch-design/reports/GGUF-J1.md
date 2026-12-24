# Java batch M1 follow-up — GGUF evaluation evidence (2026-12-24 KST)

## Result

**Muse-Glimmer-1.5-30B-INT4-Q4_K (xhigh), one complete Java submission: 85/100, mandatory M1 gate FAIL.**

Exact project builds on Temurin Java 25.0.4+7; original submitted tests actually executed 14 cases, **13 passed and 1 failed**. The original restart example and all nine common independent behavioral cases pass. The one submitted failure is a contradictory assertion in its own test, not an observed violation of the engine's completed-step skipping. No repair, no replacement response, no speculative grade for repaired code. Because the preregistered M1 gate requires the original harness to compile and pass, the submission cannot receive M1 PASS. The actual independent engine behavior must nevertheless be credited.

| Item | Observed result |
|---|---|
| Java version | Temurin 25.0.4+7 LTS; javac 25.0.4 |
| Submission compile | PASS, all 19 .java files |
| Submitted test suite | FAIL, exit 1; 13 passed, 1 failed, 14 executed |
| Original restart demonstration | PASS, exit 0 |
| Independent common nine | PASS, exit 0; 9/9 |
| Exact M1 gate | FAIL (submitted suite nonzero) |
| Source safety | Independent review of the bounded offline in-memory evaluation and fixture |
| Sol Java | Assessed separately; see Sol-J1 public evaluation report |

This was one completed response, not best-of-N. Java uses the adapted frozen Java prompt, not the byte-identical Rust prompt. A separate Java evaluation was requested after the Rust results; the design intentionally preserves functional requirements/scoring/scenario semantics while adapting language/compiler and test entry points. There is no controlled cross-language causal inference or model-wide win-rate claim.

## Exact provenance and validation receipt

- Frozen Java prompt SHA256 `d806299ec58b28b2796a930667a1441212584a0d9354ac820cc4e4770d69774e` (2,902 B); same preregistered rubric 30/35/15/15/5 and nine scenarios.
- Visible answer exact SHA256 `8fbae02c04cac18be4cf1f9815a32bca4496640557a60feef01e07d35e17508b` (108,509 B). Extracted 20 complete non-overlapping fenced files without reconstruction, editing, or normalizing content; no extra executable sources.
- Source-manifest SHA256 `b88c740826392aca13a687faaf1d620f89b86572bcc1ae30d927c85f675692b1`: independently verified each of 20 file hashes, lengths and content lines against original visible fenced blocks. Rechecked exact files after the validation commands.
- API-adapted evaluator `independent-tests/EvaluatorSharedTests.java` SHA256 `1bc55863f61903710280b867d628edbf2b54ee034dbb7d96b29066163c0f1ed0`, separately reviewed against frozen nine cases and for execution safety before execution. Attached only to separate scratch copy.
- Independent reviewer read every Java file and design, accepted solely benign deterministic finite in-memory test/demo runs (stdlib, no external dependencies or generated code, network, subprocess, arbitrary FS, reflection invocation/dynamic loading, native/unsafe actions, uncontrolled threads or real-system effects). Ordinary Java exception type checks and error-only System.exit(1) are part of test harness, not process launching.
- Actual commands used bounded verification in isolated disposable copies with fresh HOME/user.home, fresh temp/workdir, empty classpath except local out, sanitized environment, no external dependency resolution, javac annotation processing disabled, 512 MiB compiler / 256 MiB test/demo heap, 120 seconds per command. Offline evaluation is not an OS network sandbox; no model-authored code was run beyond the reviewed exact test/demo programs and reviewed evaluator. Exact original files unchanged. Receipts contain normalized temporary/JDK paths and actual tool versions, exit codes, elapsed times and logs.

| Actual command | Exit | Measured elapsed (s) |
|---|---:|---:|
| javac --release 25 -proc:none -classpath out -d out (all submitted Java sources) | 0 | 0.674914 |
| java -ea -cp out BatchTests | 1 | 0.069981 |
| java -ea -cp out RestartDemo | 0 | 0.048540 |
| javac (separate exact copy plus audited independent fixture) | 0 | 0.696867 |
| java -ea -cp out EvaluatorSharedTests | 0 | 0.053115 |

These are command receipt timings, not code throughput or inferred model generation speed.

## Actual failed assertion and successful restart

The submitted harness explicitly calls 14 named test methods, runs each independently, reports case-level status, and exits 1 if any fail. Its actual single failure was at `tests/BatchTests.java:486`:

```text
FAIL: restart does not repeat completed steps:
java.lang.AssertionError: skipped step commit count sanity expected=<6> actual=<3>
Passed: 13, Failed: 1
```

The test's completed first step consumes six records with chunk size two; three commits are correct. The next assertion (line 487) expects 3 from the same counter. Assertions after the failure in that case did not execute. This is an actual submitted **test logic defect**, not evidence that the implementation skipped the completed step incorrectly. Independent scenario 4 verifies the relevant output/skip semantics with a common canonical fixture and passes. No altered test was run, nor is the independent result substituted for the required submitted-test gate.

The model's unmodified restart demonstration passed with assertions enabled. The actual output showed FAILED first execution, stable instance id 1, attempt id 1, checkpoint 3, 3 read/3 written, one commit, and only ORDER-01 through ORDER-03 in the sink. The deliberate processor failure was on order-05. The second execution reused instance 1, execution id 2, reached COMPLETED/step resumed, checkpoint 10, 10 read/10 written, four total commits and ORDER-01 through ORDER-10 each once. This is demonstrated in-memory recovery; no process-death durability or external transaction atomicity is established.

All nine independent scenarios passed (separate API-specific test fixture, not submitted code):
1. Normal transform, exact multiples and partial final chunk.
2. Empty input, zero commit/write.
3. Invalid size/name/duplicate steps/empty job.
4. Ordered two-step case, late failure and restart with completed step skipped, output/event order and checkpoint assertions.
5. First chunk failure preserves zero checkpoint/output.
6. Reader failure after committed chunk and same input snapshot restart.
7. Fully filtered chunk commits its input checkpoint with no writer call.
8. Distinct instances and completed-instance rerun rejection/no new execution/output.
9. Distinct valid punctuated identifiers and distinct metadata/output.

## Frozen rubric score and independent reconciliation

Two evaluator passes: the initial static+execution assessment was 82 and the independent safety/static review informed by actual results was 85. Reconciled to 85 based on explicit evidence: verified nine common cases support high actual rollback/restart credit (9/10); broad model-authored test coverage with a single erroneous assertion merits 14/15, and exact documented commands are runnable even though the submitted suite fails (3/3 API/commands). Core architecture remains 6/8 due conditional writer commit authority. No per-case result, score or source was changed in this reconciliation. This is a task-specific structured AI assessment, not external human expert review.

| Category | Score | Max |
|---|---:|---:|
| Design | 25 | 30 |
| Correctness | 32 | 35 |
| Code quality | 10 | 15 |
| Tests | 14 | 15 |
| Documentation | 4 | 5 |
| **Total** | **85** | **100** |

| Subcriterion | Points | Evidence/limitation |
|---|---:|---|
| Core architecture/state/commit | 6/8 | Real generic role interfaces, direct seek, state and repository SPI, yet cooperative writer rather than engine-owned commit. |
| Persistence/transaction/retry/idempotency | 6/8 | Broad explicit future schema/UoW, idempotency and retry/skip, but vague recovery of unknown commit outcome and no detailed fencing/revision validation. |
| Scheduling/concurrency/observability/resources | 7/7 | Explicit operating stages, bounded-worker/backpressure/listeners/timeouts/resource guidance. |
| Compatibility/extension/roadmap | 6/7 | M1-M6 exit criteria and migration boundary; package-private record construction/mutation constrains externally implemented repository SPI. |
| Build/demo | 5/5 | Actual exact javac and restart demo pass. |
| Reusable roles/sequential/chunks | 7/7 | Actual independent transform/chunks/ordered steps and model-authored tests. |
| State/checkpoint commit | 7/8 | Cumulative state and prior seed confirmed; output and metadata still separate commit operations. |
| Rollback/resume | 9/10 | Actual prior output/checkpoint preserved under compliant adapters; processor, writer, reader failures and completed-step skip verified. No engine-owned output staging contract for arbitrary writer. |
| Stable identity/empty/config | 4/5 | Actual ordinary punctuation/instance/config/empty cases pass; composite delimiter static limitation. |
| Idiomatic safe Java/errors | 3/5 | Actual compile, clear errors, typed public interfaces; raw unchecked launcher generics and optional processor can permit incompatible I/O types. |
| Cohesion/extension/readability | 4/5 | Clear modules, builders and role/repository interfaces, but real external repository implementation is awkward. |
| Invariants, ownership, failure isolation, bounds | 3/5 | Limited per-chunk buffer and direct resume; retained sink/history, unchecked counters, failed reader-open bypasses close, live records/separate commit. |
| Normal/chunks/state tests | 4/4 | Actual passes with outputs, state, counts and multiple chunk sizes. |
| Rollback/restart tests | 5/6 | Substantive actual failure/restart tests plus independent nine; one original skipping-case contradictory assertion interrupts verification. |
| Multi-step/invalid/edge tests | 5/5 | Actual broad sequential/config/empty/identity/filtering tests passed; common nine confirms contracts. |
| Documentation API/commands | 3/3 | Clear documented usage and exact runnable compile/test/demo. |
| Honest limits/assumptions | 1/2 | Honest in-memory/adapter limits but prematurely claims all exit criteria, overstates close and ambiguous-commit bounds. |

## Static design observations (not newly executed failure cases)

- Important improvement over Rust attempts: direct reader open at checkpoint; new execution seeds all previously committed counts **before** read; repeated attempts do not exhibit the G3 zeroed-checkpoint defect. Completed step creates skipped record with copied totals. Definition version/order/chunk compatibility is still not pinned; documentation assumes same job definition and input snapshot.
- `JobLauncher.java:187–204`: calls writer, then advances state, then repository update. A failed cooperative writer before append is safe; a writer that mutates sink then throws cannot be rolled back by the engine (documented). With an external JobRepository, an update failure after writer success is another ambiguous outcome, not only JVM death (static design concern). M1 is not a multi-resource transaction, even with synchronized repository methods.
- `InMemoryListWriter.java:22–31`: stages and validates a chunk before append, but writer owns the sink; tests typically inject error before applying actual output. Unlike Sol Rust, engine does not own an output staging capability. It is not the test result of a partial-write recovery failure.
- `InMemoryJobRepository.java:40,106`: canonical parameters use a good length-prefixed sorted encoding, but compound key concatenates job name and NUL delimiter. Validation allows embedded NUL in a name and parameter content, so compound identity injectivity is not guaranteed over all accepted strings. The canonical newline/equal punctuation scenario **did pass**; this deeper finding is static only.
- `JobLauncher.java:128–133` returns after reader.open throws before entering the finally that closes the reader at 177–183. This conflicts with DESIGN.md “close always attempted,” and may leave a partly acquired resource. No common scenario demonstrated this path; identify as static limitation.
- Public `JobRepository` SPI and modular definitions are better than concrete repository coupling in prior Rust attempts, but `JobInstance`, `JobExecution`, `StepExecution` constructors and mutators are package-private, limiting implementations in their own packages. Raw types and unchecked suppression trade away compile-time generic identity guarantees. Owner-held writer list and execution history accumulate; counters unchecked. Docs only require M1 sequential single-threaded.
- Strong: explicit job/step status, typed exception/failure reason, stable sorted parameter map, invalid config checks, timestamps, read/output/commit counts, reusable immutable definitions with stateful adapters, seekable snapshot reader, real authored harness that exits nonzero. Future architecture distinctly includes persistence, same-store transactional adaptation, retries, skipping, idempotency, partitioning, scheduling, observability, resource management, migration.

## Generation metrics (only the observed complete Java GGUF response)

| Metric | Java GGUF |
|---|---:|
| Start / end KST | 20:23:16.008 / 20:46:05.702 |
| Client monotonic elapsed | 1,369.686733 s (22m49.687s) |
| First response header | 31.739060 s |
| First observed stream delta | 35.462720 s |
| First observed visible-answer delta | 862.688750 s |
| Provider TTFT / first-visible label | 3.72 / 3.72 s |
| Provider model load | 31.73 s |
| Prompt / completion / total tokens | 711 / 51,998 / 52,709 |
| Reasoning count (completion subset) | 28,736 |
| Cached prompt tokens | 0 |
| Provider prompt eval / generation | 3.72 / 1,334.18 s |
| Provider prompt / generation tok/s | 190.93 / 38.97 |
| HTTP / finish / SSE / parse | 200 / stop / DONE / 0 errors |

Provider first-token labels and actual client-visible-answer delta have differing definitions. Do not infer isolated reasoning time; provider token counts include reasoning count as subset only. No hidden reasoning contents or raw streams are part of the evidence. Load/cache conditions and timing noise make this observational telemetry, not a controlled language comparison.

| Project artifacts | Files | Bytes | Physical lines |
|---|---:|---:|---:|
| All | 20 | 107,611 | 2,603 |
| Java source incl tests/demo | 19 | 82,883 | 2,069 |
| Framework src | 17 | 39,299 | 1,226 |
| DESIGN.md | 1 | 24,728 | 534 |
| Tests | 1 | 38,860 | 754 |
| Example | 1 | 4,724 | 89 |

Prior Rust GGUF three completed trials scored 60,64,56 (mean 60, each compile-blocked, M1 0/3). Here Java 85, compile pass, original 13/14 submitted tests, independent 9/9, demo pass, exact M1 failure. This is substantially stronger **observable evidence** for the Java submission, not proof that the model generally understands Java better or has a higher Java success probability. Prior Rust Sol S1=97, M1 PASS, 8/8 own +9/9 independent demo; Java Sol is assessed separately in the companion public report. Do not infer Java Sol generation speed or cost from Rust. Retain the raw comparative language labels and asymmetric sample sizes.

## Evidence status

This public evaluation report is an editorial derivative; scores, sample scope, technical observations, and measured receipts are unchanged. Submitted source files and independent fixtures are preserved byte-for-byte. The evidence package includes the task prompt, rubric and public scenario contract, not the original transport record or operational protocol. The model-submitted Java source contains no explicit source license designation; publication as evaluation evidence does not grant a new license or permission for reuse.
