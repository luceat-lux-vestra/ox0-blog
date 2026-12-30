# 로컬 LLM 벤치마크 번외편 3: Rust에서 Java로 바꾸면 배치 프레임워크 설계·구현 결과가 달라질까?

**관련 벤치마크**

- [Hard10 데스매치: 어려운 코딩 문제 10개](/muse-glimmer-1-5-sol-hard-coding-deathmatch/): 이 실험의 원본 엄격 채점에서 Glimmer GGUF는 6/10, Sol은 7/10을 기록했다. Sol의 7개 통과에는 작업자가 자체 테스트 수행을 보고한 ARC192 E가 포함된다. 나머지 네이티브 작업자의 도구 미사용 여부도 모두 확인된 것은 아니어서 무도구 통제 비교로 볼 수 없다.
- [번외편 2: Rust 배치 프레임워크 설계·M1 구현](/local-llm-benchmark-bonus-2-rust-batch-design/): Glimmer GGUF의 완결 답안 3개 모두 컴파일에 실패했고, Sol의 첫 답안은 M1을 통과했다.
- [번외편 4: 실제 컴파일·테스트 피드백과 Context7](/local-llm-benchmark-bonus-4-rust-feedback-context7/): 피드백 조건 A는 84점, 피드백과 Context7 조건 B는 89점을 기록했고, 모두 M1과 독립 공통 검증 9/9를 통과했다. 조건별 한 번의 관측이다.
- [번외편 5: 실제 Arkst 기능 구현과 독립 검증](/local-llm-benchmark-bonus-5-arkst-contract-feedback/): 같은 Arkst 과제에서 Glimmer GGUF는 22/24(91.67점), Sol High는 24/24(100점)를 기록했다. 각 모델의 작업 조건은 동일하지 않다.
- [번외편 6: 같은 Arkst 과제에서 도구 활용 강화](/local-llm-benchmark-bonus-6-arkst-tool-evidence/): 도구 활용을 강화한 반복 실험의 Glimmer GGUF는 23/24(95.83점)를 기록했다. 기존 Sol High 기준은 24/24이며, 도구 효과를 단독으로 분리한 결과는 아니다.

과제 및 실행·평가 조건이 모두 동일한 비교가 아니므로 하나의 종합 순위로 합치지 않는다.

이전 번외편에서는 두 모델에게 Spring Batch를 대체할 Rust 배치 프레임워크의 설계와 첫 번째 마일스톤(M1) 구현을 맡겼다. Muse Glimmer GGUF의 완결된 Rust 응답 세 개는 모두 컴파일에 실패했고, Sol의 첫 응답은 M1을 통과했다. 이번에는 기능 범위와 평가 기준을 유지하고 구현 언어를 Java 25로 바꿨다. 로컬 모델의 설계 능력과 언어별 구현 정확성이 같은 방향으로 움직이는지 궁금했다.

결과는 흥미롭다. **Muse Glimmer는 60점에서 85점, Sol은 97점에서 98점으로 바뀌었다. Java 결과에서는 두 모델 모두 컴파일, 재시작 예제, 독립 공통 검증 9개를 통과했다. 하지만 Glimmer의 자체 제출 테스트 하나가 실패해 M1 최종 판정은 여전히 FAIL이다.** 모델 전체의 지능 순위가 아니라 동일한 요구사항 계열에서 확인한 구체적인 제출물의 결과다.

![Rust와 Java의 첫 완결 답안 점수: GGUF 60에서 85, Sol 97에서 98.](../../assets/articles/local-llm-benchmark-bonus-3-java-batch-design/cross-language-scores.png)

*그림 1. 두 언어의 첫 완결 응답만 직접 비교했다. Rust GGUF 반복 실험 세 개의 평균은 별도로 표시했다.*

## 1. 실험 설계: 언어를 바꾸되 목표는 유지

요구사항은 재사용 가능한 Job과 Step, 순차 실행, 양의 청크 크기, Reader/Processor/Writer, 인메모리 실행 저장소와 명시적인 상태, 체크포인트 및 실패 후 재시작이다. 실패한 청크는 부분 출력도 체크포인트 진전도 남기면 안 되고, 이미 커밋된 청크와 완료된 Step은 재실행하지 않아야 한다. 빈 입력, 안정적인 실행 인스턴스 식별자, 잘못된 설정도 처리해야 한다.

전체 시스템 설계에는 영속 메타데이터, 실제 트랜잭션 어댑터, retry/skip, 멱등성, 파티셔닝, 스케줄링, 관측성, 자원·마이그레이션 정책을 포함하지만 구현은 M1으로 제한했다. Java 25 표준 라이브러리만 허용했고, 외부 구현 참조, 빌드 도구, 네트워크 및 실행 도구 사용은 허용하지 않았다.

