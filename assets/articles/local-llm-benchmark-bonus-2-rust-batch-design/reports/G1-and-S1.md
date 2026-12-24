# Rust Batch Framework Design & Implementation — Bonus 2 Evaluation
## Results (2026-12-24 KST)

One frozen, no-tools, blank-project task. Design a practical Rust alternative to Spring Batch; deliver a roadmap, but implement only M1 using stable Rust and the standard library. The evaluation is of these exact submitted artifacts, not a general model ranking.

**GPT-6.2 Sol (high): 97/100, M1 PASS.** Unmodified exact preserved submission built successfully. 8/8 submitted tests and 9/9 independently developed tests passed. The restart demo showed the failed chunk's staged output was discarded and restart produced each committed record once.

**Muse Glimmer 1.5 30B INT4-Q4_K (GGUF, xhigh): 60/100, M1 FAIL.** The visible answer arrived normally and was fully preserved; the shipped Rust library does not compile. All three build invocations failed with two deterministic source errors, before any submitted or evaluator test was executed. Partial static/design credit is not runtime correctness. No model output was repaired or regenerated.

| Result | Glimmer GGUF | GPT-6.2 Sol |
|---|---:|---:|
| Architecture/design (30) | 24 | 29 |
| Correctness (35) | 17 | 35 |
| Code quality (15) | 8 | 14 |
| Tests (15) | 8 | 14 |
| Documentation (5) | 3 | 5 |
| **Total** | **60** | **97** |
| Exact-source M1 gate | FAIL — compiler | PASS |
| Submitted executable tests | 0 executed / 17 declared | 8/8 pass |
| Independent fixture | 0 executed / 9 declared | 9/9 pass |
| Restart demonstration | build blocked | pass |
| Dependency-free | yes | yes |
| Static execution-safety review | ACCEPT, bounded offline test only | ACCEPT, bounded offline test only |

A separate AI evaluation pass independently applied the predeclared RUBRIC.md. Its provisional 60 and 97 scores aligned with the actual evidence after execution. This is structured AI-assisted in-house evaluation, not review by independent human experts. GGUF gets partial credit for substantive intended implementation/test structure, not inferred pass counts. This is a task-specific rubric score; it is not interchangeable with LiveCodeBench or published leaderboard scores and not proof of general relative model capability.

## Frozen submission provenance / generation metrics

The prompt SHA-256 is bfad7f50cb339fe3794b51cc5ff0578afb1fd26809e77004ea674b8f6bb3493d (2259 bytes). The GGUF visible answer is 71,259 bytes, SHA-256 c89c3ade9e11225c5f35ab1b7cbb01bf08112a7df0fa7de8acb28993e9b27472. The runner's visible answer stream counter was 71,127 bytes; the stored artifact size and stream counter differ by 132 bytes; neither is substituted for the other. Five distinct fenced blocks were extracted as complete bytes, leaving all originals untouched. Sol's five files were preserved from the visible one-shot transcript, not certified raw-message export; all seven supplied checksums in its original provenance record were rechecked successfully. No hidden reasoning text is evaluated or distributed.

| Generation metric | Glimmer (successful retry3) | Sol |
|---|---:|---:|
| Requested reasoning effort | xhigh | high |
| Prompt tokens (provider) | 570 | unavailable |
| Completion tokens (provider) | 39,723 | unavailable |
| Reasoning tokens (provider count only; subset of completion) | 23,335 | unavailable |
| Total tokens | 40,293 | unavailable |
| Start, KST | 2026-12-24 16:58:33.592 | unavailable |
| End, KST | 2026-12-24 17:16:02.995 | unavailable |
| Client monotonic elapsed | 1,049.396530 s (17m29.397s) | unavailable |
| HTTP headers observed | 0.0104525 s | unavailable |
| First observed streaming delta | 3.364764 s | unavailable |
| First observed visible-answer delta | 698.190649 s (11m38.191s) | unavailable |
| Provider-labelled TTFT / time_to_first_visible_token | 3.35 s | unavailable |
| Prompt eval | 3.35 s | unavailable |
| Generation duration | 1,045.99 s | unavailable |
| Prompt tok/s | 170.05 | unavailable |
| Generation tok/s | 37.98 | unavailable |
| HTTP / finish / SSE / parse | 200 / stop / DONE / 0 errors | transcript-derived completion |
| Model ID returned | Muse-Glimmer-1.5-30B-INT4-Q4_K | contestant specified GPT-6.2 Sol high |

