import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import worker from '../worker/index';
import { STATS_PATH, handleStatsApi, kstDate, type StatsDeps } from '../src/lib/stats/http';
import { SITE, memDb, req } from './sub-helpers';

const TOKEN = 'test-stats-token-1234';
/** 2026-12-10 11:00 KST (= 2026-12-10T02:00Z) */
const NOW = Date.UTC(2026, 11, 10, 2, 0, 0);

function setup(over: Partial<StatsDeps> = {}, db: ReturnType<typeof memDb> = memDb()) {
  const deps: StatsDeps = { db, token: TOKEN, now: () => NOW, ...over };
  return { db, call: (r: Request) => handleStatsApi(r, deps) };
}

let seq = 0;
/** 구독자 행 삽입. created_at 은 ISO8601(UTC) — 실제 INSERT 와 같은 형식. */
function add(
  db: ReturnType<typeof memDb>,
  over: { createdAt: string; verified?: 0 | 1; email?: string } = { createdAt: '2026-12-09T01:00:00.000Z' },
) {
  seq += 1;
  const tok = () => String(seq).padStart(64, 'a');
  const verified = over.verified ?? 0;
  db.raw
    .prepare(
      `INSERT INTO subscribers (email, region, target_group, verified, verify_token, unsubscribe_token, created_at, verified_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      over.email ?? `u${seq}@example.com`,
      '서울',
      '전체',
      verified,
      tok(),
      `b${tok().slice(1)}`,
      over.createdAt,
      verified ? over.createdAt : null,
    );
}

const stats = (path = STATS_PATH, init: RequestInit = {}) =>
  req(path, { headers: { authorization: `Bearer ${TOKEN}` }, ...init });

describe('GET /api/stats/daily 인증', () => {
  it('STATS_TOKEN 미설정이면 503 (엔드포인트 비활성)', async () => {
    for (const token of [undefined, null, '']) {
      const s = setup({ token });
      const res = await s.call(stats());
      expect(res.status).toBe(503);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('토큰이 없거나 틀리면 401, 숫자는 노출되지 않음', async () => {
    const s = setup();
    add(s.db, { createdAt: '2026-12-09T01:00:00.000Z', verified: 1 });
    const cases: RequestInit[] = [
      {}, // Authorization 없음
      { headers: { authorization: 'Bearer wrong-token' } },
      { headers: { authorization: TOKEN } }, // Bearer 접두어 없음
      { headers: { authorization: `Basic ${TOKEN}` } },
      { headers: { authorization: 'Bearer ' } },
    ];
    for (const init of cases) {
      const res = await s.call(req(STATS_PATH, init));
      expect(res.status).toBe(401);
      expect(res.headers.get('www-authenticate')).toBe('Bearer');
      expect(await res.text()).not.toContain('subscribers');
    }
  });

  it('정확한 Bearer 토큰이면 200', async () => {
    const s = setup();
    expect((await s.call(stats())).status).toBe(200);
  });
});

describe('GET /api/stats/daily 카운트', () => {
  it('기본 날짜는 어제(KST)이고 누적·활성·신규를 센다', async () => {
    const s = setup();
    // 2026-12-09 (KST) 안: 00:30 KST ~ 23:59:59 KST
    add(s.db, { createdAt: '2026-12-08T15:30:00.000Z', verified: 1 }); // 12-09 00:30 KST → 포함·활성
    add(s.db, { createdAt: '2026-12-09T14:59:59.000Z' }); // 12-09 23:59:59 KST → 포함·미인증
    // 2026-12-09 (KST) 밖
    add(s.db, { createdAt: '2026-12-09T15:00:00.000Z', verified: 1 }); // 12-10 00:00 KST
    add(s.db, { createdAt: '2026-12-08T14:59:59.000Z', verified: 1 }); // 12-08 23:59:59 KST
    add(s.db, { createdAt: '2026-11-30T03:00:00.000Z', verified: 1 });

    const res = await s.call(stats());
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = await res.json();
    expect(body).toEqual({
      date: '2026-12-09',
      cumulative: { subscribers: 5, activeSubscribers: 4 },
      daily: { newSubscribers: 2 },
      mcp: { total: 0, initialize: 0, toolsList: 0, toolsCall: 0, byTool: {}, byClient: {}, topQueries: [] },
    });
  });

  it('?date= 로 기준일을 지정한다 (KST 날짜 경계)', async () => {
    const s = setup();
    add(s.db, { createdAt: '2026-12-08T15:30:00.000Z', verified: 1 }); // 12-09 00:30 KST
    add(s.db, { createdAt: '2026-12-07T15:00:00.000Z' }); // 12-08 00:00 KST

    const d9 = await (await s.call(stats(`${STATS_PATH}?date=2026-12-09`))).json();
    expect(d9.date).toBe('2026-12-09');
    expect(d9.daily.newSubscribers).toBe(1);

    const d8 = await (await s.call(stats(`${STATS_PATH}?date=2026-12-08`))).json();
    expect(d8.date).toBe('2026-12-08');
    expect(d8.daily.newSubscribers).toBe(1);
    expect(d8.cumulative).toEqual({ subscribers: 2, activeSubscribers: 1 });
  });

  it('UTC 자정 직후(KST 09:00)에도 어제는 KST 기준 하루 전', async () => {
    // 2026-12-10T00:30Z = 2026-12-10 09:30 KST → 어제는 12-09
    const s = setup({ now: () => Date.UTC(2026, 11, 10, 0, 30, 0) });
    expect((await (await s.call(stats())).json()).date).toBe('2026-12-09');
    // 2026-12-09T15:30Z = 2026-12-10 00:30 KST → 어제는 여전히 12-09 (UTC 날짜로는 12-09 이지만 KST 로는 12-10)
    const s2 = setup({ now: () => Date.UTC(2026, 11, 9, 15, 30, 0) });
    expect((await (await s2.call(stats())).json()).date).toBe('2026-12-09');
    expect(kstDate(Date.UTC(2026, 11, 31, 15, 0, 0))).toBe('2027-01-01');
  });

  it('날짜 형식이 틀리면 400', async () => {
    const s = setup();
    for (const q of ['2026-02-31', '2026-12-9', '20261209', 'abc', '2026-13-01']) {
      const res = await s.call(stats(`${STATS_PATH}?date=${q}`));
      expect(res.status).toBe(400);
    }
  });

  it('GET 외 메서드는 405', async () => {
    const s = setup();
    for (const method of ['POST', 'PUT', 'DELETE']) {
      const res = await s.call(stats(STATS_PATH, { method }));
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toBe('GET');
    }
  });

  it('응답에 이메일·토큰 등 개인정보가 없고 키는 계약대로만 나온다', async () => {
    const s = setup();
    add(s.db, { createdAt: '2026-12-09T01:00:00.000Z', verified: 1, email: 'secret-owner@example.com' });
    const text = await (await s.call(stats())).text();
    expect(text).not.toContain('@');
    expect(text).not.toContain(TOKEN);
    expect(JSON.parse(text)).toStrictEqual({
      date: '2026-12-09',
      cumulative: { subscribers: 1, activeSubscribers: 1 },
      daily: { newSubscribers: 1 },
      mcp: { total: 0, initialize: 0, toolsList: 0, toolsCall: 0, byTool: {}, byClient: {}, topQueries: [] },
    });
  });

  it('빈 DB 는 0 을 돌려준다', async () => {
    const s = setup();
    expect(await (await s.call(stats())).json()).toEqual({
      date: '2026-12-09',
      cumulative: { subscribers: 0, activeSubscribers: 0 },
      daily: { newSubscribers: 0 },
      mcp: { total: 0, initialize: 0, toolsList: 0, toolsCall: 0, byTool: {}, byClient: {}, topQueries: [] },
    });
  });
});

/** Worker 의 D1Like 어댑터를 인메모리 SQLite 로 흉내낸다. */
function fakeD1(db: ReturnType<typeof memDb>) {
  return {
    prepare(sql: string) {
      return {
        bind(...params: unknown[]) {
          return {
            async all() {
              return { results: db.raw.prepare(sql).all(...(params as never[])) };
            },
            async run() {
              return { meta: { changes: Number(db.raw.prepare(sql).run(...(params as never[])).changes) } };
            },
          };
        },
      };
    },
  };
}

describe('Worker 라우팅', () => {
  const env = (over: Record<string, unknown> = {}) => {
    const db = memDb();
    add(db, { createdAt: '2026-12-09T01:00:00.000Z', verified: 1 });
    const assets = {
      fetch: async () => new Response('static', { status: 200 }),
    };
    return { env: { ASSETS: assets, DB: fakeD1(db), STATS_TOKEN: TOKEN, SITE_URL: SITE, ...over } as never, db };
  };

  it('/api/stats/daily 를 통계 핸들러로 보낸다', async () => {
    const { env: e } = env();
    const ok = await worker.fetch(stats(), e);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ cumulative: { subscribers: 1, activeSubscribers: 1 } });

    const denied = await worker.fetch(req(STATS_PATH), e);
    expect(denied.status).toBe(401);
  });

  it('STATS_TOKEN 이 없으면 503, 정적 자산으로 새지 않는다', async () => {
    const { env: e } = env({ STATS_TOKEN: undefined });
    const res = await worker.fetch(stats(), e);
    expect(res.status).toBe(503);
  });

  it('다른 경로는 기존 정적 서빙으로 넘긴다', async () => {
    const { env: e } = env();
    const res = await worker.fetch(new Request(`${SITE}/grants`), e);
    expect(await res.text()).toBe('static');
  });

  it('wrangler.jsonc 의 run_worker_first 에 경로가 등록돼 있다 (배포 시 404 방지)', () => {
    const cfg = readFileSync('wrangler.jsonc', 'utf8');
    expect(cfg).toContain(`"${STATS_PATH}"`);
  });
});