- 모델: Muse-Glimmer-1.5-30B-INT4-Q4_K GGUF xhigh, GPT-6.2 Sol high (모델 ID `gpt-6.2-sol`).
- Java 공통 문제 2,902바이트, SHA256 `d806299ec58b28b2796a930667a1441212584a0d9354ac820cc4e4770d69774e`. 사전 고정한 100점 평가 기준과 9개 공통 동작 시나리오 계약은 Rust 실험과 같다. 단, 동일한 테스트 코드가 아니라 각 모델의 API에 맞춘 어댑터를 사용했다.
- Java 각 모델은 완결된 응답 한 번만 채점했다. 컴파일 오류나 테스트 실패를 모델에 알려 재제출시키거나, 평가자가 원본을 수정하지 않았다. 두 모델 모두 외부 정보나 검증 결과 없이 생성한 최종 가시 응답의 파일만 평가했다.
- 로컬 API 원본 응답과 Sol의 가시 텍스트 전사는 출처가 다르다. Sol의 제공사 원시 응답/토큰/추론 시간은 확보하지 않았다. 검증 전 원본 SHA256을 고정하고 독립적으로 실행 안전성과 API별 평가 어댑터의 시나리오 일치 여부를 검토했다.
- Temurin JDK 25.0.4+7, `javac --release 25 -proc:none`, `java -ea`로 원본과 별도 공통 fixture를 검증했다. 평가용 격리 임시 디렉터리, 메모리 상한 및 명령당 120초 제한을 사용했다. 이는 모델 생성 시간 제한이나 OS 수준 네트워크 샌드박스라는 의미가 아니다.

## 2. 실행 성공과 M1 성공은 다르다

| 제출물 | 컴파일 | 모델 자체 테스트 | 재시작 예제 | 독립 공통 사례 | M1 |
|---|---|---|---|---|---|
| Rust GGUF G1/G2/G3 | 0/3 | BLOCKED | BLOCKED | BLOCKED | 0/3 |
| Rust Sol S1 | PASS | 8/8 | PASS | 9/9 | PASS |
| Java GGUF J1 | PASS | 13/14, exit 1 | PASS | 9/9 | **FAIL** |
| Java Sol J1 | PASS | PASS, 직접 호출한 5개 그룹 | PASS | 9/9 | **PASS** |

![원본 컴파일, 자체 테스트, 재시작 예제, 독립 공통 검증, M1 결과. Rust GGUF는 테스트가 실행되지 않았다.](../../assets/articles/local-llm-benchmark-bonus-3-java-batch-design/execution-evidence.png)

*그림 2. BLOCKED는 실패와 다르다. Java Sol의 5개 그룹은 여러 하위 사례와 단언을 포함하고, GGUF의 출력된 14개 개별 사례와 단순 개수 비교가 불가능하다.*

GGUF의 실패한 자체 테스트는 `tests/BatchTests.java:486`에서 6개 입력을 크기 2로 처리한 Step의 커밋 횟수가 6이라고 단언한다. 실제 값은 3이며 바로 다음 487행은 동일한 값이 3이라고 단언한다. 앞선 잘못된 단언에서 중단해 후속 단언이 실행되지 않았다. 이는 실제 제출 테스트의 모순이며, 엔진이 완료된 Step을 재실행했다는 관측은 아니다. 독립 시나리오 4가 Step 순서, 실패한 청크의 출력·체크포인트, 재시작 후 완료 Step 생략을 확인해 통과했다. 원본 테스트가 실제로 exit 1이므로 수정 없이 M1 FAIL을 유지했다.

Sol의 자체 테스트는 assertion이 활성화된 상태에서 다섯 그룹 모두 정상 반환했다. 실패 청크 준비 중 일부 행을 staging한 후 예외를 던져 저장소의 이전 상태를 확인하고, 재시작은 기존 체크포인트에서만 진행했다. 원본 예제는 정확히 다음 결과를 남겼다.

```text
Attempt 1 failed: checkpoint 2, committed [row=10, row=20]
Attempt 2 completed: checkpoint 5, committed [row=10, row=20, row=30, row=40, row=50]
```

