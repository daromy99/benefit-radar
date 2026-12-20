import { describe, expect, it } from 'vitest';
import worker from '../worker/index';
import { handleAdmin } from '../src/lib/admin/http';
import { addDays } from '../src/lib/date';
import { handleMcp } from '../src/lib/mcp/http';
import {
  emptyMcpDailyStats,
  loadMcpDailyStats,
  metricEventsFor,
  metricKey,
  parseMcpMetricRows,
  recordMcpMetrics,
  MCP_METRIC_TTL_DAYS,
} from '../src/lib/mcp/metrics';
import { handleStatsApi } from '../src/lib/stats/http';
import { kstDate } from '../src/lib/stats/http';
import type { SubDb } from '../src/lib/subscribe/types';
import { buildFixture, makeGrant, TODAY } from './mcp-helpers';
import { memDb } from './sub-helpers';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW_MS = Date.parse('2026-12-20T01:00:00Z'); // 2026-12-20 10:00 KST

const rpc = (method: string, params?: unknown, id: number | string | null = 1) => ({ jsonrpc: '2.0', id, method, params });

describe('metricEventsFor', () => {
  it('메서드·도구명만 뽑고 알림·응답·기타 메서드는 세지 않는다', () => {
    expect(metricEventsFor(rpc('initialize', { protocolVersion: '2025-06-18' }))).toEqual(['initialize']);
    expect(metricEventsFor(rpc('tools/list', undefined, 'abc'))).toEqual(['tools/list']);
    expect(metricEventsFor(rpc('tools/call', { name: 'get_grant_detail', arguments: { id: 'g-1' } }))).toEqual([
      'tools/call',
      'tool:get_grant_detail',
    ]);
    expect(metricEventsFor(rpc('tools/call', { name: 'search_benefits', arguments: { keyword: '비밀검색어' } }))).toEqual([
      'tools/call',
      'tool:search_benefits',
    ]);
    // 모르는 도구명(요청자가 임의 문자열을 넣어도 행이 늘지 않게) → other 하나로 묶는다
    expect(metricEventsFor(rpc('tools/call', { name: 'made-up-tool-name' }))).toEqual(['tools/call', 'tool:other']);
    expect(metricEventsFor(rpc('tools/call', {}))).toEqual(['tools/call', 'tool:other']);
    expect(metricEventsFor(rpc('tools/call', { name: 42 }))).toEqual(['tools/call', 'tool:other']);

    // id 없는 알림·클라이언트 응답
    expect(metricEventsFor({ jsonrpc: '2.0', method: 'notifications/initialized' })).toEqual([]);
    expect(metricEventsFor({ jsonrpc: '2.0', id: 1, result: {} })).toEqual([]);
    // 허용하지 않은 메서드
    expect(metricEventsFor(rpc('ping'))).toEqual([]);
    expect(metricEventsFor(rpc('resources/list'))).toEqual([]);
    // 이상한 id 는 요청으로 보지 않는다
    expect(metricEventsFor({ jsonrpc: '2.0', id: {}, method: 'initialize' })).toEqual([]);
    expect(metricEventsFor(null)).toEqual([]);
    expect(metricEventsFor([])).toEqual([]);
    expect(metricEventsFor('initialize')).toEqual([]);
  });
});

