# 새는돈 캘린더

고정비 손실 진단 서비스입니다. 지금 해지할지 만료까지 유지할지 비용을 비교하고, 안내 문자에서 만료일·금액 후보를 찾아 종료 후 12개월간 예상 추가 부담을 계산하며, D-7·D-1·당일 일정을 내 캘린더에 넣도록 돕는 정적 사이트입니다 (Astro + Tailwind v4, Cloudflare Workers Static Assets).

저장소와 Worker 이름(`benefit-radar`), 도메인(`mybenefitradar.com`)은 이전 서비스 「혜택레이더」의 것을 그대로 씁니다.

## 원칙

- 서버 DB·회원가입·금융 연동·AI(LLM)·서버 푸시가 없습니다. 데이터는 `localStorage` 와 이용자가 만든 백업(코드·JSON 파일)에만 있습니다.
- 붙여넣은 문자는 브라우저 안에서 정규식으로만 읽고, 개인정보를 가린 뒤 후보만 보여 줍니다. 원문은 저장하지 않고, 모호한 값은 자동으로 확정하지 않습니다.
- 백업 데이터를 URL(`#data=` 등)에 담지 않습니다. 백업 코드는 암호화가 아니므로 화면에 반드시 알립니다.
- 항목명·금액·날짜·메모를 외부로 보내는 코드를 넣지 않습니다. 예외는 이용자가 직접 누르는 ‘Google 캘린더에 추가’ 링크뿐이며, 금액과 메모는 넣지 않습니다.
- ‘종료 후 12개월간 예상 추가 부담’은 입력값 기반 추정입니다. 실제 절약액은 자동으로 계산하거나 표시하지 않습니다.

## 명령

Node 22 이상이 필요합니다.

| 명령 | 설명 |
|---|---|
| `npm run dev` | 개발 서버 (http://localhost:4321) |
| `npm test` | 단위 테스트 (Vitest) |
| `npm run check` | 타입 검사 |
| `npm run build` | 정적 빌드 (`dist/`) |
| `npx wrangler dev` | 빌드 결과를 실제 Worker 런타임으로 확인 (404·410·리다이렉트) |

## 구조

```
src/lib/money/   types(저장소 타입) · calc(계산) · validate(입력) · store(저장·JSON 백업) · backup(압축 코드·백업 상태)
                 compare(해지 vs 유지) · sms(문자 진단) · dashboard(30일 이내) · calendar(.ics·Google) · share · inapp · templates
src/scripts/     money-calendar.ts — 메인 화면 동작 (compare.ts · sms.ts · dom.ts)
src/lib/guides.ts 계약 진단 가이드 목록(제목·설명·최종 확인일·출처). 본문은 src/pages/guides/<slug>.astro
src/pages/       /, /guides, /guides/<slug>, /about, /privacy, /terms, /contact, 404, robots.txt
worker/          이전 서비스의 옛 경로 뒷정리 (수신거부, 나머지 410)
migrations/      이전 서비스의 구독자 DB. deploy.yml 의 마이그레이션 단계가 사용
```

`HoldItem` 과 `StoreData.holds` 는 2단계 「살까말까」용 자리입니다. 화면에는 없지만 저장·백업·복원에서 보존합니다.

## 계약 진단 가이드

- 글을 추가하려면 `src/lib/guides.ts` 에 항목을, `src/pages/guides/` 에 같은 이름의 본문을 만듭니다. 허브·메인 하단·사이트맵·JSON-LD 는 자동으로 따라옵니다.
- 통신사 요율과 위약금은 지어내지 않습니다. 계산 예제는 ‘예시’로 표시하고, 숫자는 `src/lib/money` 의 계산 함수나 페이지 상단의 식으로 구합니다.
- `last_verified` 는 출처를 다시 확인했을 때만 바꿉니다.
- `tests/guides.test.ts` 가 프로덕션 빌드를 임시 폴더에 만들어 사이트맵·메타·링크·본문 분량을 검사합니다.

## 배포

- `deploy.yml`: `master` 에 push 하면 테스트 → 빌드 → D1 마이그레이션 → 배포.
- `deploy-preview.yml`: 수동 실행. 별도 Worker(`benefit-radar-preview`)에 noindex 로 배포.
- 필요한 값: Secrets `CLOUDFLARE_API_TOKEN`·`CLOUDFLARE_ACCOUNT_ID`, Variables(또는 Secrets) `PUBLIC_SITE_URL`·`PUBLIC_CONTACT_EMAIL`·`PUBLIC_ADSENSE_CLIENT`.

## 색인

- 본도메인에서만 색인됩니다. `workers.dev` 주소는 `public/_headers` 와 `src/lib/seo/host.ts` 가 `X-Robots-Tag: noindex, nofollow` 를 붙입니다.
- `/robots.txt` 는 `src/lib/robots.ts` 가 `PUBLIC_SITE_URL` 기준으로 생성합니다. 검색·AI 크롤러를 막지 않습니다.
- 삭제한 `/grants/*` 와 이전 서비스의 `/guides/*` 글은 404 로 둡니다. 지금의 `/guides` 와 계약 진단 가이드 6편은 새로 쓴 글이며 옛 주소와 겹치지 않습니다. 홈으로 일괄 301 하지 마세요 (soft 404).

## 이전 서비스 뒷정리

D1 `subscribers` 에 이전 알림 구독자의 이메일이 남아 있습니다. 이미 보낸 메일의 수신거부 링크가 계속 동작하도록 `/api/unsubscribe` 와 D1 바인딩을 남겨 두었습니다. 구독자 데이터를 모두 파기하면 `worker/`, `migrations/`, `wrangler.jsonc` 의 `main`·`d1_databases`·`run_worker_first`, `deploy.yml` 의 마이그레이션 단계를 함께 지울 수 있습니다.