**두 Java 제출물의 독립 공통 사례는 모두 9/9였다.** 정상·정확한 청크 배수·부분 청크, 빈 입력, 잘못된 설정, 순차 다중 Step의 실패/재개, 첫 청크 실패, Reader 실패 후 재개, 출력 0개인 청크, 실행 인스턴스 분리 및 완료 후 재호출, 구분 문자를 포함한 식별자 분리를 검증했다. Sol의 공개 API는 커밋 횟수 필드를 제공하지 않아 writer 호출 오프셋·크기와 저장소에 기록된 체크포인트/출력을 함께 확인했다. 완전 필터링은 GGUF의 null-returning processor와 달리 Sol의 Writer.prepare가 허용하는 0행 staging으로 구현해 동일한 입력·출력·체크포인트를 검증했다. 실제 없는 API를 가정하지 않았다.

## 3. 코드보다 중요한 트랜잭션 경계

| 평가 항목 | 배점 | GGUF Java | Sol Java |
|---|---:|---:|---:|
| 설계 | 30 | 25 | 29 |
| 정확성 | 35 | 32 | 35 |
| 코드 품질 | 15 | 10 | 14 |
| 테스트 | 15 | 14 | 15 |
| 문서 | 5 | 4 | 5 |
| **합계** | **100** | **85** | **98** |

![Java 평가 항목별 실제 점수: GGUF와 Sol의 설계, 정확성, 코드, 테스트, 문서.](../../assets/articles/local-llm-benchmark-bonus-3-java-batch-design/java-rubric-breakdown.png)

*그림 3. 항목별 배점 대비 획득 점수를 표시했다. 사전 정의 rubric의 두 독립 AI 평가 패스를 실제 결과로 정합한 점수이며, 외부 전문가가 측정한 표준 지능 점수가 아니다.*

Glimmer는 Java에서 상당히 실용적인 구조를 구현했다. 읽기 위치 복원, 누적 실행 카운터, 완료된 Step 생략, 각 Writer 구현체가 청크 쓰기를 원자적으로 처리해야 한다는 계약(엔진 자체의 원자성 보장은 아님), 별도 실행 저장소 SPI, Reader lifecycle을 갖췄다. 총 20개 파일(107,611바이트/2,603줄) 중 Java 소스 19개(82,883바이트/2,069줄)이며, 프레임워크 코어는 17개 파일이다. 상세한 운영 로드맵도 장점이다.

다만 Writer가 자신의 청크 저장을 완료한 뒤 엔진이 저장소의 체크포인트를 갱신하는 구조다. 두 연산 사이의 모호한 실패는 M1 저장소가 직접 해결하지 못한다. 별도 저장소 구현의 접근 경계, raw generic bridge 및 nullable 선택적 processor, 복합 문자열 식별자의 구분자 문제(정상 구두점 테스트는 PASS), 실패한 Reader.open에서 close를 보장하지 못하는 문제는 정적 검토 한계다. 실제로 독립 공통 사례가 실패했다는 뜻은 아니다.

Sol은 Reader/Processor/Writer의 준비 책임과 출력의 게시 책임을 분리했다. `Writer.prepare`는 행 목록을 준비하고 엔진이 이를 방어적으로 복사한다. `InMemoryRepository.commit`은 활성 attempt와 이전 offset을 검증하고 **출력 segment와 다음 offset을 하나의 불변 상태로 교체**한다. Job 이름과 immutable parameter map으로 구성한 구조적 키, revision/Step 순서/청크 크기 검증, checked counter, 과거 실패 snapshot의 불변성을 갖췄다. M2에서는 같은 리소스 JDBC 트랜잭션과 durable commit receipt, lease fencing을, M3에서는 retry/skip budget과 outbox/안정적 효과 ID를 제안한다. 총 5개 파일(38,887바이트/843줄), Java 4개(29,533바이트/693줄), 프레임워크 코어 2개 파일이다.

Sol의 확장성도 완성형은 아니다. 구체적인 인메모리 저장소에 의존하며 String 행 출력만 처리하고, 출력 segment가 메모리에 누적되어 조회 시 전체 결과를 펼친다. 외부 부작용은 롤백할 수 없고 콜백과 입력 스냅샷이 안정적이어야 한다. 두 제출물 모두 **같은 살아 있는 프로세스의 동일한 저장소에 한정된 M1**이다. 실제 DB, 프로세스 종료 복구, 대용량 처리, 운영 스케줄러나 분산 exactly-once를 구현·검증하지 않았다.

## 4. Rust 반복 실험과 Java 단일 실험의 비교

| 제출 | 설계/정확성/코드/테스트/문서 | 총점 | 컴파일/M1 |
|---|---|---:|---|
| Rust GGUF G1 (첫 완결) | 24/17/8/8/3 | 60 | FAIL/FAIL |
| Rust GGUF G2 | 25/19/9/8/3 | 64 | FAIL/FAIL |
| Rust GGUF G3 | 24/15/7/7/3 | 56 | FAIL/FAIL |
| Rust Sol S1 | 29/35/14/14/5 | 97 | PASS/PASS |
| Java GGUF J1 | 25/32/10/14/4 | 85 | PASS/FAIL |
| Java Sol J1 | 29/35/14/15/5 | 98 | PASS/PASS |