Provider-labelled first-visible-token timing differs sharply from the directly observed first answer delta; report both without conflating them. Token throughput includes reported reasoning tokens, not only final answer content. No inference-speed comparison can be made to Sol without equivalent telemetry. Warm/preloaded local model and other concurrent machine activity make these observational timing numbers, not a controlled throughput benchmark. Prior interrupted GGUF attempts were technical/user-stop observations rather than model errors and are excluded from successful-run performance statistics.

### Artifact size

Physical lines, including blanks/comments. Bytes are encoded file bytes, not tokens.

| Submitted material | GGUF | Sol |
|---|---:|---:|
| 5 complete files | 71,123 bytes / 2,121 lines | 36,956 bytes / 983 lines |
| All Rust source | 50,542 bytes / 1,656 lines | 27,706 bytes / 829 lines |
| Main library | 21,932 bytes / 710 lines | 14,828 bytes / 500 lines |
| Tests | 25,054 bytes / 841 lines | 11,016 bytes / 281 lines |
| Design document | 20,278 bytes / 454 lines | 9,160 bytes / 147 lines |
| Example | 3,556 bytes / 105 lines | 1,862 bytes / 48 lines |
| Manifest | 303 bytes / 11 lines | 90 bytes / 7 lines |

Longer output is not evidence of better design; compact program correctness and meaningful tests count more. The GGUF test inventory is broader in declared test functions (17 vs 8), but does not execute. Sol's tests include multiple assertions and cases per test.

## Actual validation protocol and results

- Independent static safety audit read every executable source and manifest before compilation for both models. Dependency-free, finite small in-memory fixtures; no unsafe actions, network, subprocess, build script, arbitrary FS or external system operations. ACCEPT for bounded normal offline testing only.
- Mac ARM64, macOS 27.0.1, stable rustc 1.100.1 (20ddd0171 2026-11-25), Cargo 1.100.1 (3acc79c0c 2026-11-05). Exact preserved files copied to evaluator-owned disposable directories. Sanitized environment, separate temporary HOME/CARGO_HOME, CARGO_NET_OFFLINE=true, Cargo build jobs 2, 120s per invocation. No global config, no network, no external dependencies, no user repository edits. Removed disposable build directories only after collecting receipts.
- Commands: `cargo test --offline`, `cargo run --offline --example restart_demo`, then clean copy with independent evaluator file added and `cargo test --offline --test evaluator_shared`. Original source was never modified. Raw local receipts retained; distributable-copy logs normalize machine-specific paths.

| Actual command | GGUF exit / wall | Sol exit / wall |
|---|---:|---:|
| Original tests | 101 / 0.192 s (compiler errors) | 0 / 1.698 s (8 pass) |
| Restart demo | 101 / 0.105 s (compiler errors) | 0 / 0.260 s (pass) |
| Independent shared tests | 101 / 0.187 s (compiler errors) | 0 / 0.879 s (9 pass) |

These evaluation timings include compiler/launch overhead on separate scratch copies; not inference/speed comparisons or runtime performance rankings.

### Concrete compiler diagnostics (GGUF)
- `src/lib.rs:336`: E0207: unconstrained `T` in `impl<T: Clone> ItemProcessor for IdentityProcessor`; generic type appears only as associated types, not constrained by impl trait or self type.
- `src/lib.rs:697`: E0596: mutable access to `self.steps` within `Job::run(self, ...)` whose owned receiver is not declared mutable (`src/lib.rs:683`).
- All three commands reproduced both diagnostics. No runnable result, no executed tests, no compilation waiver, no inferred runtime result.

### Sol restart demo's exact observable semantic result
```
First attempt: step double failed: Write: injected failure after staging
After failure: checkpoint=2, committed=[2, 4]
Completed on attempt 2: checkpoint=5, committed=[2, 4, 6, 8, 10]
```

### Independent shared contract fixture

All nine evaluator-authored cases run successfully on Sol and are blocked at the GGUF library compilation step. The independent tests use each documented API fairly (a compliant chunk-atomic writer for GGUF; staged writer for Sol, no-op or explicit rejection of rerun both acceptable). No hidden code repair.

1. Normal transformation, exact and partial final chunks (two sizes).
2. Empty input, no committed output or chunk.
3. Invalid positive size/names, duplicate step, empty job.
4. Ordered multi-step execution, failed second chunk, checkpoint stays at committed prefix, restart avoids replaying completed step.
5. Failure in first chunk leaves zero checkpoint/output.
6. Reader failure after completed chunk, recover from same snapshot.
7. Fully filtered chunk advances *input* checkpoint correctly.
8. Distinct instances and completed-instance idempotence/rejection.
9. Punctuation-bearing valid identifiers remain structurally distinct.

