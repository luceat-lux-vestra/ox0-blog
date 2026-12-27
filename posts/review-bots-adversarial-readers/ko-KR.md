나는 내가 관리하는 저장소들 — 지식·출판 프로젝트, MarkFlow·zMyBatis·oxide-batch·erdMaid·zed-spring-tools 같은 제품 저장소, 그리고 아래에서는 집계로만 세는 비공개 거버넌스·연구 저장소 — 에 리뷰 봇 여러 개를 도입했다. CodeRabbit, HeyDeer, Kilo, Qodo, cubic, Gitar, PR Lens를 내 PR에 활성화했고, Greptile은 짧게 시험했다.

약 5주간 직접 써 본 결론: 리뷰 봇은 적대적 독자로서 유용하다. 머지 권한자는 아니다. 가치는 봇 자체가 아니라 트리아지 규율에서 나온다.

## 범위: 관리 대상, 도입부터 오늘까지

내가 소유한 모든 저장소의 표본도, 최신 5개 표본도 아니다. 범위는 Engineering Portfolio(EP)와 비공개 거버넌스 레지스트리로 관리하는 대상 레지스트리 18개 저장소다. 내가 각 봇을 도입한 시점부터 2026-12-27까지, 리뷰 봇이 코멘트한 모든 PR을 재집계했다: **332개 PR, 리뷰 스레드 1,839개**.

- 지식·출판: engineering-knowledge, ox0-blog, ox0-uk, ox0-research, ox0-press
- 거버넌스·연구(비공개, 집계만): 비공개 저장소 두 개
- 제품 저장소: zed-spring-tools, MarkFlow, oxide-batch, oxide-batch-workloads, zMyBatis, erdMaid, crossinput, arkst, payment-reference
- 프로필·조직 메타: luceat-lux-vestra(프로필), .github

나는 봇들을 단계적으로 도입했고, 비교할 때는 이 점이 중요하다. 2026-11-19에 CodeRabbit부터 시작했고, 2026-11-22에는 MarkFlow에 PR Lens·Qodo·Kilo·HeyDeer·Gitar를 도입했다. 나머지 관리 대상 저장소에는 주로 2026-12-13~20 사이에, 저장소를 만들거나 봇을 저장소별로 활성화하면서 확산 적용했다. cubic는 2026-12-11에 도입했다. Greptile은 짧은 시험이었다. 2026-12-12/13에 zMyBatis #598/#601/#602와 MarkFlow #701에만 활성화했고, 이 범위에서는 더 확산 적용하지 않았다. 그래서 11월에 어떤 저장소에 봇이 없다면, 대개 내가 아직 거기에 활성화하지 않았다는 뜻이다. 아래 수치는 통제된 동일 기간 시험이 아니라, 내가 도입한 시점부터 오늘까지의 전체 기록이다.

| 봇 | 등장 PR | 스레드 | 해결 | 스레드 내 내 답글 |
|---|---:|---:|---:|---:|
| CodeRabbit | 328 | 563 | 543 | 293 |
| PR Lens | 252 | 32 | 30 | 16 |
| Qodo | 209 | 102 | 94 | 27 |
| HeyDeer | 186 | 461 | 442 | 174 |
| Kilo | 164 | 373 | 350 | 209 |
| Gitar | 113 | 160 | 157 | 73 |
| cubic | 43 | 139 | 136 | 64 |
| Greptile | 4 | 4 | 3 | 2 |

![봇별 리뷰 스레드 막대 차트: CodeRabbit 563, HeyDeer 461, Kilo 373, Gitar 160, cubic 139, Qodo 102, PR Lens 32, Greptile 4. 막대 합계는 귀속된 스레드 1,834개이고, 미귀속 5개를 더하면 전체 1,839개다. 막대 색은 티어를 나타낸다: S 진한 금색, A 청록, B 파랑, C 회색, 미확인 보라.](../../assets/articles/review-bots-adversarial-readers/threads-by-bot.svg)

![저장소별 리뷰 스레드 막대 차트: zMyBatis 419, ox0-uk 259, MarkFlow 246, oxide-batch 218, erdMaid 149, ox0-blog 141, engineering-knowledge 107, 비공개 저장소 두 개 합산 87, oxide-batch-workloads 63, arkst 60, crossinput 35, zed-spring-tools 30, payment-reference 24, ox0-press 1.](../../assets/articles/review-bots-adversarial-readers/threads-by-repo.svg)

