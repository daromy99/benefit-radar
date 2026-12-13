# 지역·대상 허브 (`/regions`, `/targets`)

공고 상세(`/grants/…`)만 있던 사이트에 롱테일 검색용 허브 46페이지를 더한 구조입니다.

| URL | 페이지 수 | 내용 |
|---|---|---|
| `/regions` | 1 | 시·도 17 + 시·군 21 목록 |
| `/regions/{slug}` | 38 | 시·도 17(`REGION_CODES` slug) + 시·군 21 (이슈 표의 실제 행 수) |
| `/targets` | 1 | 대상 6개 카드 |
| `/targets/{audience}` | 6 | parent·business·senior·youth·founder·worker |

## 구조
- `src/lib/hubs.ts` — 순수 모듈(정의·매칭·통계·문구). 테스트: `tests/hubs.test.ts`.
- `src/pages/{regions,targets}/…` — `getStaticPaths()` 가 `REGION_HUBS`/`CITY_HUBS`/`TARGET_HUBS` 에 있는 것만 만든다(없는 slug 는 404).
- `HubGrantList.astro`(목록 + 광고 1개), `HubFaq.astro`.
- 모든 수치는 빌드 시 `loadAllGrants()` + `isListed` 로 계산한다. 하드코딩 금지.

## 매칭 규칙
- 시·도: `regions` 에 해당 시·도 포함. `전국` 공고는 넣지 않는다(37페이지 중복 방지).
- 시·군: `regionDetail === 시명`, 또는 (`title`/`agency` 에 시명 포함 **and** (`regions` 에 부모 시·도 포함 **or** `regions === ['전국']`)). 부모 제약은 동명 충돌(광주시·중구 등) 방지용.
- 대상: `audiences` 포함.
- 목록은 `sortGrants` 후 최대 `HUB_LIST_LIMIT`(120)개.

## 고유 콘텐츠
소개·통계 블록(대상별/시·군 Top5/지원유형/지역 Top8)·FAQ 는 매칭 결과로 계산한다. 행정 사실 1문장(`RegionHub.fact`)은 시·군 개수 등 확인 가능한 것만, 인구·예산은 쓰지 않는다.

## 페이지 추가 방법
- 시·군: `CITIES`(hubs.ts)에 `[이름, 영문slug, 부모 시·도]` 추가. 공고 수가 충분한(대략 15건 이상) 곳만 — 얇은 페이지 금지. slug 는 시·도 slug 와 겹치면 안 된다(테스트가 검사).
- 대상/시·도는 enum(`AUDIENCES`/`REGIONS`)에 묶여 있어 보통 변경하지 않는다.
- 사이트맵은 `@astrojs/sitemap` 이 정적 페이지를 자동 포함한다.

## 내부 링크
홈(지역·대상 칩) · 푸터 · 공고 상세(브레드크럼 `/targets/{대상}`, 지역 허브 링크) · 가이드 `related` 일부 · 허브 간 상호 링크.
