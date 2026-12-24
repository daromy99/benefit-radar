# 혜택레이더

정부·지자체 지원사업과 숨은 환급금을 대상·지역·유형으로 걸러 보여 주고 공식 신청 페이지로 연결하는 정적 사이트(Astro + Tailwind v4)와, 공공 API 수집 → AI 요약 → 저장 파이프라인입니다. 기획·설계는 [`docs/PRD.md`](docs/PRD.md), [`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md) 참고.

> 본 사이트는 정부·공공기관의 공식 사이트가 아닙니다.

## 로컬 실행

Node 22 이상 필요.

```bash
npm install
npm run sync:mock   # 샘플 공고 20건 생성 (src/content/grants/sample-*.json, 모두 isSample: true)
npm run dev         # http://localhost:4321
```

샘플이 있는 동안 전 페이지는 `noindex` 이며 상단에 "샘플 데이터" 배너가 표시됩니다.

## 스크립트

| 명령 | 설명 |
|---|---|
| `npm run dev` / `build` / `preview` | Astro 개발 서버 / 정적 빌드(`dist/`) / 빌드 미리보기 |
| `npm test` | Vitest (날짜·상태·필터·정규화·그룹키·가드·파이프라인) |
| `npm run check` | `astro check` (타입 검사) |
| `npm run sync:mock` | mock 소스 + mock AI 로 샘플 20건 생성 |
| `npm run sync -- --source=real` | 실 API 수집. 옵션: `--dry-run`, `--full`, `--ai=mock\|gemini\|none` |
| `npm run og` | 카테고리 OG 이미지 재생성 (`public/og/`, 한글 폰트 필요) |
| `npm run deploy` | `wrangler deploy` (Workers Static Assets) |

`SITE_ENV=production npm run build` 는 샘플 데이터가 있으면 **의도적으로 실패**합니다. 실데이터 동기화(`--source=real`)는 기존 샘플 파일을 자동 정리합니다.

## 환경변수 / 시크릿

`.env.example` 참고. 로컬은 `.env`, CI 는 GitHub **Secrets**(키류)와 **Variables**(공개 값)에 등록합니다.

| 이름 | 구분 | 설명 |
|---|---|---|
| `DATA_GO_KR_KEY` | Secret | 공공데이터포털 **Decoding** 키 (보조금24, K-Startup 공용) |
| `BIZINFO_KEY` | Secret | 기업마당 API 인증키(crtfcKey) |
| `GEMINI_API_KEY` | Secret | Gemini API 키 (없으면 AI 가공 생략, 원문 기반 최소 요약 + noindex) |
| `MAX_AI_ITEMS_PER_RUN` | Variable | 1회 AI 가공 상한 (기본 50) |
| `GEMINI_RPM` | Variable | Gemini 분당 호출 수 (기본 15 → 호출 간 4초). 429 시 대기 후 최대 3회 재시도 |
| `AI_TIME_BUDGET_MIN` | Variable | AI 가공 시간 예산(분, 기본 40). 초과 시 남은 건은 다음 실행으로 이월 |
| `CLOSED_RETENTION_DAYS` | Variable | 마감 후 보관 일수 (기본 30). 초과분은 수집하지 않고 기존 파일도 삭제 |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Secret | Workers 배포 (토큰: Workers 편집 권한) |
| `SITE_ENV` | 빌드 | `production` 이면 샘플 포함 시 빌드 실패, noindex 해제 |
| `PUBLIC_SITE_URL` | Variable | canonical·sitemap·OG 의 기준 URL |
| `PUBLIC_ADSENSE_CLIENT` (+ `PUBLIC_ADSENSE_SLOT_DETAIL/LIST`) | Variable | 애드센스 승인 후 설정. 비면 광고 미렌더(자리만 예약) |
| `PUBLIC_CONTACT_EMAIL`, `GEMINI_MODEL` | Variable | 문의 이메일, 사용 모델(기본 gemini-3.5-flash-lite) |
| `DRAFT_GEMINI_MODEL` | Variable | 가이드 초안 생성 모델(기본 **gemini-3.5-flash**). `sync-grants` 의 `GEMINI_MODEL` 과 별개 |

**초기 AI 집중 가공**: 처음 2~3일은 Variable `MAX_AI_ITEMS_PER_RUN=350` 으로 올려 마감 임박·접수중 공고부터 가공하고, 끝나면 이 Variable 을 지워 기본값(50)으로 되돌립니다. 429 가 계속되면 Gemini 무료 등급 한도일 수 있으니 `GEMINI_RPM` 을 낮추거나 결제 등급을 확인하세요. 3건 연속 한도 초과 시 그날 AI 가공은 중단되고 남은 건은 다음 실행으로 이월됩니다.

키가 없는 소스는 로그에 "건너뜀"만 남기고 실패로 처리하지 않습니다.

## 배포

1. GitHub 저장소 생성 후 push (아직 커밋/푸시는 하지 않은 상태입니다).
2. 위 Secrets / Variables 등록.
3. `.github/workflows/sync-grants.yml` 이 매일 06:00 KST 에 **수집 → 테스트 → 프로덕션 빌드 → (변경 시) 커밋 → wrangler 배포**를 한 워크플로로 수행합니다. 수동 실행은 Actions 탭의 *Run workflow* (`full`, `dry_run` 옵션).
4. 처음 배포 전에 실데이터 동기화를 한 번 돌려 샘플을 제거해야 프로덕션 빌드가 통과합니다.
5. 도메인은 Cloudflare Workers 의 Custom Domain 으로 연결하고 GitHub Variable `PUBLIC_SITE_URL` 을 갱신합니다 (canonical·사이트맵·`robots.txt` 가 이 값으로 생성됨).

## SEO 색인 가드 · 사이트맵

같은 배포본이 여러 호스트에서 열리므로, **본도메인(`PUBLIC_SITE_URL` 의 호스트)에서만 색인**되게 막는다.

| 경로 | 처리 | 위치 |
| --- | --- | --- |
| 정적 페이지(HTML·XML 등) | 본도메인·`www` 외 호스트는 `X-Robots-Tag: noindex, nofollow` | `public/_headers` (`https://:worker.<계정>.workers.dev/*`) |
| Worker 가 만든 응답(`/api`·`/mcp`·`/admin`) | 같은 헤더를 코드로 부착 | `src/lib/seo/host.ts` → `worker/index.ts` |
| `/sitemap.xml` | `/sitemap-index.xml` 로 **301** (`@astrojs/sitemap` 은 index 파일만 만든다) | `public/_redirects` |
| `/robots.txt` | `Sitemap: <PUBLIC_SITE_URL>/sitemap-index.xml` 자동 생성 | `src/lib/robots.ts` |

`<meta name="robots">` 는 빌드 값이라 호스트별로 달라질 수 없어, 호스트 구분은 응답 헤더(`_headers`)가 맡는다.

배포 후 확인 (한 줄씩):

```bash
curl -sI https://mybenefitradar.com/ | grep -i x-robots        # (없음) — 본도메인은 색인 허용
curl -sI https://benefit-radar.hyetaek-radar.workers.dev/ | grep -i x-robots   # noindex, nofollow
curl -sI https://mybenefitradar.com/sitemap.xml | grep -iE '^HTTP|^location'   # 301 → /sitemap-index.xml
curl -s https://mybenefitradar.com/robots.txt | tail -2        # Sitemap: .../sitemap-index.xml
```

## AI 에이전트 대응 (GEO · MCP)

- `/robots.txt`: 주요 AI 크롤러(GPTBot·ClaudeBot·PerplexityBot·Google-Extended·Yeti 등) 명시 허용. `/llms.txt`, `/llms-full.txt`: verified 환급금 + AI 요약 완료 공고만 담은 마크다운 요약.
- **원격 MCP 서버 `POST /mcp`** (인증 없음·읽기 전용, Streamable HTTP·무상태 JSON 응답). 도구: `search_benefits`, `get_grant_detail`, `get_refund_detail`, `list_urgent_deadlines`.
  - `get_grant_detail(id | title)`: 공고의 핵심 요약(`summary3`)·신청 자격(`eligibility`)·제외 대상(`exclusions`)·준비 서류(`documents`)·신청 방법(`howToApply`)·FAQ 를 반환한다. 검색용 `d/{n}.json` 버킷(8건 단위)에 상세 필드를 포함하고, ID 조회는 `idx/id/{shard}.txt`(16색인) → rank → 버킷 순으로 찾는다.
  - 호출 계측: `/mcp` 요청의 메서드(`initialize`·`tools/list`·`tools/call`)와 도구명별 횟수, 접속 AI 라벨(`byClient` — `initialize` 의 `clientInfo.name` 또는 User-Agent 를 고정 라벨로 분류), 익명 검색어(`topQueries` — `search_benefits` 의 `keyword` 를 정리·40자 제한·개인정보 제외해 검색어별 횟수만)를 D1 `rate_limits` 카운터에 날짜(KST)별로 기록한다(IP·원문 User-Agent·공고 ID 미저장, 마이그레이션 없음). `/admin` 화면의 "MCP 호출" 카드와 `GET /api/stats/daily` 의 `mcp` 필드에서 본다.
  - 구조: `worker/index.ts`(얇은 엔트리) → `src/lib/mcp/`(프로토콜·도구·검색, 의존성 없음). `wrangler.jsonc` 의 `run_worker_first: ["/mcp"]` 로 **/mcp 만 Worker 를 거치고** 정적 페이지는 기존처럼 Worker 없이 서빙(무료 티어 요청 한도 미소모).
  - 데이터: 빌드 때 `src/pages/mcp-data/[...file].ts` 가 `dist/mcp-data/`(미리 정렬한 텍스트 줄 인덱스 + 지역별 분할 + 8건 단위 상세 버킷 + ID 샤드 색인 16개)를 만든다. Worker 는 요청마다 전체 JSON 을 파싱하지 않고 줄 스캔 후 결과가 속한 작은 버킷만 읽는다(무료 티어 CPU 10ms 대응). `npm run bench:mcp` 로 로컬 측정.
  - 개인정보: 인덱스는 허용 필드만 담고, 검색어가 주민등록번호·전화번호·이메일 형태면 거부, `observability` 꺼짐(요청 로그 없음). 호출 카운터에는 메서드·도구명·접속 AI 라벨 횟수와, 개인정보를 거르고 40자로 줄인 검색어별 횟수만 익명으로 쌓인다.
- 로컬 확인: `npm run build` 후 `npx wrangler dev` → `npx @modelcontextprotocol/inspector` 에서 `http://localhost:8787/mcp` (Transport: Streamable HTTP).
- Claude 연결: 사용자 정의 → 커넥터 → + 추가 → '사용자 정의 커넥터 추가' → URL `https://<도메인>/mcp` (무료 플랜은 1개까지).
- ChatGPT 연결: 웹에서 플러그인 → + → '맞춤형 MCP 서버 추가' → URL `https://<도메인>/mcp` (Business·Enterprise·Edu 워크스페이스에서 사용 가능, 개인 Pro는 읽기 전용).
- 사람이 볼 수 있는 안내 UI: 푸터 `🤖 For AI` 링크, `/about#ai` 연결 안내 박스(주소·예시 질문 복사), 메인·환급금 목록 하단 1줄 안내. 모두 정적 HTML 이라 Worker 요청을 쓰지 않는다. 복사 주소는 `PUBLIC_SITE_URL` 기준.
- 운영 점검:
  - [ ] Cloudflare 대시보드 → Workers → benefit-radar → Metrics 에서 CPU time P99 가 10ms 미만, 오류(exceededCpu) 0건인지 확인
  - [ ] 커스텀 도메인 연결 후 WAF → Rate limiting rules(무료 1개)로 `/mcp` 경로 IP당 요청 제한 (예: 10초 60회)

## 운영자 TODO (Phase 1 이후)

- [ ] 공공데이터포털: 「행정안전부_대한민국 공공서비스 정보」, 「창업진흥원_K-Startup 조회서비스」 활용신청 / 기업마당 API 인증키 신청
- [ ] Gemini API 키 발급 → GitHub Secrets 등록
- [ ] Cloudflare API 토큰(Workers 편집) + Account ID → GitHub Secrets
- [x] 환급금 허브 7건 사실 확인 후 `reviewStatus: verified` 전환 (2026-11-29 확인 — 국제질병퇴치기금 환급은 외교부 `mofa.tour-refund.kr`, 2026-10-30 개시)
- [ ] 도메인 구입·연결, `PUBLIC_SITE_URL` / `ads.txt` 갱신
- [ ] 실 API 첫 호출 후 응답 필드가 어댑터(`scripts/sources/*.ts`)의 매핑과 맞는지 확인 (필드명은 공개 명세 기준으로 작성됨, 미검증)
- [ ] 문의 이메일(`PUBLIC_CONTACT_EMAIL`), 방문 분석 도입 시 `/privacy` 갱신
- [ ] 고품질 공고 30~50건 확인 후 Search Console 등록, 애드센스 신청
- [ ] 카카오톡 공유 미리보기가 갱신되지 않으면 카카오 공유 디버거에서 캐시 초기화
- [ ] **AI 크롤러 차단 해제 확인** (커스텀 도메인 연결 후, workers.dev 는 해당 없음): Cloudflare 대시보드 → 도메인 → Security(또는 AI Crawl Control)에서 "AI 봇/크롤러 차단"이 꺼져 있는지, "관리형 robots.txt"가 꺼져 있는지 확인. 켜져 있으면 `robots.txt` 의 허용 규칙과 무관하게 GPTBot·ClaudeBot 등이 403 으로 막힘
- [ ] 네이버 서치어드바이저에 사이트 등록 + 사이트맵 제출 (네이버 AI 브리핑은 Yeti 크롤링 기반)
- [ ] **옛 workers.dev 배포본 정리**: Cloudflare 대시보드 → Workers → `hyetaek-radar`(이전 이름의 Worker) 삭제 또는 workers.dev 비활성화 → Google 서치콘솔·네이버 서치어드바이저에서 `hyetaek-radar.hyetaek-radar.workers.dev` 색인 제거 요청 (2026-12-13 기준 이 주소가 구글·네이버에 색인되어 본도메인과 경쟁)

## 구조

```
scripts/        수집·가공 파이프라인 (sync.ts, sources/, lib/, ai/, fixtures/)
src/lib/        schema(zod) · date(KST) · status · filter · similar · labels · site
src/content/    grants/*.json (자동 생성), refunds/*.md (수동, draft → verified)
src/pages/      /, /grants/[slug], /refunds, /saved, /about, /contact, /privacy, /terms, 404
tests/          Vitest
data/state/     last-run.json (실행 리포트·heartbeat)
```