위 여덟 봇에 귀속되는 스레드는 1,834개이고, 작성자를 귀속하지 못한 스레드가 5개 더 있어 전체는 1,839개다. 저장소별 스레드는 zMyBatis 419, ox0-uk 259, MarkFlow 246, oxide-batch 218, erdMaid 149, ox0-blog 141, engineering-knowledge 107이다. 나머지 저장소가 300개다: oxide-batch-workloads 63, arkst 60, crossinput 35, zed-spring-tools 30, payment-reference 24, ox0-press 1, 비공개 두 저장소 합산 87, ox0-research·프로필·.github는 0이다. 저장소별 고유 PR은 MarkFlow 62, zMyBatis 42, oxide-batch-workloads 31, oxide-batch 28, erdMaid 27, ox0-blog 27, engineering-knowledge 26, arkst 14, zed-spring-tools 12, ox0-uk 10, crossinput 9, payment-reference 5, 프로필 2, ox0-research 1, ox0-press 1, .github 1, 비공개 두 저장소 합산 34다. 즉 독자가 검증할 수 있는 공개 부분은 PR 298개·스레드 1,752개이고, 링크 없이 집계로만 보고하는 비공개 부분은 PR 34개·스레드 87개다. 존재는 활동이지 품질이 아니고, 해결은 유효성이 아니다. 방법의 한계: 봇 코멘트 작성자 검색으로 PR을 찾았으므로 설명만 편집하거나 코멘트 없이 검사만 실행한 봇은 놓친다. 스레드 수집은 PR당 100개로 제한됐고, 도입 날짜는 이 범위에서 처음 관찰된 시점으로 내가 활성화한 시점의 대리 지표다. 이 수치는 2026-12-27 기준의 날짜가 박힌 스냅샷이다. PR을 찾은 코멘트 작성자 검색에는 날짜 제한이 없어서, 나중에 다시 실행하면 더 큰 다른 집합이 나오고 이 역사적 수치를 재현하지 못한다. 위의 저장소별 breakdown이 날짜가 박힌 기록이다.

봇이 스스로 붙인 심각도 라벨: CodeRabbit Major 121·Minor 432·무라벨 10, HeyDeer High 72·Medium 284·Low 105, Kilo Critical 16·Warning 169·Suggestion 184·무라벨 4, Qodo High 102(전부), cubic P1 10·P2 99·P3 30, Greptile P1 1·P2 3. 라벨은 봇 간 비교할 수 없다. Qodo가 전부 High라고 부르는 것 자체가 보정에 대한 신호다.

## 잡아낸 것들

주요 저장소의 심각한 사례:

- **[MarkFlow #635](https://github.com/luceat-lux-vestra/MarkFlow/pull/635)**: Kilo가 다른 컨트롤러의 자기 fold를 foreign으로 세는 critical 검사를, HeyDeer가 같은 문서의 두 번째 에디터에서 보고된 save/reopen 증거를 잡았다. **[MarkFlow #703](https://github.com/luceat-lux-vestra/MarkFlow/pull/703)**: HeyDeer가 PR이 제어하는 패키지 생산에 워크플로 토큰이 넘어가는 문제를, Kilo와 Qodo가 PR이 넓혔다고 주장한 helper에 여전히 거부되는 push/dispatch 경로를 잡았다.
- **[oxide-batch #749](https://github.com/luceat-lux-vestra/oxide-batch/pull/749)/[#760](https://github.com/luceat-lux-vestra/oxide-batch/pull/760)**: HeyDeer High — 재시작 보장 문제. 버퍼링된 PeekReader 항목이 reopen 너머로 약속된 것, 리스너·인터셉터도 실패할 때 `UnknownCommit` 같은 불확실한 쓰기 결과가 단순 실패로 덮이는 문제. 배치 프레임워크가 흐리면 안 되는 의미론이다.
- **[zMyBatis #601](https://github.com/luceat-lux-vestra/zMyBatis/pull/601)/[#602](https://github.com/luceat-lux-vestra/zMyBatis/pull/602)**: Qodo가 첫 저장 실패를 가리는 후속 오류와 probe를 빠져나가는 승인 저장을, Greptile P1과 CodeRabbit Major가 성공한 CI 실행에서 API 인벤토리가 숨겨지는 문제를 잡았다. **[zMyBatis #581](https://github.com/luceat-lux-vestra/zMyBatis/pull/581)**: CodeRabbit가 네이티브 결과 셀 값이 로그에 남는 문제를 지적했다.
- **[ox0-blog #112](https://github.com/luceat-lux-vestra/ox0-blog/pull/112)/[#113](https://github.com/luceat-lux-vestra/ox0-blog/pull/113)**: Gitar가 자산을 쓸 수 있는 고정 체크아웃 코드와 함께 도는 Ghost 시크릿을, cubic P1이 단계 라벨만 남아도 초록으로 남는 보안 불변식을 잡았다. 이후 페이지 퍼블리셔([ox0-blog #128](https://github.com/luceat-lux-vestra/ox0-blog/pull/128))에서는 문서화되지 않은 Ghost 페이로드 필드, 정확한 소스 SHA에 묶이지 않은 확인, null을 반환하지 않는 404 경로를 봇들이 찾았다.
- **[ox0-uk #1](https://github.com/luceat-lux-vestra/ox0-uk/pull/1)**: HeyDeer High 보안 — 비공개가 된 저장소 참조 보존, 동명 crate의 잘못된 귀속.
- **[erdMaid #281](https://github.com/luceat-lux-vestra/erdMaid/pull/281)**: HeyDeer·Qodo가 actionlint가 거부한 Qodana 워크플로 참조와, 불완전한 SARIF가 clean 판정으로 받아들여지는 문제를 잡았다.
- **[engineering-knowledge #21](https://github.com/luceat-lux-vestra/engineering-knowledge/pull/21)/[#25](https://github.com/luceat-lux-vestra/engineering-knowledge/pull/25)/[#28](https://github.com/luceat-lux-vestra/engineering-knowledge/pull/28)**: CodeRabbit Major가 롤백 시 기존 작업을 버리는 트랜잭션 예제를, Kilo Critical이 Quartz와 어긋나는 수제 YAML frontmatter 파서를 지적했다.
- **[arkst #860](https://github.com/luceat-lux-vestra/arkst/pull/860), [crossinput #308](https://github.com/luceat-lux-vestra/crossinput/pull/308), [zed-spring-tools #241](https://github.com/luceat-lux-vestra/zed-spring-tools/pull/241)**: 여러 줄 인용 명령을 통한 셸·설정 가드 우회, 독자가 믿을 오래된 감사 주장, Node 대신 Java 설정을 건드리는 freshness fixture.

CodeRabbit 전체 리뷰는 점진적 봇들이 놓친 메이저를 반복해서 찾았다. ox0-blog의 도입 재검증과 추적 경로 인용이 최근 예다. 그래서 내 게이트에서는 마지막에 둔다.

## 오탐과 노이즈

- 구조 규칙 몇 개만 켜고 나머지는 의도적으로 끈 Markdown 린트 설정에 줄 길이 규칙이 없다고 반복해서 지적한 봇이 있었다. 설정의 명시된 의도와 중복되는 경고였다.
- 중복 지적이 흔하다. 세 봇이 같은 줄을 지적하고, 정보는 하나만 추가한다.
- 코멘트 홍수는 실재한다. 오래된 zMyBatis PR 하나에 수백 개의 코멘트와 리뷰가 쌓였다. 최소화는 접을 뿐 개수를 줄이지 않는다.
- 봇은 내가 쓴 diff를 자신 있게 되풀이한다. 그걸 읽어 봐야 내가 이미 아는 것 말고는 배우는 게 없다.

## 머지 게이트

1. 다른 봇을 먼저 트리아지한다: 유효한 지적은 적용, 무효한 지적은 근거를 들어 반박, 모든 스레드 해결. 미해결 없음.
2. 공개 저장소에서는 CodeRabbit 전체 리뷰를 최종 게이트로 요청한다. 쿼터는 계정별·저장소별이라 `.coderabbit.yaml`로 자동 리뷰를 끄고 최종 헤드에 한 번만 쓴다.
3. 비공개 저장소에는 그 게이트가 없다. 다른 봇과 검사가 담당한다.
4. 최종 리뷰 후 수정하면 최종 리뷰를 다시 한다. 게이트는 정확한 헤드에 묶여야 하며, 아니면 연극이다.

## 트리아지 규칙

- 유효: 고치고, 커밋을 답하고, 해결한다.
- 무효: 테스트·명세·반례로 근거를 들어 반박하고 해결한다. 근거 없는 "won't fix"는 아무것도 가르치지 않는다.
- 중복: 수정이 있는 스레드를 가리키며 해결한다.
- 머지 전 모든 스레드 해결. 미해결 스레드는 내려지지 않은 결정이다.

## 벤치마크가 아닌 내 판단

통제된 벤치마크가 아니며, 모든 스레드를 고유 유효·오탐·복제로 판정하지도 않았다. 아래 평가는 트리아지한 유지보수자로서의 내 판단이지 측정된 비율이 아니다. 내가 관리하는 저장소들의 PR 332개, 내가 처음 도입한 2026-11-19부터 2026-12-27까지, 유지보수자는 나 한 명, 블라인드 채점은 없다. 트리아지 비용을 직접 치른 사람의 현장 노트로 읽어 달라.

| 봇 | 고유 유효 | 오탐 | 중복 | 심각도 | 노이즈 | 쿼터/비용 |
|---|---|---|---|---|---|---|
| CodeRabbit (전체) | 높음 — 남이 놓친 메이저 | 낮음 | 낮음 | 메이저/마이너 | 수동이면 낮음 | 계정+저장소 쿼터, 최종 게이트 전용 |
| HeyDeer | 중상 — 정확하고 실행 가능 | 낮음 | 중간 | 마이너/메이저 | 중간 | 내 사용 범위 무료 |
| Kilo | 중간 | 중간 — 중복 설정 경고 | 높음 | 마이너 | 높음 | — |
| Qodo | 중간 — 페이로드/API 형태 | 낮음-중간 | 중간 | 마이너/메이저 | 중간 | — |
| cubic | 중간 — P1 불변식 지적, 중립 검사도 많음 | 낮음 | 중간 | P1/P2 | 낮음 | — |
| Gitar | 중간 — 내가 활성화한 곳에서는 실제 지적. 다만 일관되게 활성화하지 못했다(engineering-knowledge에는 없음) | 낮음-중간 | 중간 | 마이너/메이저 | 중간 | OSS 프로그램 |
| PR Lens | 낮음-중간 | 중간 | 높음 | 마이너 | 중간 | — |
| Greptile | 증거 부족 — 4개 PR, P1 지적 1건 | 알 수 없음 | 알 수 없음 | P1/P2 | 알 수 없음 | 짧은 시험만 |

티어 리스트로 압축하면 내 판단은 이렇다 — Kilo는 노이즈에도 불구하고 원시 보고 규모(373개 스레드, 미검증·중복 포함)를 선호해 높게 뒀다 — 검증된 커버리지가 아니다. Qodo가 더 많은 PR을 커버했고(209 vs 164), cubic은 더 깨끗하지만 규모가 작다.

| 티어 | 봇 |
|---|---|
| S | CodeRabbit |
| A | HeyDeer, Kilo |
| B | cubic, Qodo |
| C | Gitar, PR Lens |
| ? | Greptile — 증거 부족 |

위 범위 표의 전체 기간 수치가 정확한 활동·노이즈 수치다. 고유 유효 개수는 스레드별 판정이 필요하므로 지어내지 않는다. 해결은 유효성이 아니다.

## 비용

트리아지 시간, 쿼터 대기, 코멘트 홍수, 그리고 "봇이 초록이니 머지하자"는 유혹. 초록 봇과 초록 검사도 오래된 PR 증거는 놓쳤고, 내가 직접 diff를 읽다가 잡았다. 내가 도입한 봇들은 diff를 리뷰한다. 내 주장을 리뷰하는 건 여전히 나뿐이다.

## 결론

당분간 나는 CodeRabbit을 최종 게이트로, HeyDeer와 Qodo를 첫 독자로 유지한다. 나머지 봇은 고유한 지적이 노이즈를 정당화할 때까지 시험 상태다. 중복 봇을 도입한다면 기간을 정해 시험하고 고유 유효 지적을 측정한 뒤 가장 시끄러운 것을 버려라 — 내 스택에도 적용 중인 규칙이다. Gitar도 제대로 활성화하거나 제거해야 한다. 승인까지 받아 놓고 실제로 모든 곳에 활성화하지 않은 봇은 순수한 오버헤드다. 그리고 나는 봇 요약이 내 diff 읽기를 대신하게 두지 않는다.
