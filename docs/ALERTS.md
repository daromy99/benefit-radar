# 마감 알림 (v2 Phase 1)

유지비 $0: Cloudflare Workers + D1 무료 · GitHub Actions · Brevo 무료(일 300통).

## 구조
- `POST /api/subscribe` → D1 `subscribers` 에 미인증 행 저장 + 인증 메일. `GET/POST /api/verify` 로 확정(Double Opt-in), `GET/POST /api/unsubscribe` 로 원클릭 수신거부(행 삭제).
- 구독 조건은 **지역(1개) + 대상(다중) + 혜택 유형(다중)**. 대상·혜택 유형은 폼에서 체크박스로 여러 개를 고르고, DB 에는 `'전체'` 또는 허용값을 정해진 순서로 정렬한 쉼표 구분 문자열(`'worker,parent'`, `'cash,housing'`)로 저장한다. 모두 고르면 `'전체'`로 정규화한다. API 는 배열(`string[]`)·쉼표 문자열·`'전체'` 어느 형태로 와도 받는다.
- `GET/POST /preferences?token=...` → 구독자 알림 조건 변경 페이지(서버 렌더링 HTML). 토큰은 메일 하단의 `unsubscribe_token` 을 그대로 쓴다(DB 마이그레이션 없음).
  - GET: 현재 조건(지역 1개 선택 + 대상·혜택 유형 다중 체크박스)과 마스킹된 이메일(`a***@example.com`)을 보여 준다. `noindex`·`cache-control: no-store`, 이메일 마스킹.
  - POST: 같은 출처(Origin) 요청만 허용하고 `verified = 1` 인 구독자 행만 갱신한다. 정규화는 `subscribe` 와 같다(아무것도 없거나 모두 고르면 `'전체'`). 잘못된 형식의 토큰은 400, 없거나 미인증인 토큰은 존재 비노출을 위해 같은 404 안내 화면.
  - 허니팟(`website`)이 채워진 요청은 저장하지 않고 성공 화면처럼 응답한다. 0002 마이그레이션 전 DB 에서는 혜택 유형 입력칸을 숨기고 지역·대상만 저장한다.
  - 일일 알림 메일·인증 메일 하단의 `수신거부` 옆 `알림 조건 변경` 링크, 인증 완료 안내 화면의 버튼이 이 페이지로 연결된다. 구현: `src/lib/subscribe/preferences.ts`, Worker 라우팅은 `worker/index.ts`·`wrangler.jsonc`(`run_worker_first`), 테스트는 `tests/preferences.test.ts`.
- 방어: Origin 검사, 허니팟, IP 해시 기준 10분 5회·하루 20회, 같은 주소 10분 재발송 쿨다운, 인증 메일 전체 일 60통 상한(알림용 한도 보존), 인증 링크 3일 만료, 미인증 행 3일 후 삭제, 이미 인증된 주소는 동일 응답(존재 비노출).
- 매일 06:00 KST `sync-grants` 가 배포한 뒤 `npm run notify`: 새로 등록된 공고(마지막 알림 이후, 최대 7일) + 마감 D-3 공고를 구독자 조건(지역·대상·혜택 유형)으로 걸러 하루 1통 묶음 발송. 하루 최대 240통(초과분은 다음 날 이월). 매칭은 지역 규칙(전국 포함)과 `대상 ∩ 공고 대상 ≥ 1`, `혜택 유형 ∩ 공고 유형 ≥ 1` 교집합 방식이고 `'전체'`는 항상 통과한다.
- 점검: `npm run notify:dry` — 시크릿·DB 없이 샘플 구독자로 누구에게 무엇이 가는지 출력만 한다.

## 구독 통계 API (`GET /api/stats/daily`)
일별 구독자 수만 돌려주는 읽기 전용 엔드포인트. 이메일·토큰 등 개인정보는 응답에 없다(숫자 카운트만).

- 인증: `Authorization: Bearer <STATS_TOKEN>` (다른 값·헤더 없음 → 401, `WWW-Authenticate: Bearer`).
- 시크릿 `STATS_TOKEN` 이 등록되지 않은 배포에서는 엔드포인트가 꺼진다(503).
- 기준일: `?date=YYYY-MM-DD` (KST). 생략하면 **어제**(KST). 형식이 틀린 날짜는 400.
- 응답 (200, `cache-control: no-store`):

  ```json
  {
    "date": "2026-12-09",
    "cumulative": { "subscribers": 42, "activeSubscribers": 30 },
    "daily": { "newSubscribers": 3 },
    "mcp": {
      "total": 12,
      "initialize": 3,
      "toolsList": 2,
      "toolsCall": 7,
      "byTool": { "search_benefits": 4, "get_grant_detail": 3 },
      "byClient": { "Claude": 2, "ChatGPT": 1 },
      "topQueries": [{ "query": "월세", "hits": 2 }, { "query": "청년 창업", "hits": 1 }]
    }
  }
  ```

  `subscribers` = `subscribers` 행 전체(미인증 포함), `activeSubscribers` = Double Opt-in 완료(`verified = 1`), `newSubscribers` = 그 날짜(KST) 에 `created_at` 이 들어온 수.
  `mcp` = 그 날짜(KST) 의 `/mcp` 호출 집계. `byTool` 은 도구명별 `tools/call` 횟수, `byClient` 는 `initialize` 의 `clientInfo.name`(우선) 또는 `User-Agent` 를 고정 라벨(`ChatGPT`·`Claude`·`Perplexity`·`Gemini`·`Copilot`·`Cursor`·`MCP-Inspector`·`curl`·`python`·`node`·`postman`·`browser`·`unknown`)로 분류한 횟수, `topQueries` 는 `search_benefits` 검색어(`keyword`)를 정규화(앞뒤 공백·공백 축소·소문자·NFC·40자 제한)하고 이메일·전화번호·13자리 이상 숫자가 든 검색어는 버린 뒤 센 상위 20개다. 한 날짜에 새로 만드는 검색어 키는 200개까지다. IP·원문 User-Agent·공고 ID·제목은 저장하지 않는다. 구현: `src/lib/mcp/metrics.ts`(키는 `rate_limits` 의 `mcp:{날짜}:client:{라벨}`, `mcp:{날짜}:q:{검색어}`, 마이그레이션 없음).
