# 혜택레이더 — 기획 검토 & 상세 구현 계획

> 원본 기획서: [PRD.md](PRD.md) · 작성일 2026-11-28 · 대상: Phase 1 (MVP 뼈대)

---

## A. 기획서에서 빠진 엣지케이스 (우선순위순)

### 🔴 치명적 — 설계에 반드시 반영

| # | 엣지케이스 | 왜 문제인가 | 대응 |
|---|---|---|---|
| 1 | **마감일이 "날짜"가 아닌 공고가 다수** | 보조금24 서비스 대부분은 `상시`, `예산 소진 시까지`, `연중`, `별도 공지` 같은 자유 텍스트. D-Day 로직이 날짜만 가정하면 절반 이상이 깨짐 | `period.kind = fixed \| always \| budget \| unknown` + `rawText` 원문 보존. D-Day는 `fixed`만, 나머지는 `상시`/`예산소진시` 배지 |
| 2 | **정적 빌드 시점의 D-Day가 하루 종일 고정됨** | 06:00 빌드 후 그날 자정이 지나거나, 빌드가 며칠 실패하면 "D-1"이 계속 노출 → 잘못된 정보 | 빌드 시 1차 렌더 + **클라이언트 JS가 KST 기준으로 상태/D-Day 재계산** (`data-start`/`data-end` 속성) |
| 3 | **타임존** | GitHub Actions는 UTC. `new Date()`로 날짜 비교하면 KST 00:00~09:00 사이 하루 어긋남 | 모든 날짜 계산은 `src/lib/date.ts`의 KST 유틸만 사용. cron은 `0 21 * * *`(UTC) = 06:00 KST |
| 4 | **API 일부 장애 시 공고 대량 삭제** | 기업마당만 500 에러 → "응답에 없음 = 삭제"로 처리하면 수백 건이 사라지고 커밋됨 | 소스별 독립 실패 처리, **연속 3회 미수신 시에만 `lifecycle: removed`**, 활성 건수 30% 이상 급감 시 **커밋 중단(드롭 가드)** |
| 5 | **AI 환각(금액·자격 날조)** | "최대 300만원"을 AI가 만들어내면 클레임·신뢰 붕괴. 기획서의 "법적 책임" 대응이 표시 문구뿐 | 금액·날짜·URL은 **원천 데이터 필드에서만** 채움(AI 금지). AI 출력의 숫자가 원문에 없으면 `grounded:false` → 해당 블록 비노출 + 재생성 대기. 페이지에 "AI 요약" 라벨 |
| 6 | **지역 공고 '중복 제거'가 오병합** | 강남구 출산장려금 vs 부산 출산장려금은 금액·자격이 다른 별개 사업. 제목만 보고 합치면 틀린 정보 | 삭제가 아닌 **그룹화(`groupKey`)만** 수행. 개별 페이지는 유지하되 Phase 2에 "사업 유형 허브(지역별 비교표)" 페이지 추가 |
| 7 | **Google '대량 생성 콘텐츠(scaled content abuse)' 정책** | 거의 같은 AI 페이지 수천 개 → 애드센스 거절보다 더 나쁜 검색 페널티 가능 | `indexable` 플래그: AI 가공 완료 + grounded + 본문 충분한 페이지만 index, 나머지 `noindex`. 애드센스 신청은 **고품질 30~50건 + 환급금 허브** 위주 |
| 8 | **GITHUB_TOKEN 푸시는 다른 워크플로를 트리거하지 않음** | "커밋 → push 이벤트로 배포 워크플로 실행" 구조로 짜면 배포가 영원히 안 일어남 | 수집·빌드·배포를 **한 워크플로 안에서** 처리 (`wrangler deploy`) |
| 9 | **샘플 데이터가 프로덕션에 배포** | 가짜 공고가 실제 정보처럼 노출 = 허위 정보 | 모든 샘플은 `isSample: true`. `SITE_ENV=production` 빌드에서 **샘플 포함 시 빌드 실패**. 개발 모드엔 상단 "샘플 데이터" 배너 + 전 페이지 `noindex` |

