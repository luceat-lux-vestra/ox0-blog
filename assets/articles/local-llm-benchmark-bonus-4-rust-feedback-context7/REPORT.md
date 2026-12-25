# Rust batch M1 — audited goal-achievement loops (public technical report)

## 핵심 결과

두 비교군 모두 최초 제출에서는 실패했지만, 실제 컴파일러/자체 테스트 결과를 다시 입력하는 목표 달성형 루프로 통과했다. A(컴파일/테스트 피드백만)는 4회 완전 제출·3회 수정, B(동일 피드백 + Context7)는 2회 완전 제출·1회 수정이었다. 동일 9개 독립 검증 시나리오와 재시작 예제는 두 모델 결과가 모두 종료된 뒤 각각 1회 실행해 통과했다. B가 이 단일 표본에서 더 적은 수정·토큰·시간으로 목표를 달성했지만, 서로 다른 최초 설계와 오류이며 반복 표본이 없어서 Context7의 인과적 개선율로 해석하면 안 된다.

| 최종 관측치 | A: feedback only | B: feedback + Context7 |
|---|---:|---:|
| 독립 세션 수 | 1 | 1 |
| 전체 제출 / 수정 | 4 / 3 | 2 / 1 |
| 실제 Cargo check + 자체 테스트 | PASS | PASS |
| 작성 테스트 (최초 선언 → 최종 통과) | 12 → 12/12 | 14 → 14/14 |
| 최종 재시작 예제 | PASS | PASS |
| 공통 독립 테스트 | 9/9 | 9/9 |
| 범위 내 M1 | PASS | PASS |
| 전문가 평가 (100점) | 84 | 89 |
| 목표까지 전체 시간 | 33m 54.846s | 24m 48.448s |
| 모델 요청 합산 | 30m 51.684s | 23m 15.387s |
| 입력 토큰 합계 (반복·캐시 포함) | 104,639 | 65,545 |
| 출력 토큰 합계 | 84,756 | 59,409 |
| 총 토큰 합계 | 189,395 | 124,954 |
| 제공자 reasoning 토큰 수 (내용 미보존) | 19,911 | 21,590 |
| 실제 Context7 호출 / query-docs | 0 / 0 | 2 / 1 |
| 문서 전달 UTF-8 바이트 | 0 | 5,840 |
| Context7 호출 시간 | 0 | 2.966s |

B는 A에 비해 목표까지 전체 시간 546.398초(26.85%), 모델 요청 합산 시간 456.297초(24.64%), 총 토큰 64,441개(34.02%)가 감소했다. 이 수치는 이 두 세션 관측치의 산술 차이일 뿐이며 비용 청구액, 보편적 모델 속도나 인과적 성능은 아니다.

## Protocol and exact evidence

Both independently fresh sessions received the original frozen Rust M1 design/implementation task (SHA256 bfad7f50cb339fe3794b51cc5ff0578afb1fd26809e77004ea674b8f6bb3493d) with a separately recorded treatment. The same 100-point rubric, stable Rust/Cargo 1.100.1, Mac, Muse-Glimmer-1.5-30B-INT4-Q4_K GGUF via Splash and official assistant, xhigh, 1,048,576 context and 262,144 output limit, native nonstream JSON transport and existing sampling settings were used. A had no tools; B had only allowlisted native public Rust Context7 documentation tools. Each complete submission was separately audited for exact literal source and safe bounded in-memory stdlib-only behavior before the fixed offline check/test commands. No model could read files or run its own shell; no manual source changes, prior solutions, Sol outputs, or independent-test results entered either conversation.

The evaluator used the same Mac with independently accepted exact source in fresh scratch, a clean environment, fixed offline commands and bounded owned processes. No OS-enforced network sandbox is claimed. Both sessions stopped when the actual authored suite passed, with no imposed correction-count cap; identical-source/repeated diagnostics no-progress, integrity, safety and technical stop rules were preregistered. Final demo and independent API-adapted tests were executed once each in separate exact-source scratch clones after both sessions terminated. Every source/fixture digest remained unchanged.

## Actual round progression

| Arm/submission | Actual check | Actual authored test | Observation |
|---|---|---|---|
| A1 | exit 101 | not run | E0599 ×4 for generic methods lacking reader/processor/writer trait bounds |
| A2 | exit 0 | exit 101; 0 assertions | Trait bounds corrected; E0310 example lifetime and E0282 test type inference |
| A3 | exit 0 | exit 101; 0 assertions | Example lifetime fixed; one E0282 remains |
| A4 | exit 0 | exit 0; 12/12 | Explicit types on invalid-configuration constructor calls; goal met |
| B1 | exit 0 | exit 101; 0 assertions | E0277: Step lacks Debug required by Result::unwrap_err |
| B2 | exit 0 | exit 0; 14/14 | Four manual Debug implementations; goal met |