Rust GGUF 반복 표본 n=3: 평균 60, 중앙값 60, 최솟값 56, 최댓값 64, 범위 8, 표본 표준편차 4, 표본 분산 16. 17개, 18개+doctest 1개, 16개의 모델 작성 테스트가 각각 선언됐지만 전부 컴파일 오류로 실행되지 않았다. 오류는 G1 E0207/E0596, G2 E0308, G3 E0392 두 건/E0615였다. 첫 완결 응답만 맞춰 보면 GGUF +25점, Sol +1점이다. 최고점 선택으로 비교하지 않았다.

Java에서 Glimmer의 정확성 점수가 17→32로 높아진 까닭은 실제 컴파일과 동작 검증을 거쳤기 때문이다. 언어 친숙도나 Java의 구현 난이도가 영향을 주었을 가능성은 있지만 원인을 확정할 수 없다. Java는 Rust 결과를 본 뒤 선택한 별도 실험이며 언어 특화 프롬프트, 타입 시스템, 표준 라이브러리, 평가 어댑터도 달라졌다. Java 각 모델 n=1, Rust Sol n=1이다. 학습 데이터 분포, 통계적 언어 우위, 모델 전체의 승률을 이 실험으로 추정하지 않는다.

## 5. 측정 메트릭 보충

| 완결 GGUF 요청 | 요청 경과(s) | 최초 가시 답안(s) | prompt | completion | 합계 | reasoning 수(부분집합) | cache | 보고된 생성 tok/s |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Rust G1 | 1,049.397 | 698.191 | 570 | 39,723 | 40,293 | 23,335 | 0 | 37.98 |
| Rust G2 | 1,511.244 | 1,004.079 | 570 | 56,370 | 56,940 | 32,708 | 0 | 38.18 |
| Rust G3 | 1,231.532 | 813.007 | 570 | 46,618 | 47,188 | 27,762 | 544 | 37.87 |
| Java J1 | 1,369.687 | 862.689 | 711 | 51,998 | 52,709 | 28,736 | 0 | 38.97 |
| Rust/Java Sol | NA | NA | NA | NA | NA | NA | NA | NA |

Java GGUF 2026-12-24 20:23:16.008~20:46:05.702 KST(22분 49.687초), response headers 31.739초, 첫 관측 stream 35.463초, 모델 로드 31.73초, 프롬프트 평가 3.72초, 생성 1,334.18초, prompt 190.93 tok/s, completion stop/완결 SSE/파싱 오류 0. 제공사 TTFT/first-visible 라벨은 3.72초로, 클라이언트가 실제 가시 답안을 처음 관측한 862.689초와 정의가 다르다. Rust G2는 로드 31.53초, G3는 570개 중 544개 prompt token 캐시로 조건이 다르다. 로컬 장비의 다른 프로세스, 메모리·캐시·로딩 상황도 경과 시간에 노이즈를 줄 수 있다. reasoning 수는 completion의 부분집합이지 추가 토큰이 아니다. 숨겨진 추론 내용은 증거 자료나 공개 글에 포함하지 않는다.

Sol의 원시 provider telemetry와 정확한 추론 시작/종료시각이 없으므로 NA다. 추론 시간이나 속도 비율을 추정하지 않는다. Sol의 실행 확인 시간은 아래와 같이 별도이며, 모델 생성 속도와 무관하다.

| Java 검증 명령(초) | GGUF | Sol |
|---|---:|---:|
| 원본 javac | 0.675 (0) | 0.720 (0) |
| 원본 BatchTests | 0.070 (1) | 0.087 (0) |
| RestartDemo | 0.049 (0) | 0.062 (0) |
| 공통 fixture javac | 0.697 (0) | 0.752 (0) |
| 공통 fixture 실행 | 0.053 (0) | 0.075 (0) |

괄호는 exit code다. 짧은 실행 시간은 확인 영수증일 뿐 프레임워크 성능 벤치마크가 아니다. Sol 공개 확인 영수증에는 평가 절차에서 별도로 생성한 작업·출력 디렉터리를 주석으로 기록했다. 원본 영수증은 그대로 보존했고 컴파일 직전 디렉터리 목록이나 파일 수는 별도로 측정하지 않았다.

## 결론과 재현 자료