### 🟠 중요 — Phase 1 구조에 자리만 만들어두기

| # | 엣지케이스 | 대응 |
|---|---|---|
| 10 | **Cloudflare Workers Static Assets 파일 수 한도 (버전당 20,000개)** — 보조금24만 1만 건 이상 | `removed` 후 12개월 경과 공고는 빌드 제외, OG 이미지는 공고별이 아닌 **카테고리별 6장** 고정 |
| 11 | **슬러그 불안정** — 한글 제목 기반 슬러그는 제목 수정 시 URL이 바뀌어 SEO 자산 소멸 | `slug = {source}-{sourceId}` (예: `gov24-000000465790`). 제목은 `<title>`·H1에만 |
| 12 | **연도별 반복 사업** (2026년 → 2027년 공고) | `seriesKey`로 묶어 마감된 구 연도 페이지 상단에 "2027년 공고가 열렸습니다" 링크 |
| 13 | **"비슷한 신청 가능 지원금 3개"가 0건** | 같은 대상 → 같은 유형 → 전국 상시 순으로 폴백, 그래도 없으면 카테고리 목록 링크 |
| 14 | **API 키 인코딩 이중화** (공공데이터포털 Encoding/Decoding 키 혼동) | 항상 **Decoding 키**를 저장하고 `URLSearchParams`가 인코딩. 키 형식 검사 로그 |
| 15 | **공공데이터포털 일일 호출 한도** (개발계정 보통 1,000~10,000회) | 목록 API는 페이지 단위 전체 수집, 상세 API는 `sourceHash` 변경분만. 호출 수 리포트 |
| 16 | **AI 비용 폭주** (최초 실행 시 수천 건) | `MAX_AI_ITEMS_PER_RUN`(기본 50) 상한, 우선순위 = 마감 임박 > 신규 > 인기 카테고리. 나머지는 다음 날 이월 |
| 17 | **소스 URL 신뢰성/피싱** — API의 신청 URL이 http·오타·리다이렉트 | 공식 도메인 화이트리스트(`*.go.kr`, `*.or.kr` 등) 외 URL은 "공식 기관 홈" 버튼으로 대체. 주기적 링크 체크(Phase 2) |
| 18 | **필터 의미 정의** — 칩 다중 선택이 AND인지 OR인지 미정 | **그룹 내 OR, 그룹 간 AND**. `전체`/`전국`은 배타적. 지역 `서울` 선택 시 `전국` 공고도 포함 |
| 19 | **필터 상태 공유/뒤로가기** | 필터 상태를 URL 쿼리(`?a=youth&r=서울&t=cash&s=open`)와 동기화 |
| 20 | **전체 데이터 클라이언트 필터링 시 JS 페이로드** | 카드 렌더용 **경량 인덱스 JSON**(필드 최소화)을 지연 로딩. 첫 24건은 SSG로 HTML에 포함(무JS·SEO) |
| 21 | **FAQPage 리치결과는 2023년부터 정부·의료 사이트로 제한** | JSON-LD는 넣되 리치결과 기대치는 낮춤. 핵심은 `BreadcrumbList`·`WebPage(dateModified)` |
| 22 | **애드센스 Auto ads가 CLS 유발** | **수동 광고 단위만** 사용, Auto ads OFF. 슬롯은 브레이크포인트별 `min-height` 예약 |
| 23 | **공공누리 출처표시 의무** | 모든 상세 페이지 하단에 "출처: 행정안전부 공공서비스 정보(공공데이터포털)" 등 소스별 표기 |
| 24 | **정부 사칭 오인** | 정부 상징·보조금24 로고 사용 금지, 푸터에 "본 사이트는 정부·공공기관의 공식 사이트가 아닙니다" 고정 |
| 25 | **GitHub Actions 스케줄 60일 무활동 시 자동 비활성화** | 매일 `data/state/last-run.json`에 실행 기록을 커밋(변경 없어도 heartbeat) |
| 26 | **동시 실행 레이스** (수동 실행 + 스케줄 겹침 → push 충돌) | `concurrency: sync-grants` + push 전 `git pull --rebase` |
| 27 | **카카오톡 공유** — Kakao JS SDK는 앱 키·도메인 등록 필요 | Phase 1은 Web Share API + URL 복사 폴백. OG 메타 완비. 카카오 캐시 초기화 방법을 운영 문서에 기록 |
| 28 | **환급금 허브의 사실 정확성** | 수동 MD는 `reviewStatus: draft \| verified`. `draft`는 noindex. **운영자가 공식 사이트 확인 후 verified로 전환** |