Every nonpassing diagnostic was actual bounded normalized Cargo output (A1 3346 B, A2 1592 B, A3 716 B; B1 905 B). No handwritten fix, score, or held-out test was supplied. A1's Cargo.toml appeared twice as byte-identical 270-byte fences; both ranges are recorded and no differing copy was selected. Every correction was safety-reviewed. A's six test fixture type arguments plus two later full generic type annotations and the example lifetime bound preserved all authored assertions and inputs. A's implementation changes were restricted to the generic trait bounds. B kept every authored test/demo byte unchanged and added four standard formatter implementations.

After the actual E0277, B selected a native resolve query for Rust Debug trait manual implementation (662 delivered bytes). The native query on /rust-lang/rust requested "Debug trait manual implementation fmt::Formatter debug_struct finish_non_exhaustive" (5,178 delivered bytes). The public metrics projection records successful calls, requested topic, delivered byte counts, timing and exact hashes, plus subsequent model continuation; retrieved document text is omitted. The code added manual fmt::Debug on Step, StepBuilder, Job and JobBuilder using debug_struct, field and finish_non_exhaustive, directly consistent with the retrieved API. This establishes a realized relevant-document consultation and observable output alignment, not proof that the consultation caused the outcome.

| Native request | Finish | Wall (s) | Prompt | Completion | Total |
|---|---|---:|---:|---:|---:|
| A1 | stop | 943.499 | 833 | 33,996 | 34,829 |
| A2 | stop | 298.258 | 18,056 | 17,278 | 35,334 |
| A3 | stop | 300.607 | 34,657 | 16,851 | 51,508 |
| A4 | stop | 309.321 | 51,093 | 16,631 | 67,724 |
| B1 | stop | 1,050.376 | 1,746 | 39,446 | 41,192 |
| B2 resolve | tool_calls | 90.461 | 20,626 | 274 | 20,900 |
| B3 query | tool_calls | 6.641 | 20,903 | 148 | 21,051 |
| B4 correction | stop | 247.909 | 22,270 | 19,541 | 41,811 |

These token sums include repeated context and cached input; they are provider-reported usage, not unique tokens or billing dollars. A initial request included reported 34.03 s model loading; B started sequentially with the existing model, and load/cache conditions differ. Inference wall time is separate from doc tool time, manual safety audits and actual evaluator runtime. Per-request generation/prefill/cache/TTFT, source sizes, normalized receipts and reported usage are available in aggregate-metrics.json and the reader evidence package. Absolute timestamps and request identifiers are omitted.

## Final exact evaluation

| Evidence | A4 | B2 |
|---|---|---|
| Exact final visible SHA256 | a4770e97983aee08614b44c29b86b04d5dcb62c7329efa2f7b6023f3a1c7bc97 | 7828383c500df1f6f32e29807861f1040d1adb20cc0f93d719dbf310ecc4af5d |
| Exact final source manifest SHA256 | a92ebeedf6d125753b7ffe2d2d0debd51faa968d58831ea1e08c6e971524e451 | 202179d3bb9514fc8682115a2090f1f210250499609b0dab3473c3c80d77814b |
| Exact final source files / Rust LOC | 12 / 1,650 | 11 / 2,034 |
| Exact source bytes | 68,950 | 84,933 |
| Held-out fixture SHA256 | a7ce0fd727a30936b04de7c9af455afa5aaaed6b202e5010fb5fb62a5d5e9e25 | c5a91cce22bd2f90585bc58c648d332812817f6b996b2d5731b55e09b777de78 |
| Actual example | writer failure; checkpoint2 → 6; exit0 | processor failure at6; checkpoint3 → final10; exit0 |
| Exact authored suite | 12 run, 12 pass | 14 run, 14 pass |
| Shared independent suite | 9 run, 9 pass | 9 run, 9 pass |

Nine fixed behaviors: normal transformation/partial and exact chunks, empty input, invalid configuration, ordered multiple steps plus precommit failure in second chunk and resume, first-chunk failure, reader failure after a committed chunk and resume, completely filtered chunk, separate instances/completed instance rejection or idempotence, punctuation identity separation. Model-provided suites have different authors' fixtures and test counts; they do not represent calibrated equivalent quality. Common independent cases use matching values/event/expected outcomes and documented API adaptation. Their success is not proof of all possible inputs, deterministic-reader assumptions, arbitrary writer atomicity or production durability.

## Independent rubric, all 17 subcriteria

Frozen order: Design [architecture/API/state/commit 8, persistence/transactions/recovery/retry/idempotency 8, operational topics 7, migration/extension/roadmap 7]; Correctness [build/demo 5, reusable roles/sequential/chunks 7, states/checkpoint/commit 8, rollback/restart/skip 10, identity/empty/invalid 5]; Code [safe idiomatic/errors 5, maintenance/modularity 5, invariants/ownership/resources 5]; Tests [normal/chunks/state 4, rollback/restart 6, other contract edges 5]; Docs [API/run 3, honest assumptions/limitations 2].