## Design and code comparison

### Glimmer: strong thorough narrative; M1 implementation falls short

Positive:
- Three traits with associated types, generic reader/processor/writer pipeline with type-erased executable step support heterogeneous item types. Detailed API/error/repository roles; job history, explicit state, cumulative step checkpoints, committed counts. Clear scope/stages and extensive test designs incl exact boundary, filtering, writer/reader/processor failures and shorter-than-checkpoint resume.
- Six-stage roadmap covers persistent metadata, transactional adapters, retry/skip, destination idempotency, partitioning/concurrency, scheduling, telemetry, resource bounds, compatibility and recovery tradeoffs. Explicitly disclaims process-death durability, cross-thread execution, and external writer atomicity.

Material differences/limitations (static findings, not measured runtime):
- Compiler errors above reject exact M1. Mere conceptual code and checked M1 checklist do not establish implementation success.
- `ItemWriter::write` at lib:100–107 promises whole-chunk or no commit but framework cannot enforce or stage engine-owned output. `execute` buffers processing, invokes writer, then updates checkpoint, so the model's failure writer tests fail *before* real output and demonstrate a cooperative adapter contract, not rollback of staged partial output. The design itself honestly notes this boundary. A durable adapter and repository must share a unit of work, rather than treating writer success followed by separate metadata update as atomic.
- `instance_key` lib:410–418 joins unescaped strings with newline and equals. Distinct valid identifiers/parameter sets can collide under concatenation. The independent punctuation case expresses a benign identity invariant; runtime blocked, so this is static analysis only. `JobBuilder::build` validates blank/duplicate values but doesn't escape separators. Resume does not pin step definition revision; docs leave that to later migration design.
- Restart re-reads and discards the committed input prefix in a fresh reader (lib:219 onwards). This avoids reprocessing/writing committed chunks, but requires stable complete input and imposes O(checkpoint) reader cost. Stronger indexed/seeking adapters are roadmap only.
- `Job::run` consumes the job, and the standard collector's items are not accessible after job consumption absent an application-owned shared destination. Public `ExecutableStep` takes concrete `InMemoryRepository`, which complicates a later non-breaking adapter boundary. Unchecked counter updates and retained metadata are bounded only by M1 assumptions.

| Criterion | GGUF points | Basis |
|---|---:|---|
| Core architecture/state/commit (8) | 5 | Generic roles and explicit state; concrete repository and cooperative atomicity boundary. |
| Persistence/transaction/retry/idempotency (8) | 6 | Broad coverage but adapter commit/metadata ambiguity, no fencing or explicit unknown-commit protocol. |
| Scheduling/concurrency/observability/resources (7) | 7 | All required future dimensions covered; bounded/adaptor discussion. |
| Compatibility/extensions/roadmap (7) | 6 | Clear milestones; actual public boundary complicates compatible repository abstraction. |
| Build/demo (5) | 0 | Build and demo cannot run. |
| Reusable roles/sequence/chunks (7) | 5 | Static conceptual implementation present; blocked execution. |
| State/checkpoint commit (8) | 5 | Counters and buffering/preservation intent, but no executed evidence and conditional writer guarantee. |
| Rollback/resume (10) | 4 | Conditional writer rollback, reread prefix, static only. |
| Identity/empty/config (5) | 3 | Validation and edge designs, non-injective ID, no pinned definition. |
| Rust/errors (5) | 2 | Clear typed variants and safe-looking source; compiler rejects shipped generic/mutability. |
| Cohesion/extension (5) | 4 | Readable modular roles; concrete repository coupling, consuming collector. |
| Ownership/invariants/resource bounds (5) | 2 | External atomicity conditional, positional scan, unchecked counters. |
| Tests normal/chunks/state (4) | 2 | Broad intended tests, 0 executed. |
| Tests rollback/restart (6) | 3 | Substantive intended tests, cooperative writer only; 0 executed. |
| Tests multistep/invalid/edge (5) | 3 | Substantive intended tests, identity collision/definition drift untested; 0 executed. |
| Docs API/commands (3) | 2 | Clear, but commands fail on shipped code. |
| Docs limitations (2) | 1 | Honest boundaries but marks all exit criteria completed despite no runnable code. |
| **Total** | **60** | **M1 failed compile; partial static credit.** |

