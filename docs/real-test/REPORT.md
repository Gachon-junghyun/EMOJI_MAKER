# 실제 AI 모드(Gemini) 일관성 시험 — 2026-12-12

**결과: 첫 호출에서 결제 오류로 멈춤. 일관성은 한 장도 재지 못했다.**

- 서버: `node server.js` (`.env.local` 의 `GEMINI_API_KEY`), `GET /api/generate` 응답 `mode: { id: "gemini", model: "gemini-nano-banana-3", demo: false }` → 실제 AI 모드로 뜬 것은 확인.
- 1번째 호출: 세트 A 기준 캐릭터(`action:"base"`, 화면 `makeBase` 와 같은 본문) →
  **HTTP 402**, 0.33초, «Your prepayment credits are depleted. Please go to AI Studio … to manage your project and billing.»
- 약속대로 더 부르지 않았다. 이미지 생성 호출 **1 / 20** (실패 1회 포함).
- 비용: 402 응답에는 이미지도 사용량 정보도 없다 → 생성되지 않았으므로 **$0 로 봄(추정)**.

## 세트별 결과

| 세트 | 답 | 만든 장 | 기준과 같은 캐릭터 | ① 종류 | ② 몸 색 거리 | ③ 장식 | ④ 비율 차 | ⑤ 투명 | 기준 / 표정 3장 시간 |
|---|---|---|---|---|---|---|---|---|---|
| A | 곰·민트·순둥·친구 단톡·모자 | 0 / 4 (기준에서 402) | 판정 불가 | – | – | – | – | – | 0.33초(실패) / – |
| B | 고양이·분홍·엉뚱·회사 동료·리본+안경 | 0 / 4 (안 부름) | 판정 불가 | – | – | – | – | – | – |
| C | 그림 레퍼런스 + 직접 쓰기 «말랑이»·노랑·귀여움·연인·없음 | 0 / 4 (안 부름) | 판정 불가 | – | – | – | – | – | – |

- A: 기준 캐릭터 요청이 402(선불 크레딧 소진)로 거절 — 그림 없음.
- B: A 의 결제 오류 뒤 약속대로 부르지 않음.
- C: 같음. 넣으려던 낙서 레퍼런스는 [C_reference.png](C_reference.png)(흰 바탕, 노란 동그란 몸 + 짧은 귀 두 개 + 점 눈 + 웃는 입, 안티에일리어싱 없는 굵은 검은 선).

## 데모 모드 전환 판정

**데모 전환 권고** — 단, 약속한 일관성 기준으로 낸 판정이 **아니다**. 실제 모드가 지금은 첫 장부터 402 로 막혀 **아예 동작하지 않기** 때문이다.
크레딧을 충전하면 아래 명령으로 그대로 다시 재고, 그 결과로 판정을 바꾼다
(기준: 3세트 중 2세트 이상에서 «4장 중 3장 이상 일치»가 안 나오거나, 표정 3장 요청이 60초를 넘으면 데모 전환).

## 실패 예와 원인 추정

| 실패 | 원인 추정 |
|---|---|
| 세트 A 기준 캐릭터 402 | Google AI Studio 프로젝트가 **선불(prepay) 결제**이고 크레딧 잔액이 0. 키·모델 이름·요청 형식 문제였다면 400/403/404 가 나왔을 것이므로, 요청 자체는 받아들여져 결제 단계에서 막힌 것으로 본다(확인은 충전 뒤). |

## 고친 것

- 프롬프트(`lib/prompts.js`)·참조 방식: **고치지 않았다** (고칠 근거가 될 그림이 없음).
- `lib/providers.js` Gemini: 응답의 사용량(`usage` / `usage_metadata` / `usageMetadata`)을 이미지와 함께 돌려주게 함 → `/api/generate` 응답 `images[].usage`. 다음 시험에서 비용을 가격표 추정 대신 실제 토큰으로 잴 수 있다.
- 투명 배경 후처리: 결과 그림이 없어 판단 못 함 — **넣지 않았다**.

## 다시 재는 법 (크레딧 충전 뒤)

```bash
node server.js                                         # 다른 창. GET /api/generate 가 demo:false 인지 확인
node tools/real-test.js gen A --tag v1 --force-after-billing   # 402 기록이 남아 있어 이 깃발이 있어야 부른다
node tools/real-test.js gen B --tag v1
node tools/real-test.js gen C --tag v1
node tools/real-test.js analyze --tag v1               # ②④⑤ 숫자 + 세트별 비교 그림(체크무늬 위) → docs/real-test/v1/
```

- 세트당 base 1 + pose 1(서버가 3장 병렬) = 4장, 3세트 12장. `calls.json` 누적이 20장을 넘게 되면 스크립트가 부르지 않는다.
- 요청 본문은 `public/survey.js` `surveyToPrompt` 를 그대로 써서 화면과 같다(`results.json` `sets.*.requestBody` 에 적어 둠).
- ① 종류 ③ 장식은 사람이(또는 다음 시험에서 그림을 열어) 눈으로, ② 몸 색(외곽선·하이라이트 뺀 가장 많은 색, 기준과 RGB 거리) ④ 비율(알파 ≥16 경계 상자 가로/세로, 기준 대비 %) ⑤ 투명(네 모서리 알파, 알파 0 비율)은 `analyze` 가 잰다.
- 표정 포즈(«두 팔 번쩍» 등)는 경계 상자 가로를 바꾸므로 ④는 ±20~30% 정도는 같은 캐릭터여도 나올 수 있다 — 판정할 때 그림과 같이 볼 것.
- 예상 비용: 12장 × 1K 출력 약 $0.0336 = **약 $0.40** + 입력(텍스트·참조 그림) 소액 — 가격표 단가로 낸 **추정** ([docs/SOURCES.md](../SOURCES.md)).

숫자 원본: [results.json](results.json) · 호출 기록: [calls.json](calls.json)
