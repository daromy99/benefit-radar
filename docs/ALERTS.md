# 마감 알림 (v2 Phase 1)

유지비 $0: Cloudflare Workers + D1 무료 · GitHub Actions · Brevo 무료(일 300통).

## 구조
- `POST /api/subscribe` → D1 `subscribers` 에 미인증 행 저장 + 인증 메일. `GET/POST /api/verify` 로 확정(Double Opt-in), `GET/POST /api/unsubscribe` 로 원클릭 수신거부(행 삭제).
- 방어: Origin 검사, 허니팟, IP 해시 기준 10분 5회·하루 20회, 같은 주소 10분 재발송 쿨다운, 인증 메일 전체 일 60통 상한(알림용 한도 보존), 인증 링크 3일 만료, 미인증 행 3일 후 삭제, 이미 인증된 주소는 동일 응답(존재 비노출).
- 매일 06:00 KST `sync-grants` 가 배포한 뒤 `npm run notify`: 새로 등록된 공고(마지막 알림 이후, 최대 7일) + 마감 D-3 공고를 구독자 조건(지역·대상)으로 걸러 하루 1통 묶음 발송. 하루 최대 240통(초과분은 다음 날 이월).
- 점검: `npm run notify:dry` — 시크릿·DB 없이 샘플 구독자로 누구에게 무엇이 가는지 출력만 한다.

## 직접 해야 할 설정 순서
1. **Brevo 가입** → Senders, Domains & Dedicated IPs → Domains 에서 `mybenefitradar.com` 추가 → 안내되는 DNS 레코드(Brevo code TXT, DKIM CNAME/TXT, DMARC TXT)를 Cloudflare DNS 에 등록 → Authenticate. SPF 는 `v=spf1 include:spf.brevo.com ~all` (이미 SPF 가 있으면 include 만 추가).
2. Brevo → SMTP & API → API Keys 에서 **API 키 발급**.
3. **D1 생성**: `npx wrangler d1 create benefit-radar` → 출력된 `database_id` 를 `wrangler.jsonc` 의 `REPLACE_WITH_D1_DATABASE_ID` 에 넣고 커밋.
4. **마이그레이션 적용**: `npx wrangler d1 migrations apply benefit-radar --remote`
5. **Worker 시크릿**: `npx wrangler secret put BREVO_API_KEY` (선택: `RATE_LIMIT_SALT` 임의 문자열).
6. **GitHub 등록** — Secrets: `BREVO_API_KEY`. Variables(또는 Secrets): `BREVO_SENDER_EMAIL`(예: noreply@mybenefitradar.com), `D1_DATABASE_ID`, `PUBLIC_SITE_URL=https://mybenefitradar.com`. 기존 `CLOUDFLARE_API_TOKEN` 에 **Account > D1 > Edit** 권한을 추가하세요.
7. 3번 커밋 후 머지 → 배포. 이후 Actions 에서 `sync-grants` 를 dry_run 으로 한 번 돌려 `Dry-run alerts` 단계를 확인합니다.

`database_id` 를 바꾸기 전에 머지하면 배포 시 D1 바인딩 오류가 날 수 있으니 3번을 먼저 하세요.