### 🟡 개선 — Phase 2 이후

- 개인정보처리방침에 AdSense 쿠키·GA·localStorage(관심 공고) 명시. EEA 트래픽은 비개인화 광고로 처리
- 금액 표기 다양성(`월 30만원×12개월`, `무료`, `이자 2%p 지원`) → 표시용 `amountText` + 정렬용 `amountMax`(원) 분리
- sitemap 5만 URL 초과 대비 분할(`@astrojs/sitemap` 자동 지원), `lastmod`는 `verifiedAt` 기준
- 접근성: 칩은 `<button aria-pressed>`, 서류 체크리스트는 공고별 localStorage 저장

---

## B. 아키텍처 결정 (ADR 요약)

| 결정 | 선택 | 이유 |
|---|---|---|
| 프레임워크 | Astro 최신 안정판, `output: 'static'`, TypeScript strict | 기획서 유지 |
| 스타일 | Tailwind CSS v4 (`@tailwindcss/vite`) | Astro 공식 권장 방식 |
| 스키마 | `astro/zod` 단일 인스턴스를 스크립트·콘텐츠 컬렉션이 공유 (`src/lib/schema.ts`) | zod 버전 불일치 방지 |
| 콘텐츠 | Content Layer `glob` 로더: `src/content/grants/*.json`, `src/content/refunds/*.md` | 파일 1건 = 공고 1건 → Git diff로 변경 추적 |
| 클라이언트 | Vanilla TS (Astro `<script>`), 프레임워크 없음 | 번들 최소 |
| 날짜 | 직접 작성한 KST 유틸 (라이브러리 없음) | 의존성 최소, 테스트 용이 |
| 테스트 | Vitest (필터·상태·날짜 파싱·중복그룹·드롭가드) | 순수 함수 중심 |
| 스크립트 실행 | `tsx` | TS 그대로 실행 |
| AI | `AiProvider` 인터페이스 + `mock`(기본) / `gemini` 구현 | 키 없이 파이프라인 전체 테스트 |
| 배포 | GitHub Actions 내 `wrangler deploy` (Workers Static Assets, `assets.directory = ./dist`) | #8 대응, Workers Builds 빌드 시간 제한 회피 |
| URL | `/grants/{source}-{sourceId}`, `/refunds/{slug}` | #11 대응 |

---

## C. 데이터 모델 (`src/lib/schema.ts`)