### Sol: shorter design and stronger executable transaction boundary

- `ChunkStep::new` collects processed values; writer receives private, engine-controlled `ChunkOutput` staging only. No writer extension callback can commit the repository output. `StepExecution::commit` reserves space and checks counter before append/checkpoint state change. This makes failure after staging a demonstrable atomic memory transaction (M1 only).
- Indexed reader resumes directly at stable input checkpoint. Uses structural `JobKey` tuple, explicit definition revision + ordered step metadata compatibility, and completed instance no-op. Honest that source mutation and callback semantics are application responsibilities. Panic unwind converted to a failure; external captures are not rolled back. Clears no completed work; verifies ordered steps, attempts, errors and output.
- Future architectural design is concise and more operationally precise: separate repository/unit-of-work ports; same-store transaction for output/checkpoint/outbox; fenced lease claims; stable effect key excluding attempt ID; ambiguous acknowledgement reconciliation; idempotency/skip audit; ordering, bounded workers, durable trigger deduplication, cancellation, telemetry redaction/cardinality, resource/backpressure/retention, explicit migration/deprecation and Spring Batch conceptual—not binary/schema—compatibility.
- M1 tradeoffs remain: job-wide output type (enum workaround documented), closure-captured roles rather than separate named reader/writer traits, all committed output in memory, attempt history partial not complete, source/callback revision honesty. Submitted tests do not directly cover reader-failure-resume and panic handling; the independent shared reader failure scenario passed. No claim actual crash survival, distributed execution, external effects rollback, or exhaustive correctness.

| Criterion | Sol points | Basis |
|---|---:|---|
| Core architecture/state/commit (8) | 7 | Engine-owned staging, explicit states; job-wide output type constraint. |
| Persistence/transaction/retry/idempotency (8) | 8 | Same-store UoW, fencing, outbox, ambiguous commit/dedup protocols. |
| Scheduling/concurrency/observability/resources (7) | 7 | Operational coverage and explicit cancellation/backpressure/retention. |
| Compatibility/extensions/roadmap (7) | 7 | Precise revision/encoding/port boundaries, explicit M1–M4 exit criteria. |
| Build/demo (5) | 5 | Actual PASS. |
| Reusable roles/sequence/chunks (7) | 7 | Actual PASS, configurable and meaningful typed callbacks. |
| State/checkpoint commit (8) | 8 | Actual state and staged commit tests. |
| Rollback/resume (10) | 10 | Actual later/first-chunk failures, staged output, no repeated completed work. |
| Identity/empty/config (5) | 5 | Actual structural identity, edge, mismatch rejection. |
| Rust/errors (5) | 5 | Typed errors, checked counters/nonzero, panic policy, compile PASS. |
| Cohesion/extension (5) | 4 | Clear private commit; homogeneous repository output and callback coupling. |
| Ownership/invariants/resource bounds (5) | 5 | Enforced engine-owned staged transaction; explicit M1 bounds. |
| Tests normal/chunks/state (4) | 4 | Executed assertions on exact and partial boundaries and filtering. |
| Tests rollback/restart (6) | 5 | Executed after-staging failure/restart, process failure and sequence; submitted tests lack direct reader-failure+resume and panic case. |
| Tests multistep/invalid/edge (5) | 5 | Executed broad assertions. |
| Docs API/commands (3) | 3 | Runnable as documented. |
| Docs limitations (2) | 2 | Explicit callback/durability/snapshot and memory boundaries. |
| **Total** | **97** | **M1 passed exact build/tests/demo.** |

## Interpretation / publication caveats

In this one-shot engineering benchmark, the local model generated the longer and broader-looking submission but has two mundane Rust compile failures and relies more heavily on caller discipline for transaction semantics. Sol's concise design separates the commit authority and durable-recovery contract nearly perfectly; the exact artifact verifies the M1 result. A no-tools evaluation deliberately gives neither model compiler feedback. This is consistent with practical code-agent deployment: a compiler/test feedback loop could matter, but that counterfactual was not evaluated and neither answer was repaired for scoring.

The two artifacts differ in preservation fidelity (raw visible GGUF runner output vs transcript-derived Sol files) and only GGUF has native generation metrics; disclose those limitations. No unsupported claim about frontier model rank, full benchmark score, or relative generation speed. This evidence package contains only visible submissions, fixed criteria, independent in-memory fixtures, aggregate usage metrics, and path-normalized execution receipts. No raw reasoning stream, private conversation, credentials, or machine-specific paths are included.