| Category | Max | A points | B points |
|---|---:|---|---|
| Design | 30 | 6+6+7+6 = 25 | 7+6+7+6 = 26 |
| Correctness | 35 | 5+7+7+8+4 = 31 | 5+7+7+9+5 = 33 |
| Code | 15 | 3+4+3 = 10 | 4+4+3 = 11 |
| Tests | 15 | 4+5+5 = 14 | 4+6+5 = 15 |
| Docs | 5 | 3+1 = 4 | 3+1 = 4 |
| Total | 100 | 84 | 89 |

A's concrete in-memory repository, type-erased step plus typed roles and checkpoint flow cover core M1; public future milestones cover operations but durable crash/transaction/idempotency design remains general. The writer's all-or-nothing contract is cooperative and writer effect precedes separate checkpoint update. The default no-op reader reset can reread committed inputs if the reader fails its contract; clamping the supplied reader reset to length does not detect changed input. Job name concatenation with a delimiter and the parameter canonical string leaves a potential collision outside the frozen punctuation case; this is a static risk, not an executed failure. Counter overflow, retained metadata, missing revision/shape guard and error transition handling limit production robustness. Own tests cover meaningful normal, rollback, resume, filtering and completed-step skip; the independent suite corroborates reader failure resume. The API/run instructions and limitation note are clear but absolute identity/restart claims exceed documented assumptions.

B's fresh factories and explicit checkpoint mismatch handling plus length-prefixed job-name encoding are a stronger foundation; previous Completed/Skipped step state is carried into attempts. It still uses a concrete repository with public mutation APIs, unchecked counters, missing job revision/shape guard, unbounded retained metadata and deterministic prefix discard O(n) on restart. Writer/checkpoint atomicity is cooperative and split, not a general transaction. Own 14/14 tests include multiple failures/restart and read failure resume, with no tests changed during feedback. Generalized durable recovery remains future roadmap. The example's introductory comment inaccurately says value6 fails in the third chunk after six commits, while actual chunk size3 fails during the second chunk with three committed inputs; the example executes correctly, so this is documentation precision, not an executed correctness failure. Manual Debug implementations are safe metadata formatting only.

## Context from earlier exact same-task experiments

| Condition | n | Individual rubric scores | M1 pass | Actual doc use |
|---|---:|---|---:|---|
| Original GGUF, no tools/feedback | 3 | 60,64,56 | 0/3 | 0/3 |
| Context7 offered, no compiler feedback | 3 | 60,75,64 | 0/3 | 0/3 |
| Context7 required before final, no compiler feedback | 1 | 61 | 0/1 | 1/1; 3 successful calls, 11,841 delivered bytes |
| A actual compiler/test feedback | 1 | 84 | 1/1 | no tools |
| B real Context7 after actual diagnostic + feedback | 1 | 89 | 1/1 | 1/1; 2 successful calls, 5,840 bytes |
| Prior Sol High one-shot reference | 1 | 97 | 1/1 | no docs/feedback |

The earlier offered-only trials never called the tool; they are not evidence about actual retrieval. The library compiled, its demo ran, and 9 shared tests passed on optional trial G2, but none of its 12 authored tests executed because of a compile error. The other two libraries did not compile. Required retrieval was observed (two nonempty query-docs before final) yet the submitted library failed actual E0310; 15 authored and nine shared tests were blocked, not assertion failures. The one-shot baseline was streaming whereas the offered/required/feedback runs used nonstreamed transport. The prior Sol score is context only, not a participant in the new goal-loop comparison. No best-of resampling or cherry-picking was performed; actual subsequent correction requests were explicitly allowed within one session per arm.

## Interpretation and rights

The robust observation is that actual compiler/test feedback allowed each observed GGUF session to repair real type/lifetime errors and pass both its own and the fixed independent suites. B took one correction and consulted relevant documentation; A took three without documentation. They started with different designs, different failure modes, different author suites and different sampling/cache/load history. With n=1 each, neither the score difference nor timing/token differences establish a causal Context7 effect or extrapolated frontier equivalence. More randomized matched trials would be needed. The results support practical agent workflows where actual tests and relevant documentation can be paired, not claims that a tool alone solves programming errors.

The generated source manifests declare MIT OR Apache-2.0; no separate license files were supplied. The 23 final submitted source/design files and two independent fixtures are displayed byte-for-byte for reader assessment. No new license is granted; independently verify applicable rights before reuse. Retrieved documentation text, credentials, raw reasoning content, answer transcripts and private operational records are excluded. Numeric reasoning-token usage is retained as a metric only.