```ts
Grant {
  id: string                 // `${source}-${sourceId}` = slug
  source: 'gov24' | 'bizinfo' | 'kstartup' | 'sample'
  sourceId: string
  sourceUrl: string          // 공식 상세 페이지
  applyUrl: string | null    // 공식 신청 페이지 (화이트리스트 통과분만)
  title: string
  agency: string             // 소관 기관
  groupKey: string           // 정규화 제목 기반 그룹 키 (중복 '그룹화'용)
  seriesKey: string | null   // 연도 제거한 반복 사업 키
  audiences: ('worker'|'business'|'founder'|'parent'|'youth'|'senior')[]
  regions: ('전국'|'서울'|'부산'|'대구'|'인천'|'광주'|'대전'|'울산'|'세종'|'경기'|'강원'|'충북'|'충남'|'전북'|'전남'|'경북'|'경남'|'제주')[]
  regionDetail: string | null            // 시군구
  benefitTypes: ('cash'|'voucher'|'loan'|'housing'|'startup')[]
  benefit: { headline: string; amountText: string | null; amountMax: number | null }
  period: { kind: 'fixed'|'always'|'budget'|'unknown'; startDate: string|null; endDate: string|null; rawText: string }
  // ↓ AI 가공 필드 (원천 데이터가 우선, AI는 서술만)
  summary3: string[]          // 정확히 3개
  eligibility: string[]
  exclusions: string[]
  documents: string[]
  howToApply: string[]
  faq: { q: string; a: string }[]   // 0~5
  ai: { generated: boolean; provider: string|null; generatedAt: string|null; grounded: boolean }
  // ↓ 파이프라인 메타
  sourceHash: string          // 정규화된 원천 필드 해시
  enrichedHash: string | null // AI 가공 당시의 sourceHash (다르면 재가공 대상)
  firstSeenAt: string; lastSeenAt: string; missCount: number
  verifiedAt: string          // 화면의 "기준일"
  lifecycle: 'active' | 'removed'
  isSample: boolean
  indexable: boolean
}
```

**상태는 저장하지 않고 계산**: `getStatus(period, todayKST) → 'upcoming' | 'open' | 'closing' (D-7 이내) | 'closed' | 'always' | 'budget' | 'unknown'`

---

## D. 샘플 데이터 20건 설계

날짜를 고정하면 한 달 뒤 전부 '마감'이 되므로, **mock 소스 어댑터가 오늘(KST) 기준 상대 오프셋으로 날짜를 생성**하고 실제 파이프라인(정규화→그룹화→AI(mock)→저장)을 그대로 통과시킨다. → 샘플이 곧 파이프라인 통합 테스트.

| # | 대상 | 지역 | 유형 | 기간(오늘 기준) | 테스트 목적 |
|---|---|---|---|---|---|
| 1 | 청년 | 전국 | 금융·대출 | 상시 | `always` 배지 |
| 2 | 청년 | 서울 | 현금 | +20일 마감 | 일반 접수중 |
| 3 | 청년 | 경기 | 바우처·교육 | +3일 마감 | D-7 임박 |
| 4 | 직장인 | 전국 | 현금·환급 | +45일 마감 | 직장인 필터 |
| 5 | 직장인 | 전국 | 바우처·교육 | 예산 소진 시 | `budget` 배지 |
| 6 | 직장인·청년 | 인천 | 금융·대출 | +0일(오늘 마감) | D-Day 경계 |
| 7 | 소상공인 | 전국 | 금융·대출 | +10일 | 사업자 필터 |
| 8 | 소상공인 | 서울 | 현금 | -5일(마감) | 마감됨 + 유사 추천 |
| 9 | 소상공인 | 부산 | 바우처·교육 | +6일 | 기타 시·도 + 임박 |
| 10 | 소상공인 | 경기 | 창업·사업화 | +30~60일(시작 전) | `upcoming` 접수예정 |
| 11 | 예비창업자 | 전국 | 창업·사업화 | +25일 | K-Startup형 |
| 12 | 예비창업자·청년 | 서울 | 창업·사업화 | +2일 | 다중 대상 + 임박 |
| 13 | 예비창업자 | 대전 | 금융·대출 | -30일(마감) | 마감 + 기타 지역 |
| 14 | 육아 | 전국 | 현금 | 상시 | 육아 필터 |
| 15 | 육아 | 서울(강남구) | 현금 | 상시 | **#16과 같은 groupKey** (지역별 별개 유지 확인) |
| 16 | 육아 | 부산(해운대구) | 현금 | 상시 | 중복 그룹화 테스트 |
| 17 | 육아 | 경기 | 바우처·교육 | +15일 | — |
| 18 | 시니어 | 전국 | 현금 | 상시 | 시니어 필터 |
| 19 | 시니어 | 인천 | 바우처·교육 | 기간 미정(`unknown`) | 금액·서류 **누락 필드** 빈 상태 UI |
| 20 | 시니어·직장인 | 전국 | 금융·대출 | +12일 | 매우 긴 제목·특수문자(`「」·()`) 렌더 |