describe('recordMcpMetrics / loadMcpDailyStats', () => {
  it('날짜·이벤트별로 누적하고 만료는 +400일로 둔다', async () => {
    const db = memDb();
    await recordMcpMetrics(db, '2026-12-20', ['initialize'], NOW_MS);
    await recordMcpMetrics(db, '2026-12-20', ['initialize', 'tools/call', 'tool:get_grant_detail'], NOW_MS);
    await recordMcpMetrics(db, '2026-12-19', ['tools/list'], NOW_MS);
    await recordMcpMetrics(db, '2026-12-20', [], NOW_MS);

    expect(await loadMcpDailyStats(db, '2026-12-20')).toEqual({
      total: 3,
      initialize: 2,
      toolsList: 0,
      toolsCall: 1,
      byTool: { get_grant_detail: 1 },
    });
    expect(await loadMcpDailyStats(db, '2026-12-19')).toEqual({
      total: 1,
      initialize: 0,
      toolsList: 1,
      toolsCall: 0,
      byTool: {},
    });
    expect(await loadMcpDailyStats(db, '2026-12-18')).toEqual(emptyMcpDailyStats());

    const rows = await db.all<{ key: string; count: number; expires_at: number }>('SELECT key, count, expires_at FROM rate_limits');
    expect(rows.find((r) => r.key === metricKey('2026-12-20', 'initialize'))).toMatchObject({
      count: 2,
      expires_at: NOW_MS + MCP_METRIC_TTL_DAYS * DAY_MS,
    });
    expect(rows.some((r) => r.key === metricKey('2026-12-20', 'tool:get_grant_detail'))).toBe(true);
    expect(rows).toHaveLength(4); // initialize(2일) + tools/call + tool + tools/list
  });

  it('다른 용도의 rate_limits 키·알 수 없는 이벤트는 통계에 섞지 않는다', async () => {
    const db = memDb();
    await db.run('INSERT INTO rate_limits (key, count, expires_at) VALUES (?, ?, ?)', ['subscribe:1.2.3.4:99', 9, NOW_MS + DAY_MS]);
    await db.run('INSERT INTO rate_limits (key, count, expires_at) VALUES (?, ?, ?)', [metricKey('2026-12-20', 'bogus'), 7, NOW_MS + DAY_MS]);
    await recordMcpMetrics(db, '2026-12-20', ['tools/list'], NOW_MS);
    const s = await loadMcpDailyStats(db, '2026-12-20');
    expect(s).toEqual({ total: 1, initialize: 0, toolsList: 1, toolsCall: 0, byTool: {} });
    // 날짜 접두가 비슷한 다른 날 키도 섞이지 않는다
    expect(parseMcpMetricRows([{ key: 'mcp:2026-12-201:initialize', count: 5 }], '2026-12-20')).toEqual(emptyMcpDailyStats());
  });
});

describe('handleMcp onEvents', () => {
  const grants = [
    makeGrant({
      id: 'a',
      title: '청년 월세 지원',
      period: { kind: 'fixed', startDate: addDays(TODAY, -1), endDate: addDays(TODAY, 3), rawText: '' },
    }),
  ];
  const fx = buildFixture(grants);

  const post = (body: unknown, deps: Record<string, unknown>) =>
    handleMcp(
      new Request('https://x.test/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      { store: fx.store, now: () => new Date(NOW_MS), ...deps } as never,
    );

  it('요청 메서드·도구명 이벤트만 콜백에 넘기고 인자는 넘기지 않는다', async () => {
    const seen: Array<{ events: string[]; date: string; nowMs: number }> = [];
    const deps = { onEvents: (events: string[], date: string, nowMs: number) => seen.push({ events, date, nowMs }) };
    await post(rpc('initialize', { protocolVersion: '2025-06-18' }), deps);
    await post(rpc('tools/list'), deps);
    await post(rpc('tools/call', { name: 'search_benefits', arguments: { keyword: '비밀검색어-xyz' } }), deps);
    await post(rpc('tools/call', { name: 'unknown_tool' }), deps);
    await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, deps);
    await post(rpc('ping'), deps);
    await post({ jsonrpc: '2.0', id: 1, method: 'resources/list' }, deps);

    expect(seen.map((s) => s.events)).toEqual([
      ['initialize'],
      ['tools/list'],
      ['tools/call', 'tool:search_benefits'],
      ['tools/call', 'tool:other'],
    ]);
    for (const s of seen) {
      expect(s.date).toBe('2026-12-20');
      expect(s.nowMs).toBe(NOW_MS);
      expect(s.events.join(' ')).not.toContain('비밀검색어');
      expect(s.events.join(' ')).not.toContain('청년');
    }
  });

  it('계측 콜백이 예외를 던져도 응답은 정상이다', async () => {
    const res = await post(rpc('tools/list'), {
      onEvents: () => {
        throw new Error('boom');
      },
    });
    expect(res.status).toBe(200);
    expect((await res.json()).result.tools.length).toBeGreaterThan(0);
  });
});

