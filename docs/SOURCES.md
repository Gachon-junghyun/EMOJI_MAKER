# 확인한 공식 문서와 라이선스

모든 항목은 **2026-12-11** 에 브라우저로 직접 열어 확인했다. 모델 이름·가격은 자주 바뀌므로 배포 전에 다시 확인할 것.

## 1. Gemini 이미지 생성 (1순위) — «Nano Banana»

- 가이드: https://ai.google.dev/gemini-api/docs/image-generation
  (열면 https://aistudio.google.com/docs/image-generation 으로 이동)
- 가격: https://ai.google.dev/gemini-api/docs/pricing (→ https://aistudio.google.com/docs/pricing)

확인 내용 → 코드 반영 위치: `lib/providers.js` 의 `gemini()`

| 항목 | 문서 내용 | 코드 |
|---|---|---|
| 엔드포인트 | `POST https://generativelanguage.googleapis.com/v1beta/interactions` (REST 예시) | 같음 |
| 인증·헤더 | `x-goog-api-key: $GEMINI_API_KEY`, `Api-Revision: 2026-05-20` | 같음 (`GEMINI_API_REVISION` 으로 바꿀 수 있음) |
| 모델 | `gemini-nano-banana-3` (최신), `gemini-nano-banana-2.1`, `gemini-3.1-flash-lite-image`, `gemini-3.1-flash-image`, `gemini-3-pro-image`, `gemini-2.5-flash-image`(2027-03-15 종료 예정) | 기본 `gemini-nano-banana-3` (`GEMINI_IMAGE_MODEL`) |
| 투명 배경 | «Native alpha transparency» 는 **gemini-nano-banana-3 + v1beta 에서만**. `response_format: { type:"image", background:"transparent", mime_type:"image/png" }`. `"transparent"` + `image/jpeg` 는 400 | 같음 |
| 투명 프롬프트 팁 | «checkerboard», «white/solid background» 같은 배경 지시를 넣지 말 것. 빈 영역에 알파 1~5 잔점이 있을 수 있으니 **알파 < 16 은 비어 있다고 보라** | 프롬프트에 배경 언급 없음 / GIF 만들 때 알파 ≥ 16 경계 상자로 가운데 맞춤 (`public/motion.js`) |
| 크기 | `aspect_ratio:"1:1"`, `image_size:"1K"` → 1024×1024 (1K 이미지 = 출력 1120 토큰) | 같음 |
| 참조 이미지 | input 배열에 `{ "type":"image", "mime_type":"image/png", "data": base64 }`. 최대 14장, 그중 **캐릭터 일관성용 최대 4장**(Nano Banana 3 / 2.1 / 3.1 Flash Image), Pro 는 5장 | 기준 그림 1장을 넣어 고치기·표정 생성 |
| 응답 | `steps[]` 중 `type=="model_output"` 의 `content[]` 중 `type=="image"` 의 `data` (base64) | 같음 |
| 워터마크 | 모든 생성 이미지에 SynthID 워터마크 | (참고: AI 생성 표시와 별개로 들어감) |

가격 (Standard, 1M 토큰당 USD):

| 모델 | 무료 등급 | 입력 | 이미지 출력 | 이미지 1장 환산 |
|---|---|---|---|---|
| gemini-nano-banana-3 | **Not available** | $1.50 | $30.00 | 1K 약 **$0.0336**, 2K 약 $0.0504 |
| gemini-nano-banana-2.1 | Not available | $1.50 | $30.00 | (투명 배경 미지원) |
| gemini-3.1-flash-lite-image | Not available | $0.25 | $30.00 | 1K 약 $0.0336 (투명 배경 미지원, 다중 참조 비최적) |

→ **Gemini 이미지 모델은 API 무료 등급이 없다.** (가격표에 «Can be tested in Google AI Studio» 라는 표시는 있으나 이는 AI Studio 화면에서의 체험이지 우리 서버 호출용이 아니다.)

이 앱 1회 전체 흐름(기준 1 + 고치기 1 + 표정 3) ≈ 5장 × $0.0336 ≈ **$0.17** (입력 토큰 별도, 소액).

## 2. OpenAI GPT Image (2순위)

- 가이드: https://platform.openai.com/docs/guides/image-generation (→ https://developers.openai.com/api/docs/guides/image-generation)
- 가격: https://developers.openai.com/api/docs/pricing

확인 내용 → `lib/providers.js` 의 `openai()`

- 모델: 가이드 본문에 `gpt-image-2.5-sunburst` / `gpt-image-2.5-flare` 와 `GPT-Image-2.6` (Sunburst·Flare) 가 함께 나온다. 가격표에는 `gpt-image-2.6-sunburst`, `gpt-image-2.6-flare` 가 있다 → 기본 `gpt-image-2.6-flare` (`OPENAI_IMAGE_MODEL`).
- 생성: Image API `POST /v1/images/generations` → `data[0].b64_json`
- 참조 이미지로 새 이미지: `POST /v1/images/edits`, «JSON 편집 요청에서는 입력 이미지 배열을 `images` 에 지정» (각 원소는 `image_url`(HTTPS 또는 base64 data URL) 또는 `file_id` 중 하나)
- 투명 배경: `background: "transparent"` + `output_format: "png"`(또는 webp)
- 크기: 1024x1024 권장, 품질 `low|medium|high|xhigh|max|auto`
- GPT Image 사용 전 **API 조직 인증**(developer console)이 필요할 수 있음 → 사람이 할 일
- 가격(1M 토큰당): 이미지 입력 $8.00 / 이미지 출력 $30.00 / 텍스트 입력 $5.00. 무료 등급 표시는 가격표에 없음. 장당 비용은 가이드의 계산기로 확인 필요(이번에는 계산하지 않음).

## 2-1. 그림 레퍼런스(입력 이미지) 재확인 — 2026-12-11

«그림으로 알려 주기» 기능을 넣으면서 두 API 의 **이미지 입력 방식**을 공식 문서에서 다시 열어 확인했다 (browser-atlas, 디버그 포트 9230).

| 항목 | Gemini (`gemini-nano-banana-3`, Interactions API) | OpenAI (`/v1/images/edits`, JSON) |
|---|---|---|
| 확인한 문서 | https://aistudio.google.com/docs/image-generation («Image editing (text-and-image-to-image)», «Use up to 14 reference images», «Limitations») + https://aistudio.google.com/docs/image-understanding («Passing inline image data», «Supported image formats») | https://developers.openai.com/api/reference/resources/images/methods/edit (Body Parameters) + https://developers.openai.com/api/docs/guides/image-generation (한국어판으로 열림, «이미지 편집하기», «Generate SVG output») |
| 필드 | `input` 배열에 `{ "type":"image", "data": base64, "mime_type":"image/png" }` 를 텍스트 `{ "type":"text", ... }` 와 함께 | `images: [{ image_url }]` — 각 원소는 `image_url`(HTTPS URL 또는 base64 data URL) 또는 `file_id` **중 정확히 하나** |
| 형식 | PNG · JPEG · WEBP · HEIC · HEIF | PNG · JPEG · WebP («Edits require raster input. Upload a PNG, JPEG, or WebP image») |
| 장수 | 최대 14장, 그중 캐릭터 일관성용 최대 4장 (Nano Banana 3 / 2.1 / 3.1 Flash Image) | `minItems 1`, `maxItems 16` («For GPT image models, you can provide up to 16 images») |
| 크기 | 인라인 데이터 포함 **요청 전체 20MB** 이하 (넘으면 File API) | 이번 문서에서 JSON 입력 이미지의 바이트 상한 문구는 못 찾음 (마스크·markup 은 50MB, markup 대상 첫 이미지는 16,777,216 픽셀 이하) |
| 투명 배경 | `background:"transparent"` 는 PNG 출력만 (JPEG 와 함께 쓰면 400) — 기존과 같음 | `background:"transparent"` + `output_format` png/webp — 기존과 같음 |

→ 코드 반영 (`lib/providers.js`, `lib/prompts.js`):
- 레퍼런스는 브라우저에서 정사각형 PNG(최대 1024px)로 바꿔 보내고, 서버는 **디코드 후 2MB** 를 넘으면 400. 두 API 한도보다 훨씬 작다.
- Gemini: `createBase` 에서 `[image(레퍼런스), text(프롬프트)]` 로 1장만 넣는다.
- OpenAI: 레퍼런스가 있으면 `generations` 대신 `edits` 에 `images:[{ image_url: "data:image/png;base64,..." }]` 1장.
- 프롬프트에 «이 그림의 형태·구도·색을 따라 깔끔한 선의 이모티콘 캐릭터로 다시 그려라, 레퍼런스의 종이·배경은 무시, 글자 넣지 마라» 를 더했다. Gemini 투명 배경 팁에 따라 «white background» 같은 배경 지시는 쓰지 않았다.
- **키가 없어 실제 호출로는 확인하지 못했다.**

## 3. 무료로 쓸 수 있는 대안 비교

| 후보 | 키 없이? | 무료 | 투명 배경 | 참조 이미지(같은 캐릭터) | 출처 |
|---|---|---|---|---|---|
| **이 앱의 데모 모드** | 예 | 예 | 예 | 예(사양을 PNG 안에 저장) | 자체 코드 — 단, AI 가 아님 |
| Cloudflare Workers AI | 아니오 (계정·토큰 필요) | **매일 10,000 Neurons 무료** (Workers Free 플랜) | 문서상 표시 없음 → 배경 제거 추가 필요 | `flux-2-klein-4b`/`flux-2-dev` 는 «입력 타일» 요금이 있어 입력 이미지 지원 (세부는 모델 페이지 추가 확인 필요) | https://developers.cloudflare.com/workers-ai/platform/pricing/ (Last updated Dec 9, 2026) |
| Pollinations | 아니오 — 현재 문서는 `enter.pollinations.ai` 에서 키 발급 후 `Authorization: Bearer` 를 요구 | 미확인 | 미확인 | 미확인 | https://github.com/pollinations/pollinations/blob/main/APIDOCS.md |
| Gemini API | 아니오 | 이미지 모델 무료 등급 **없음** | 예 (Nano Banana 3) | 예 (캐릭터 4장) | 위 1번 |
| OpenAI API | 아니오 | 표시 없음 | 예 | 예 | 위 2번 |

Cloudflare 이미지 모델 단가(같은 페이지): `flux-1-schnell` 512×512 타일당 4.80 neurons + 스텝당 9.60 neurons, `flux-2-klein-4b` 출력 타일당 26.05 neurons 등 → 하루 10,000 neurons 면 데모 심사용으로 수십 장 수준이 가능해 보이나 **투명 배경·캐릭터 일관성은 직접 시험해 봐야 한다.** 이번 MVP 에는 넣지 않았다 (계정 생성이 필요해 사람이 결정할 일).

검색에서 나온 «무료 이미지 API» 비교 글(linkmodel.ai, hiapi.ai, runflow.io 등)은 공식 문서가 아니라 근거로 쓰지 않았다.

## 4. 라이브러리 라이선스

| 라이브러리 | 버전 | 파일 | 라이선스 | 출처 |
|---|---|---|---|---|
| gifenc (Matt DesLauriers) | 1.0.3 | `public/vendor/gifenc.esm.js`, 원문 `public/vendor/gifenc.LICENSE.md` | **MIT** | https://github.com/mattdesl/gifenc , 파일은 https://unpkg.com/gifenc@1.0.3/dist/gifenc.esm.js |

그 밖의 의존성은 없다 (Node 내장 `http`, `fs`, `zlib`, `fetch` 만 사용). 그림판·파일 줄이기는 브라우저 Canvas/Pointer Events 만 쓰고, 이번에 더한 외부 라이브러리는 없다.

**글꼴**: 2026-12-12 부터 웹폰트 2종을 `public/fonts/` 에 woff2 로 함께 배포한다 → 아래 4-2.
화면의 아이콘(뒤로 가기 화살표, 내려받기 화살표, 직접 고르기 «+», 로딩 실루엣)은 직접 그린 인라인 SVG 몇 줄이고, 예시 캐릭터 그림 3장(`public/img/example-*.png`)은 데모 그리기 코드(`tools/make-examples.js`)로 만든 것이다.

## 4-2. 웹폰트 (2026-12-12 확인)

browser-atlas(Chrome 디버그 포트 9230)로 공식 배포처의 메타데이터·라이선스 원문을 열어 확인했다.

| 쓰는 곳 | 글꼴 | 라이선스 | 확인한 공식 출처 | 배포 파일 |
|---|---|---|---|---|
| 제목·질문·서비스 이름·로딩 글 | **Jua** (주아, 우아한형제들 BM 주아) 400 | **SIL Open Font License 1.1** — 상업 이용·웹 배포 가능, 글꼴만 따로 파는 것은 금지. 라이선스 원문에 «Reserved Font Name» **없음** | https://github.com/google/fonts/tree/main/ofl/jua — `METADATA.pb`(`license: "OFL"`, `designer: "Woowahan Brothers"`, `copyright: "Copyright 2018 The BM JUA Project Authors"`), `OFL.txt`(«This Font Software is licensed under the SIL Open Font License, Version 1.1») | `public/fonts/jua-400.woff2` (346KB) — 원본 `Jua-Regular.ttf`(2.1MB, google/fonts `ofl/jua`)를 `tools/make-fonts.py` 로 KS X 1001 한글 2,350자 + 자모 + 영문·숫자·문장부호만 남겨 woff2 로. 예약 이름이 없어 줄인 파일도 «Jua» 이름을 그대로 쓴다. 원문 `public/fonts/OFL-Jua.txt` |
| 본문·버튼·선택지 | **Pretendard** 1.3.9 Medium(500)·Bold(700) | **SIL Open Font License 1.1**, «with Reserved Font Name Pretendard» | https://github.com/orioncactus/pretendard — `LICENSE` 원문, GitHub API `releases/latest` = v1.3.9 | `public/fonts/Pretendard-Medium.subset.woff2` (262KB), `Pretendard-Bold.subset.woff2` (264KB) — 예약 이름이 있으므로 **직접 줄이거나 고치지 않고** 공식 배포본(npm `pretendard@1.3.9` `dist/web/static/woff2-subset/`, KS X 1001 한글 subset)을 그대로 복사. 원문 `public/fonts/OFL-Pretendard.txt` |

- 굵기는 필요한 것만: Jua 400 하나, Pretendard 500·700 둘. CSS `@font-face` 에서 400~500 → Medium, 600~800 → Bold 파일로 묶고 `font-synthesis: none`.
- CDN 을 쓰지 않아 외부 요청이 없다. 2,350자에 없는 드문 한글은 다음 글꼴(시스템 글꼴)로 그려진다.
- Google Fonts 화면(fonts.google.com/specimen/Jua)은 이번에 열리지 않아(시간 초과) 같은 저장소의 원본 메타데이터로 확인했다.

## 4-1. 서비스 이름 후보 겹침 확인 (2026-12-12) — 처음엔 «골라티콘»을 썼다가 «나만의 이모티콘»으로 바꿈

browser-atlas(Chrome 디버그 포트 9230)로 네이버·구글·빙 동시 검색, 따옴표 정확 일치:

| 후보 | 결과 | 판단 |
|---|---|---|
| **골라티콘** (처음 채택 → 바꿈) | 같은 이름의 서비스·앱·상품 없음 (비슷한 «뽀짝티콘», «프사티콘», «티콘사진» 등만 나옴) | 처음에 화면에 씀 |
| 콕티콘 | 같은 이름 없음 (cocon.kr 등 다른 이름만) | 예비 후보 |
| 쏙티콘 | 같은 이름 없음 («자막티콘», «오케이티콘» 등만) | 예비 후보 |
| 몽글티콘 | 카카오 이모티콘 «몽글커플», 그림판 작품 «몽글티콘» 등이 이미 있음 | 탈락 |
| 내맘티콘 | 서울시 아동 프로그램 이름 «내맘티콘»으로 쓰임 | 탈락 |

웹 검색일 뿐 **상표 검색(KIPRIS)은 하지 않았다** → `docs/HUMAN_TODO.md`.

같은 날 화면 이름을 **«나만의 이모티콘»** 으로 바꿨다. 위 표는 처음 후보를 고를 때의 기록으로 남긴다. 새 이름은 흔한 말이라 이 표처럼 겹침 검색을 하지 않았다 → `docs/HUMAN_TODO.md` 1-1.

## 5. 제도 관련 (사용자 제공 근거, 이번에 원문 재확인은 하지 않음)

- 인공지능기본법 31조 2항: 생성형 AI 결과물 표시 → 결과물에 «AI 생성» 표시(보이는 배지 + PNG `tEXt Comment` + GIF 주석 확장)
- 카카오 이모티콘 스튜디오 2026 운영 원칙: 생성형 AI 이모티콘 제안 제한 → «메신저에 바로 등록» 대신 «저장해서 사진으로 보내기»

→ 두 원문은 사람이 최종 확인 필요 (`docs/HUMAN_TODO.md`).

## 6. Upstash Redis REST — 이어서 고치기 저장소 (2026-12-12 확인)

browser-atlas(Chrome 디버그 포트 9230)로 공식 문서를 열어 확인했다. **실제 Upstash 에는 연결하지 않았다** — 시험은 이 형식을 흉내 내는 로컬 가짜 서버(`tools/fake-upstash.js`)로만 했다.

- REST API: https://upstash.com/docs/redis/features/restapi (2026-12-12 22:00 열람)
- 가격·한도: https://upstash.com/docs/redis/overall/pricing → https://upstash.com/pricing/redis 로 이동 (2026-12-12 22:00 열람)

| 항목 | 문서 내용 | 코드 (`lib/kv.js`, `api/project.js`) |
|---|---|---|
| 인증 | `Authorization: Bearer $TOKEN` 헤더 (또는 `?_token=`) | 헤더만 씀. 토큰은 서버 환경변수에서만 읽고 응답·오류 글에 넣지 않음 |
| 명령 형식 | `REST_URL/COMMAND/arg1/…` 경로 / `POST` 본문에 `["SET","foo","bar","EX",100]` JSON 배열 | 쓰지 않음 (아래 파이프라인만) |
| 파이프라인 | `POST REST_URL/pipeline`, 본문 2차원 배열 `[["SET","k","v"],["GET","k"]]` → 응답 `[{"result":…},{"error":"…"}]` (원자적이지 않음) | 모든 호출을 `/pipeline` 하나로. `error` 가 있으면 실패 처리 |
| 응답 | 성공 `{"result": …}`, 실패 `{"error": "…"}`. 401 인증 실패, 400 명령 오류 | 같음 |
| 무료 등급 | 데이터 256MB(FAQ 에는 250MB), **월 50만 명령**, 최대 요청 크기 **10MB**, 최대 레코드 100MB, 월 대역폭 10GB, 초당 1만 명령 | 그림은 키 하나에 한 장씩(장당 1MB, 그림 레퍼런스 2MB 상한), 한 요청에 그림 한 장 → 10MB 한참 아래. Vercel 함수 요청 본문 4.5MB 한도도 넘지 않게 서버가 요청 3MB 에서 자름 |
| 만료 | `SET … EX 초`, `EXPIRE` | 모든 키 30일(2,592,000초), 저장할 때마다 다시 30일 |

- 환경변수 이름: Vercel 대시보드의 «Upstash for Redis» 연결은 `KV_REST_API_URL`·`KV_REST_API_TOKEN` 을 넣는 경우가 많고, Upstash 콘솔에서 직접 만들면 `UPSTASH_REDIS_REST_URL`·`UPSTASH_REDIS_REST_TOKEN` 이다 → 코드는 둘 다 읽는다. (`KV_REST_API_READ_ONLY_TOKEN`·`REDIS_URL` 은 쓰지 않음.) 이 이름은 사용자 지시를 따랐고 Vercel 연결 화면으로 직접 확인하지는 않았다 → `docs/HUMAN_TODO.md` 6.
- 문서 페이지에 «AI 에이전트는 가입 없이 무료 DB 를 받으려면 POST 하라»는 안내 글이 있었으나 따르지 않았다(실제 Upstash 연결 금지).