- 제목은 실제 사업 유형을 본뜨되 **실존 사업명과 동일하게 쓰지 않음**, 기관명은 실제 부처명 대신 `○○시`·`△△재단` 형태 혹은 일반 부처명 + 모든 건 `isSample: true`
- `sourceUrl`/`applyUrl`은 `https://example.go.kr/...` 형태가 아닌 **`https://www.example.com/sample/...`** (실기관 도메인 사칭 금지)

환급금 허브 (`src/content/refunds/*.md`, 수동 큐레이션, 모두 `reviewStatus: draft`로 시작):
통신비 미환급금(스마트초이스) · 카드포인트 통합조회(여신금융협회) · 국세 미수령 환급금(홈택스) · 지방세 미환급금(위택스) · 건강보험료 과오납 환급금(국민건강보험공단) · 휴면예금·보험금(서민금융진흥원) · 국제질병퇴치기금 환급(**URL 검증 필요**)

---

## E. 애드센스·SEO 친화 구조

### 시맨틱 HTML (상세 페이지)
```html
<body>
  <a class="skip-link" href="#main">본문 바로가기</a>
  <header>…<nav aria-label="주요 메뉴">…</nav></header>
  <nav aria-label="breadcrumb"><ol>홈 › 청년 › 공고명</ol></nav>
  <main id="main">
    <article>
      <header>
        <h1>공고명</h1>
        <p><span class="badge" data-status>접수중 D-12</span> <time datetime="2026-11-28">기준일 2026.11.28</time></p>
        <a rel="noopener" target="_blank">공식 신청 페이지</a> <button>공유하기</button>
      </header>
      <section aria-labelledby="sum"><h2 id="sum">3줄 핵심 요약</h2><ul>…</ul></section>
      <aside class="ad-slot" data-slot="in-article-1"/>        ← 예약 높이
      <section><h2>지원 내용 및 금액</h2><dl>…</dl></section>
      <section><h2>신청 자격</h2>…<h3>⚠ 반드시 확인할 제외 대상</h3>…</section>
      <section><h2>필요 서류 체크리스트</h2><ul><li><label><input type=checkbox>…</label></li></ul></section>
      <section><h2>자주 묻는 질문</h2><details><summary>Q</summary><p>A</p></details></section>
      <footer>출처·AI 요약 고지·면책</footer>
    </article>
    <aside aria-label="비슷한 지원금"><h2>지금 신청 가능한 비슷한 지원금</h2>…</aside>
  </main>
  <footer>about · contact · privacy · terms · 비공식 사이트 고지</footer>
</body>
```

### JSON-LD
- 전 페이지: `WebSite`(+`SearchAction`은 검색 페이지 생기면) / `Organization`(홈만)
- 상세: `BreadcrumbList` + `WebPage`(`datePublished`=firstSeenAt, `dateModified`=verifiedAt, `about`→`GovernmentService{name, provider: GovernmentOrganization{name: agency}, areaServed}`) + `FAQPage`(FAQ 있을 때만)
- 환급금: `BreadcrumbList` + `HowTo` 대신 `WebPage`(HowTo 리치결과도 종료됨)