describe('worker /mcp 계측 연결', () => {
  function d1From(db: SubDb) {
    return {
      prepare: (sql: string) => ({
        bind: (...params: unknown[]) => ({
          all: async () => ({ results: await db.all(sql, params) }),
          run: async () => ({ meta: { changes: (await db.run(sql, params)).changes } }),
        }),
      }),
    };
  }

  function assetsFrom(files: Map<string, string>) {
    return {
      fetch: async (req: Request) => {
        const key = new URL(req.url).pathname.replace(/^\/mcp-data\//, '');
        const body = files.get(key);
        return body === undefined ? new Response('nf', { status: 404 }) : new Response(body, { status: 200 });
      },
    };
  }

  it('tools/call·initialize·tools/list 를 D1 rate_limits 에 기록하고 /api/stats/daily · /admin 에 보인다', async () => {
    const grants = [
      makeGrant({
        id: 'a',
        title: '청년 월세 지원',
        eligibility: ['만 19~34세'],
        documents: ['신분증'],
        period: { kind: 'fixed', startDate: addDays(TODAY, -1), endDate: addDays(TODAY, 3), rawText: '' },
      }),
    ];
    // 오늘 날짜 기준 인덱스가 되도록 TODAY 대신 실제 KST 오늘로 만든다.
    const today = kstDate(Date.now());
    const f = buildFixture(grants, { today });
    const db = memDb();
    const pending: Promise<unknown>[] = [];
    const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p) };
    const env = { ASSETS: assetsFrom(f.files), DB: d1From(db), SITE_URL: 'https://mybenefitradar.com' };
    const post = (body: unknown) =>
      worker.fetch(
        new Request('https://mybenefitradar.com/mcp', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body),
        }),
        env as never,
        ctx,
      );

    expect((await post(rpc('initialize', { protocolVersion: '2025-06-18' }))).status).toBe(200);
    expect((await post(rpc('tools/list'))).status).toBe(200);
    expect((await post(rpc('tools/call', { name: 'get_grant_detail', arguments: { id: 'a' } }))).status).toBe(200);
    expect((await post(rpc('tools/call', { name: 'search_benefits', arguments: { keyword: '월세' } }))).status).toBe(200);
    expect((await post(rpc('tools/call', { name: 'get_refund_detail', arguments: {} }))).status).toBe(200);
    expect((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
    expect((await post(rpc('ping'))).status).toBe(200);
    await Promise.all(pending);

    const expectStats = {
      total: 5,
      initialize: 1,
      toolsList: 1,
      toolsCall: 3,
      byTool: { get_grant_detail: 1, get_refund_detail: 1, search_benefits: 1 },
    };
    expect(await loadMcpDailyStats(db, today)).toEqual(expectStats);

    // /api/stats/daily 의 mcp 필드
    const statsRes = await handleStatsApi(
      new Request(`https://mybenefitradar.com/api/stats/daily?date=${today}`, {
        headers: { authorization: 'Bearer stats-token-123' },
      }),
      { db, token: 'stats-token-123', now: () => Date.now() },
    );
    expect(statsRes.status).toBe(200);
    const body = (await statsRes.json()) as { date: string; mcp: typeof expectStats };
    expect(body.date).toBe(today);
    expect(body.mcp).toEqual(expectStats);

    // /admin 카드
    const adminRes = await handleAdmin(
      new Request('https://mybenefitradar.com/admin', { headers: { authorization: 'Bearer admin-token-123' } }),
      { db, adminToken: 'admin-token-123', siteUrl: 'https://mybenefitradar.com', now: () => Date.now() },
    );
    expect(adminRes.status).toBe(200);
    const html = await adminRes.text();
    expect(html).toContain('MCP 호출');
    expect(html).toContain('search_benefits 1');
    expect(html).toContain('get_grant_detail 1');
    expect(html).not.toContain('월세'); // 검색어가 통계·화면에 남지 않는다
  });

  it('DB 바인딩이 없어도 /mcp 는 정상 응답한다', async () => {
    const f = buildFixture([makeGrant({ id: 'a' })]);
    const env = { ASSETS: assetsFrom(f.files) };
    const body = JSON.stringify(rpc('tools/list'));
    const res = await worker.fetch(
      new Request('https://mybenefitradar.com/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body }),
      env as never,
    );
    expect(res.status).toBe(200);
  });
});