이 실험에서 Java를 사용했을 때 Glimmer가 유효한 배치 엔진까지 도달했다는 사실은 의미가 있다. 그러나 실제로 원본 테스트를 통과하는 제출물과 경쟁하려면 자체 작성 테스트까지 검증하고, 실패 시 출력과 체크포인트의 트랜잭션 경계를 더 단단히 설계해야 한다. Sol의 작고 명확한 준비/커밋 경계가 더 강한 증거를 제공한다. 정답 여부만으로 구별하기 어려울 때 이런 소프트웨어 설계·실행 검증이 유용한 이유다.

[원본 설계와 소스, 독립 평가 fixture, 실행 로그, rubric, 수치 증거 아카이브](https://raw.githubusercontent.com/luceat-lux-vestra/ox0-blog/09c216219f3aaad550ef4f7ff83223eb8893852d/assets/articles/local-llm-benchmark-bonus-3-java-batch-design/batch-bench-bonus3-java-evidence.zip)와 [세부 메트릭 JSON](https://raw.githubusercontent.com/luceat-lux-vestra/ox0-blog/09c216219f3aaad550ef4f7ff83223eb8893852d/assets/articles/local-llm-benchmark-bonus-3-java-batch-design/aggregate-metrics.json)을 함께 확인할 수 있다. 공개용 증거 자료에는 원본 제출 파일 25개와 독립 fixture 2개를 바이트 단위로 그대로 담았다. 평가 보고서와 출처 정보는 공개용 요약이며 전체 원시 응답이나 운영 기록은 포함하지 않는다. 증거 ZIP의 SHA256은 `7ea7eacb095a30642e7c841158f2c654ca67a698708d0269eacbac168f7900eb`이다. 두 Java 제출물 모두 LICENSE 파일이나 명시적인 소스 라이선스 지정이 없다. 이 자료는 독자의 벤치마크 평가를 위한 공개이며, 새로운 라이선스나 재배포·재사용 권리를 부여하지 않는다. 다른 환경에서 실행하거나 재사용하기 전에는 코드의 안전성과 관련 권리를 직접 확인해야 한다.

Rust 비교의 근거는 중복 수록하지 않은 기존 [G1/S1 보고서](https://github.com/luceat-lux-vestra/ox0-blog/blob/13c1b8d00bc61b807c48ec430be2774001598781/assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/reports/G1-and-S1.md), [G2 보고서](https://github.com/luceat-lux-vestra/ox0-blog/blob/13c1b8d00bc61b807c48ec430be2774001598781/assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/reports/G2.md), [G3 보고서](https://github.com/luceat-lux-vestra/ox0-blog/blob/13c1b8d00bc61b807c48ec430be2774001598781/assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/reports/G3.md), [Rust 수치 데이터](https://github.com/luceat-lux-vestra/ox0-blog/blob/13c1b8d00bc61b807c48ec430be2774001598781/assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/aggregate-metrics.json)와 [Rust 검증 자료](https://github.com/luceat-lux-vestra/ox0-blog/blob/13c1b8d00bc61b807c48ec430be2774001598781/assets/articles/local-llm-benchmark-bonus-2-rust-batch-design/batch-bench-bonus2-repeated-trials-evidence.zip)에서 확인할 수 있다. 마지막 자료의 `independent-tests/SCENARIOS.md`는 검증 방법론을 설명하는 기록(828바이트, SHA256 `d997244453e621e7cdbefca1643985fa2afb31120516b0570609017ccc6ce115`)이다. 실제 개별 사례의 정의·입력값·검증 조건은 해당 디렉터리의 Rust 어댑터 4개 `independent-tests/G1.rs`, `independent-tests/G2.rs`, `independent-tests/G3.rs`, `independent-tests/S1.rs`와 Java 자료의 `methodology/SCENARIOS.md`, `GGUF-J1/` 및 `Sol-J1/` 아래 두 `independent-tests/EvaluatorSharedTests.java`를 비교하면 된다. Rust 어댑터 4개에는 동일한 이름의 9개 동작 사례가 정의되어 있다. 구두점이 포함된 식별자 검증에서 G1–G3는 `snapshot`, `key`를 별도 파라미터로 표현하고 S1은 단일 식별자 문자열을 사용한다. 두 Java 어댑터는 S1의 문자열 쌍을 각 파라미터 API로 표현한다. 이는 식별자 분리라는 동작 계약의 구현별 적용이며 파라미터 인코딩 자체가 같다는 뜻은 아니다. 공통 동작 사례라고 해서 API나 세부 검증 조건까지 동일한 것은 아니다. Java ZIP에는 Rust 실행 영수증과 집계 결과를 유지하되 기존 Rust 보고서·자료 전체와 중복되는 운영 기록은 재수록하지 않았다.