### CLS 0 광고 슬롯 (`AdSlot.astro`)
```astro
<aside class="ad-slot" data-variant="in-article" aria-label="광고">
  <!-- 높이를 먼저 예약: 모바일 min-h-[280px] / 데스크톱 min-h-[250px], width 100% -->
  {adsenseClient
    ? <ins class="adsbygoogle" style="display:block;min-height:inherit" data-ad-client=… data-ad-slot=… data-ad-format="auto" data-full-width-responsive="true" />
    : <div class="ad-placeholder" aria-hidden="true">광고 영역</div>  /* dev에서만 보임, prod 미승인 상태엔 빈 예약 공간 */}
</aside>
```
- 배치: 상세 3곳(요약 아래 / 서류 아래 / 사이드·하단), 목록 1곳(카드 8개마다 1회, 최대 3)
- 애드센스 스크립트는 `PUBLIC_ADSENSE_CLIENT` 환경변수 있을 때만 `async` 로드, Auto ads 비활성
- `public/ads.txt` 템플릿 (승인 후 pub ID 입력)

---

## F. GitHub Actions 증분 파이프라인

```text
scripts/
├── sync.ts                  # 오케스트레이터 (CLI: --source=mock|real --dry-run --full)
├── sources/
│   ├── types.ts             # SourceAdapter { id; fetchList(): RawItem[]; toDraft(raw): GrantDraft }
│   ├── mock.ts              # fixtures/sample-grants.ts (상대 날짜) → Draft
│   ├── gov24.ts             # api.odcloud.kr/api/gov24/v3/serviceList · serviceDetail · supportConditions
│   ├── bizinfo.ts           # bizinfo.go.kr bizinfoApi (별도 crtfcKey)
│   └── kstartup.ts          # 공공데이터포털 K-Startup 조회서비스
├── lib/
│   ├── normalize.ts         # 기간 파싱(상시/예산소진/YYYY.MM.DD~), 지역·대상·유형 매핑
│   ├── dedup.ts             # normalizeTitle, groupKey, seriesKey
│   ├── hash.ts              # sourceHash (정렬된 정규화 필드 sha256)
│   ├── store.ts             # src/content/grants/*.json 읽기/쓰기, missCount·lifecycle 갱신
│   └── guards.ts            # 드롭 가드, URL 화이트리스트, 샘플-프로덕션 가드
├── ai/
│   ├── provider.ts          # AiProvider 인터페이스, 출력 zod 스키마
│   ├── mock.ts              # 원문 기반 결정론적 요약 (키 없이 동작)
│   ├── gemini.ts            # GEMINI_API_KEY, JSON 모드
│   ├── prompt.ts            # "원문에 없는 숫자·조건 생성 금지" 시스템 프롬프트
│   └── grounding.ts         # AI 출력 숫자 ⊂ 원문 숫자 검사 → grounded
└── fixtures/sample-grants.ts
```

**sync.ts 흐름**
1. 소스별 `fetchList()` — 각자 try/catch, 실패 소스는 "이번 실행 미수신 아님"으로 처리 (missCount 증가 안 함)
2. `toDraft` → 정규화 → `sourceHash` 계산
3. 기존 저장분과 비교: 신규 / 변경(hash 다름) / 동일 / 미수신(성공한 소스에서만 missCount+1, 3 이상 → `removed`)
3-1. **마감 정리**: fixed 기간이 마감 후 `CLOSED_RETENTION_DAYS`(기본 30)일을 초과한 공고는 신규 수집·AI 대상에서 제외하고 기존 파일은 삭제 (`counts.prunedClosed`). 드롭 가드의 before/after 에서도 제외
4. **드롭 가드**: 활성 건수가 이전 대비 30% 넘게 줄면 exit 1 (커밋 안 됨)
5. AI 대상 = `enrichedHash !== sourceHash`, 우선순위 정렬 후 `MAX_AI_ITEMS_PER_RUN`까지만
6. AI 출력 zod 검증 + grounding 검사 → 실패 시 원문 기반 최소 요약으로 대체 + `indexable:false`
7. JSON 저장(키 정렬, 안정적 포맷 → diff 최소화), `data/state/last-run.json`에 리포트(소스별 건수·호출 수·AI 처리 수·실패)

