import { describe, expect, it } from 'vitest';
import worker from '../worker/index';
import { AUDIENCES, BENEFIT_TYPES } from '../src/lib/constants';
import {
  COOKIE_NAME,
  distribution,
  filterRows,
  handleAdmin,
  loadSummary,
  signSession,
  verifySession,
  type AdminDeps,
  type SubscriberRow,
} from '../src/lib/admin/http';
import { isSameOriginRequest } from '../src/lib/http/origin';
import { SITE, legacyDb, memDb, req } from './sub-helpers';

const TOKEN = 'admin-token-abcdefghijkl';
const STATS = 'stats-token-abcdefghijkl';
/** 2026-12-10 11:00 KST */
const NOW = Date.UTC(2026, 11, 10, 2, 0, 0);

let seq = 0;
function add(
  db: ReturnType<typeof memDb>,
  o: { email?: string; createdAt: string; verified?: 0 | 1; target?: string; types?: string; notified?: string | null },
) {
  seq += 1;
  const tok = String(seq).padStart(64, 'a');
  db.raw
    .prepare(
      `INSERT INTO subscribers (email, region, target_group, benefit_types, verified, verify_token, unsubscribe_token, created_at, last_notified_on)
       VALUES (?, '서울', ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(o.email ?? `user${seq}@example.com`, o.target ?? '전체', o.types ?? '전체', o.verified ?? 0, tok, `b${tok.slice(1)}`, o.createdAt, o.notified ?? null);
}

function setup(over: Partial<AdminDeps> = {}, db = memDb()) {
  const deps: AdminDeps = { db, adminToken: TOKEN, siteUrl: SITE, now: () => NOW, ...over };
  return { db, call: (r: Request) => handleAdmin(r, deps) };
}

/** 리터럴 `Origin: null` 등 req() 헬퍼가 기본으로 넣지 않는 헤더를 직접 넣은 POST 요청. */
function postWithHeaders(headers: Record<string, string>, opts: { url?: string; token?: string } = {}) {
  return new Request(opts.url ?? `${SITE}/admin`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', ...headers },
    body: new URLSearchParams({ token: opts.token ?? TOKEN }),
  });
}

const bearer = (t = TOKEN, path = '/admin') => req(path, { headers: { authorization: `Bearer ${t}` } });

describe('/admin 접근 제어', () => {
  it('ADMIN_TOKEN·STATS_TOKEN 둘 다 없으면 503', async () => {
    for (const t of [undefined, null, '']) {
      const res = await setup({ adminToken: t, statsToken: t }).call(bearer());
      expect(res.status).toBe(503);
    }
  });

  it('ADMIN_TOKEN 이 없으면 STATS_TOKEN 으로 폴백한다 (ADMIN_TOKEN 이 있으면 STATS_TOKEN 은 거부)', async () => {
    const fallback = setup({ adminToken: undefined, statsToken: STATS });
    expect((await fallback.call(bearer(STATS))).status).toBe(200);
    const primary = setup({ statsToken: STATS });
    expect((await primary.call(bearer(STATS))).status).toBe(401);
    expect((await primary.call(bearer(TOKEN))).status).toBe(200);
  });

  it('인증 없는 브라우저 요청은 로그인 폼(구독자 정보 없음), 잘못된 Bearer 는 401', async () => {
    const db = memDb();
    add(db, { email: 'secret@example.com', createdAt: '2026-12-09T01:00:00.000Z' });
    const s = setup({}, db);
    const form = await s.call(req('/admin'));
    expect(form.status).toBe(200);
    const html = await form.text();
    expect(html).toContain('type="password"');
    expect(html).not.toContain('secret');
    const bad = await s.call(bearer('wrong'));
    expect(bad.status).toBe(401);
    expect(bad.headers.get('www-authenticate')).toBe('Bearer');
  });

  it('모든 응답에 noindex 메타·X-Robots-Tag·no-store', async () => {
    const s = setup();
    for (const r of [req('/admin'), bearer(), bearer('wrong')]) {
      const res = await s.call(r);
      expect(res.headers.get('x-robots-tag')).toBe('noindex');
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.text()).toContain('<meta name="robots" content="noindex, nofollow">');
    }
  });

  it('로그인 폼: 올바른 토큰 → HttpOnly 서명 쿠키 발급 → 쿠키로 접근, 틀리면 401', async () => {
    const s = setup();
    const post = (token: string, origin: string | null = SITE) =>
      req('/admin', { method: 'POST', origin, body: new URLSearchParams({ token }) });
    const bad = await s.call(post('nope'));
    expect(bad.status).toBe(401);
    expect(bad.headers.get('set-cookie')).toBeNull();

    const ok = await s.call(post(TOKEN));
    expect(ok.status).toBe(303);
    const setCookie = ok.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/HttpOnly/);
    expect(setCookie).toMatch(/SameSite=Strict/);
    expect(setCookie).toMatch(/Secure/);
    expect(setCookie).not.toContain(TOKEN);

    const cookie = setCookie.split(';')[0];
    const page = await s.call(req('/admin', { headers: { cookie } }));
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('구독자');
  });

  it('다른 출처의 로그인 POST 는 403', async () => {
    const res = await setup().call(
      req('/admin', { method: 'POST', origin: 'https://evil.example', body: new URLSearchParams({ token: TOKEN }) }),
    );
    expect(res.status).toBe(403);
  });

  it('회귀: Referrer-Policy: no-referrer 문서의 Chromium — Origin: null + Sec-Fetch-Site: same-origin 은 통과한다', async () => {
    // 실제 Chrome 158 캡처: referrer-policy: no-referrer 페이지에서 폼 POST → `origin: null`,
    // `sec-fetch-site: same-origin`. (수정 전에는 403 잘못된 요청 출처였음)
    const s = setup();
    const res = await s.call(postWithHeaders({ origin: 'null', 'sec-fetch-site': 'same-origin' }));
    expect(res.status).toBe(303);
    expect(res.headers.get('set-cookie')).toMatch(/br_admin=/);

    const logout = await s.call(
      new Request(`${SITE}/admin`, {
        method: 'POST',
        headers: { origin: 'null', 'sec-fetch-site': 'same-origin', 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ action: 'logout' }),
      }),
    );
    expect(logout.status).toBe(303);
    expect(logout.headers.get('set-cookie')).toMatch(/Max-Age=0/);
  });

  it('Origin: null 이라도 same-origin 이 아니거나 표식이 없으면 403', async () => {
    const s = setup();
    const cases: Record<string, string>[] = [
      { origin: 'null' }, // Sec-Fetch-Site 없음 — 확인 불가
      { origin: 'null', 'sec-fetch-site': 'cross-site' },
      { origin: 'null', 'sec-fetch-site': 'same-site' }, // 하위 도메인도 같은 출처가 아니다
      { origin: 'null', 'sec-fetch-site': 'none' },
    ];
    for (const headers of cases) {
      const res = await s.call(postWithHeaders(headers));
      expect(res.status, JSON.stringify(headers)).toBe(403);
      expect(await res.text()).toContain('잘못된 요청 출처입니다.');
    }
  });

  it('www 변형·스킴 차이(프록시)·로컬 개발 오리진도 같은 사이트면 통과, 닮은꼴 호스트는 403', async () => {
    const s = setup();
    // www 변형 (siteUrl = https://mybenefitradar.com)
    expect((await s.call(req('/admin', { method: 'POST', origin: 'https://www.mybenefitradar.com', body: new URLSearchParams({ token: TOKEN }) }))).status).toBe(303);
    // TLS 종단 프록시 뒤: request.url 은 http, 브라우저 Origin 은 https
    expect((await s.call(postWithHeaders({ origin: 'https://mybenefitradar.com' }, { url: 'http://mybenefitradar.com/admin' }))).status).toBe(303);
    // 로컬 개발: Worker(http://localhost:8787) ↔ Vite(http://localhost:4321) 처럼 포트만 다름
    expect((await s.call(postWithHeaders({ origin: 'http://localhost:4321' }, { url: 'http://localhost:8787/admin' }))).status).toBe(303);
    expect((await s.call(postWithHeaders({ origin: 'http://127.0.0.1:4321' }, { url: 'http://localhost:8787/admin' }))).status).toBe(303);

    for (const origin of [
      'https://mybenefitradar.com.evil.example',
      'https://evilmybenefitradar.com',
      'https://mybenefitradar-eviltwin.com',
      'http://localhost.evil.example',
      'https://evil.example',
    ]) {
      expect((await s.call(postWithHeaders({ origin }))).status, origin).toBe(403);
    }
    // Sec-Fetch-Site 가 cross-site 면 Origin 이 맞아 보여도 거부
    expect((await s.call(postWithHeaders({ origin: 'https://mybenefitradar.com', 'sec-fetch-site': 'cross-site' }))).status).toBe(403);
  });

  it('비로컬 호스트는 https 기본 포트(443) 오리진만 허용 — http·비표준 포트는 403, 로컬 개발은 http·임의 포트 유지', async () => {
    const s = setup();
    const status = async (origin: string, url = `${SITE}/admin`) => (await s.call(postWithHeaders({ origin }, { url }))).status;
    // 정상: 기본 포트 명시(443)도 동일 오리진, TLS 종단 프록시(request.url=http)에서도 https Origin 은 통과
    expect(await status('https://mybenefitradar.com')).toBe(303);
    expect(await status('https://mybenefitradar.com:443')).toBe(303);
    expect(await status('https://www.mybenefitradar.com')).toBe(303);
    expect(await status('https://mybenefitradar.com', 'http://mybenefitradar.com/admin')).toBe(303);
    // 차단: 스킴·포트 불일치 (request.url 이 http 여도 Origin 이 http 면 거부)
    for (const origin of [
      'http://mybenefitradar.com',
      'http://www.mybenefitradar.com',
      'https://mybenefitradar.com:8443',
      'https://www.mybenefitradar.com:8443',
      'http://mybenefitradar.com:443',
    ]) {
      expect(await status(origin), origin).toBe(403);
      expect(await status(origin, 'http://mybenefitradar.com/admin'), `${origin} (proxy)`).toBe(403);
    }
    // 로컬 개발: http·임의 포트·IPv6 모두 유지
    for (const origin of ['http://localhost:4321', 'http://localhost', 'https://localhost:8443', 'http://127.0.0.1:8787', 'http://[::1]:4321']) {
      expect(await status(origin, 'http://localhost:8787/admin'), origin).toBe(303);
    }
  });

  it('X-Forwarded-Host 는 신뢰하지 않는다 — 위조 헤더 + 같은 Origin 조합은 403', async () => {
    const s = setup();
    for (const xfh of ['evil.example', 'evil.example:443', 'evil.example, mybenefitradar.com']) {
      const res = await s.call(postWithHeaders({ origin: 'https://evil.example', 'x-forwarded-host': xfh }));
      expect(res.status, xfh).toBe(403);
    }
    // 정상 Origin 은 X-Forwarded-Host 가 있어도 영향 없음
    expect((await s.call(postWithHeaders({ origin: 'https://mybenefitradar.com', 'x-forwarded-host': 'evil.example' }))).status).toBe(303);
  });

  it('isSameOriginRequest 단위: 구독 API 처럼 siteUrl 만 주어진 경우도 스킴·포트·X-Forwarded-Host 규칙이 같다', () => {
    const mk = (headers: Record<string, string>, url = `${SITE}/api/subscribe`) => new Request(url, { method: 'POST', headers });
    const ok = (h: Record<string, string>, url?: string) => isSameOriginRequest(mk(h, url), { siteUrl: SITE });
    expect(ok({ origin: 'https://mybenefitradar.com' })).toBe(true);
    expect(ok({ origin: 'http://mybenefitradar.com' })).toBe(false);
    expect(ok({ origin: 'https://mybenefitradar.com:8443' })).toBe(false);
    expect(ok({ origin: 'https://evil.example', 'x-forwarded-host': 'evil.example' })).toBe(false);
    expect(ok({ origin: 'null', 'sec-fetch-site': 'same-origin' })).toBe(true);
    expect(ok({ origin: 'http://localhost:4321' }, 'http://localhost:8787/api/subscribe')).toBe(true);
  });

  it('관리자 응답은 Referrer-Policy: same-origin — no-referrer 로 되돌리면 Chromium 이 다시 Origin: null 을 보낸다', async () => {
    const res = await setup().call(req('/admin'));
    expect(res.headers.get('referrer-policy')).toBe('same-origin');
  });

  it('쿠키 위조·만료·다른 토큰으로 서명한 값은 거부', async () => {
    const s = setup();
    const good = await signSession(TOKEN, NOW);
    expect(await verifySession(TOKEN, good, NOW)).toBe(true);
    expect(await verifySession(TOKEN, good, NOW + 9 * 3600_000)).toBe(false); // 만료
    expect(await verifySession('other-token', good, NOW)).toBe(false);
    const [exp, sig] = good.split('.');
    const forged = `${Number(exp) + 100000}.${sig}`;
    for (const c of [forged, 'garbage', `${exp}.${'0'.repeat(64)}`]) {
      const res = await s.call(req('/admin', { headers: { cookie: `${COOKIE_NAME}=${c}` } }));
      expect(await res.text()).toContain('type="password"');
    }
  });

  it('로그아웃은 쿠키를 지운다', async () => {
    const res = await setup().call(req('/admin', { method: 'POST', body: new URLSearchParams({ action: 'logout' }) }));
    expect(res.headers.get('set-cookie')).toMatch(/Max-Age=0/);
  });

  it('Worker 라우팅: DB 없으면 503, 토큰 없으면 503, 정상이면 200', async () => {
    const assets = { fetch: async () => new Response('asset') };
    const call = (env: Record<string, unknown>, r: Request) => worker.fetch(r, { ASSETS: assets, ...env } as never);
    expect((await call({ ADMIN_TOKEN: TOKEN }, bearer())).status).toBe(503);
    const db = memDb();
    const d1 = {
      prepare: (sql: string) => ({
        bind: (...p: unknown[]) => ({
          all: async () => ({ results: db.raw.prepare(sql).all(...(p as never[])) }),
          run: async () => ({ meta: { changes: 0 } }),
        }),
      }),
    };
    expect((await call({ DB: d1 }, bearer())).status).toBe(503);
    expect((await call({ DB: d1, ADMIN_TOKEN: TOKEN }, bearer())).status).toBe(200);
  });
});

describe('/admin 집계', () => {
  const db = memDb();
  add(db, { createdAt: '2026-12-09T01:00:00.000Z', verified: 1, target: 'youth,parent', types: 'cash,housing', notified: '2026-12-10' });
  add(db, { createdAt: '2026-12-04T15:00:00.000Z', verified: 1, target: 'youth', types: '전체', notified: '2026-12-05' }); // KST 12-05 → 7일 창 안
  add(db, { createdAt: '2026-12-03T14:59:00.000Z', verified: 0, target: '전체', types: 'cash', notified: '2026-12-03' }); // KST 12-03 → 창 밖
  add(db, { email: 'Find.Me@Example.com', createdAt: '2026-11-01T00:00:00.000Z', verified: 0 });

  it('요약: 전체·인증·미인증·최근 7일(KST)·알림 수신', async () => {
    expect(await loadSummary(db, NOW)).toEqual({
      total: 4,
      verified: 2,
      unverified: 2,
      new7d: 2, // 12-09, 12-05(KST) — 12-03 은 창 밖
      notified7d: 2, // 12-10, 12-05
      notifiedToday: 1,
    });
  });

  it('선택 분포: 다중 선택은 항목마다 집계하고 "전체"는 따로 센다', () => {
    expect(distribution(['youth,parent', 'youth', '전체', null, 'bogus'], AUDIENCES)).toEqual({
      counts: { worker: 0, business: 0, founder: 0, parent: 1, youth: 2, senior: 0 },
      any: 3, // '전체', null, 알 수 없는 값
    });
    const t = distribution(['cash,housing', '전체', 'cash'], BENEFIT_TYPES);
    expect(t.counts).toMatchObject({ cash: 2, housing: 1, loan: 0 });
    expect(t.any).toBe(1);
  });

  it('목록 필터: 상태·이메일 검색(대소문자 무시)', () => {
    const rows = [
      { email: 'A@x.com', verified: 1 },
      { email: 'b@x.com', verified: 0 },
    ] as SubscriberRow[];
    expect(filterRows(rows, { q: '', status: 'verified' }).map((r) => r.email)).toEqual(['A@x.com']);
    expect(filterRows(rows, { q: '', status: 'unverified' }).map((r) => r.email)).toEqual(['b@x.com']);
    expect(filterRows(rows, { q: 'a@', status: 'all' }).map((r) => r.email)).toEqual(['A@x.com']);
  });

  it('화면: 기본은 이메일 마스킹, full=1 이면 전체, 검색·상태 필터 적용', async () => {
    const s = setup({}, db);
    const masked = await (await s.call(bearer())).text();
    expect(masked).toContain('F***@Example.com');
    expect(masked).not.toContain('Find.Me@Example.com');
    expect(masked).toContain('전체 구독자');
    expect(masked).toContain('청년');

    const full = await (await s.call(bearer(TOKEN, '/admin?full=1&q=find.me'))).text();
    expect(full).toContain('Find.Me@Example.com');
    expect(full).toContain('(1명)');

    const unverified = await (await s.call(bearer(TOKEN, '/admin?status=unverified'))).text();
    expect(unverified).toContain('(2명)');
  });

  it('XSS: 이메일의 HTML 은 이스케이프된다', async () => {
    const d = memDb();
    add(d, { email: '"><script>alert(1)</script>@x.com', createdAt: '2026-12-09T01:00:00.000Z' });
    const html = await (await setup({}, d).call(bearer(TOKEN, '/admin?full=1'))).text();
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&#60;script&#62;');
  });

  it('0002 마이그레이션 전 스키마에서도 동작한다', async () => {
    const d = legacyDb();
    d.raw
      .prepare(
        `INSERT INTO subscribers (email, region, target_group, verified, verify_token, unsubscribe_token, created_at) VALUES ('a@x.com','서울','전체',1,'t1','t2','2026-12-09T01:00:00.000Z')`,
      )
      .run();
    const res = await setup({}, d).call(bearer());
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('a***@x.com');
  });
});
