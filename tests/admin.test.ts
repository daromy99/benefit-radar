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
  const deps: AdminDeps = { db, adminToken: TOKEN, now: () => NOW, ...over };
  return { db, call: (r: Request) => handleAdmin(r, deps) };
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