**`.github/workflows/sync-grants.yml`**
```yaml
on:
  schedule: [{ cron: '0 21 * * *' }]     # 06:00 KST
  workflow_dispatch:
    inputs: { full: {type: boolean}, dry_run: {type: boolean} }
concurrency: { group: sync-grants, cancel-in-progress: false }
permissions: { contents: write }
jobs:
  sync:
    runs-on: ubuntu-latest
    timeout-minutes: 30
    steps:
      - checkout → setup-node(22, cache npm) → npm ci
      - npm run sync -- --source=real   (env: DATA_GO_KR_KEY, BIZINFO_KEY, GEMINI_API_KEY, MAX_AI_ITEMS_PER_RUN)
      - npm test
      - SITE_ENV=production npm run build      # 샘플 포함 시 실패
      - git add src/content data/state && commit "chore(data): sync YYYY-MM-DD" (변경 있을 때) → pull --rebase → push
      - cloudflare/wrangler-action deploy  (CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID)
      - 실패 시: 리포트 artifact 업로드 (+ Phase 2: 이슈 자동 생성)
```

---

## G. Phase 1 구현 범위 & 완료 기준

1. Astro + Tailwind v4 + TS strict + Vitest + tsx 초기화, `wrangler.jsonc`, `.gitignore`, `.env.example`
2. `src/lib/`: `schema.ts`, `date.ts`(KST), `status.ts`, `filter.ts`, `similar.ts`, `labels.ts`(한글 라벨 매핑), `site.ts`(사이트 설정)
3. 파이프라인: `npm run sync:mock` 한 번으로 샘플 20건 JSON 생성 (mock 소스 + mock AI). 실 API 어댑터 3종은 엔드포인트·필드 매핑을 갖춘 키 게이트 구현(키 없으면 skip 로그)
4. 페이지: `/`(필터·검색·URL 동기화·무JS 폴백), `/grants/[slug]`, `/refunds`, `/refunds/[slug]`, `/about`, `/contact`, `/privacy`, `/terms`, `404`
5. 컴포넌트: `BaseLayout`(메타·OG·canonical·JSON-LD·noindex 제어), `Header`, `Footer`, `FilterBar`, `GrantCard`, `StatusBadge`, `ShareButton`, `AdSlot`, `Breadcrumbs`, `DocChecklist`, `SimilarGrants`, `SampleBanner`, `Disclaimer`
6. SEO: `@astrojs/sitemap`(noindex 페이지 제외), `robots.txt`, `public/ads.txt` 템플릿, 카테고리 OG 이미지(SVG→정적)
7. `.github/workflows/sync-grants.yml` + `README.md`(로컬 실행·키 등록·배포 방법)

**완료 기준 (Definition of Done)**
- `npm run sync:mock && npm test && npm run build` 모두 통과
- `SITE_ENV=production npm run build`는 샘플 존재 시 의도대로 실패
- 홈에서 필터 4그룹 조합·검색·URL 공유가 동작, 상세 페이지에 JSON-LD 유효, 광고 슬롯이 높이를 미리 차지
- 모바일 375px 레이아웃 깨짐 없음

## H. Phase 1 이후 운영자가 할 일
- 공공데이터포털: 「행정안전부_대한민국 공공서비스 정보」, 「창업진흥원_K-Startup 조회서비스」 활용신청 / 기업마당: API 인증키 신청
- Gemini API 키 발급 → GitHub Secrets 등록
- Cloudflare API 토큰(Workers 편집 권한) + Account ID → GitHub Secrets
- 환급금 허브 7건 사실 확인 후 `reviewStatus: verified` 전환
- 도메인 구입·연결