- 호출 예: `curl -H "Authorization: Bearer $STATS_TOKEN" https://mybenefitradar.com/api/stats/daily?date=2026-12-09`
- 구현: `src/lib/stats/http.ts`, Worker 라우팅은 `worker/index.ts`, 테스트는 `tests/stats.test.ts`.

## 직접 해야 할 설정 순서
1. **Brevo 가입** → Senders, Domains & Dedicated IPs → Domains 에서 `mybenefitradar.com` 추가 → 안내되는 DNS 레코드(Brevo code TXT, DKIM CNAME/TXT, DMARC TXT)를 Cloudflare DNS 에 등록 → Authenticate. SPF 는 `v=spf1 include:spf.brevo.com ~all` (이미 SPF 가 있으면 include 만 추가).
2. Brevo → SMTP & API → API Keys 에서 **API 키 발급**.
3. **D1 생성**: `npx wrangler d1 create benefit-radar` → 출력된 `database_id` 를 `wrangler.jsonc` 의 `REPLACE_WITH_D1_DATABASE_ID` 에 넣고 커밋.
4. **마이그레이션 적용**: `sync-grants.yml` 의 `Apply D1 migrations` 단계가 배포 직전에 `wrangler d1 migrations apply benefit-radar --remote` 를 자동 실행한다. 직접 할 일은 없다(토큰에 D1 Edit 권한이 있어야 함 — 6번).
   - 이미 적용된 마이그레이션은 D1 의 `d1_migrations` 표로 관리되므로 매일 반복 실행해도 안전하다. 이 단계가 실패하면 배포는 중단된다(스키마가 어긋난 채 새 Worker 가 올라가는 것을 막기 위해).
   - 워크플로 머지 전에 먼저 적용하거나 수동으로 돌리려면: `npx wrangler d1 migrations apply benefit-radar --remote`
   - `0002_subscriber_benefit_types` 가 아직 적용되지 않은 DB 라도 신청 자체는 실패하지 않는다(혜택 유형 조건만 저장되지 않고 `'전체'`로 처리, Worker 로그에 경고). 혜택 유형 필터가 실제로 동작하려면 마이그레이션을 적용해야 한다.
5. **Worker 시크릿**: `npx wrangler secret put BREVO_API_KEY` (선택: `RATE_LIMIT_SALT` 임의 문자열).
   - 통계 API 를 쓰려면 `npx wrangler secret put STATS_TOKEN` 에 긴 임의 문자열을 넣는다. 등록하지 않으면 `/api/stats/daily` 는 503 이고, 등록한 뒤에는 같은 값을 `Authorization: Bearer` 로 보낸다.
6. **GitHub 등록** — Secrets: `BREVO_API_KEY`. Variables(또는 Secrets): `BREVO_SENDER_EMAIL`(예: noreply@mybenefitradar.com), `D1_DATABASE_ID`, `PUBLIC_SITE_URL=https://mybenefitradar.com`. 기존 `CLOUDFLARE_API_TOKEN` 에 **Account > D1 > Edit** 권한을 추가하세요.
7. 3번 커밋 후 머지 → 배포. 이후 Actions 에서 `sync-grants` 를 dry_run 으로 한 번 돌려 `Dry-run alerts` 단계를 확인합니다.

`database_id` 를 바꾸기 전에 머지하면 배포 시 D1 바인딩 오류가 날 수 있으니 3번을 먼저 하세요.

## 관리자 페이지 (`/admin`)

- 구독자 요약(전체·인증·미인증·최근 7일 신규·최근 알림 수신)·대상/혜택 유형 분포·구독자 목록을 보여주는 읽기 전용 페이지.
- 토큰: `npx wrangler secret put ADMIN_TOKEN` (없으면 `STATS_TOKEN` 폴백, 둘 다 없으면 503). `Authorization: Bearer` 또는 로그인 폼(HttpOnly 서명 쿠키, 8시간).
- 이메일은 기본 마스킹이며 `?full=1` 일 때만 전체 표시. 모든 응답은 `noindex`·`no-store`. 발송 이력 테이블은 없어 `last_notified_on` 기준으로 집계한다.

## 가이드 자동 초안 (`.github/workflows/draft-guides.yml`)

- 매월 1일·15일 09:00 KST + 수동 실행. `GEMINI_API_KEY` 가 없으면 건너뛴다. 초안은 draft PR(`bot/draft-guides`)로만 올라가며 사람이 사실관계를 검토 후 머지한다.
- 모델은 `DRAFT_GEMINI_MODEL`(기본 `gemini-3.5-flash`, 상위 Flash) — `sync-grants` 의 `GEMINI_MODEL` 과 별개. 주제당 최대 3회 시도(실패 사유를 다음 시도 프롬프트에 넣어 재작성). 검증을 모두 통과한 초안이 0편이면 Actions 로그에 `::warning::` 으로 남는다.
- 저장소 설정 *Settings → Actions → General → Allow GitHub Actions to create and approve pull requests* 를 켜야 PR 이 만들어진다.
