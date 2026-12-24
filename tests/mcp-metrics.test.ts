import { describe, expect, it } from 'vitest';
import worker from '../worker/index';
import { handleAdmin } from '../src/lib/admin/http';
import { addDays } from '../src/lib/date';
import { handleMcp } from '../src/lib/mcp/http';
import {
  classifyClient,
  clientLabelFor,
  emptyMcpDailyStats,
  loadMcpDailyStats,
  metricEventsFor,
  metricExtraEventsFor,
  metricKey,
  normalizeSearchQuery,
  parseMcpMetricRows,
  recordMcpMetrics,
  searchQueryFor,
  MCP_METRIC_TTL_DAYS,
  MCP_QUERY_MAX_LEN,
  MCP_QUERY_MAX_PER_DAY,
  MCP_TOP_QUERIES_LIMIT,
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

describe('clientLabelFor · classifyClient (접속 AI 익명 라벨)', () => {
  const init = (params?: unknown) => rpc('initialize', params ?? { protocolVersion: '2025-06-18' });

  it('clientInfo.name 을 우선 분류하고, 없거나 모르는 값이면 User-Agent, 둘 다 아니면 unknown', () => {
    expect(clientLabelFor(init({ clientInfo: { name: 'claude-ai', version: '0.1.0' } }), 'curl/8.5.0')).toBe('Claude');
    expect(clientLabelFor(init({ clientInfo: { name: 'openai-mcp' } }), '')).toBe('ChatGPT');
    expect(clientLabelFor(init({ clientInfo: { name: 'mcp-inspector' } }), null)).toBe('MCP-Inspector');
    expect(clientLabelFor(init({ clientInfo: { name: 'Perplexity' } }))).toBe('Perplexity');
    expect(clientLabelFor(init({ clientInfo: { name: 'gemini-cli' } }))).toBe('Gemini');
    // clientInfo.name 이 없거나 모르는 값이면 User-Agent 로
    expect(clientLabelFor(init(), 'Mozilla/5.0 (Macintosh) Chrome/131.0 Safari/537.36')).toBe('browser');
    expect(clientLabelFor(init({ clientInfo: { name: 'unknown-app' } }), 'python-requests/2.32.0')).toBe('python');
    expect(clientLabelFor(init(), 'curl/8.5.0')).toBe('curl');
    expect(clientLabelFor(init(), 'node')).toBe('node');
    expect(clientLabelFor(init(), 'PostmanRuntime/7.43.0')).toBe('postman');
    expect(clientLabelFor(init(), 'google-vertex/1.0')).toBe('Gemini');
    expect(clientLabelFor(init({ clientInfo: { name: 'new-agent' } }), 'CustomClient/1.0')).toBe('unknown');
    expect(clientLabelFor(init(), null)).toBe('unknown');
    expect(classifyClient('GitHubCopilotChat/0.26')).toBe('Copilot');
    expect(classifyClient('Cursor/0.48')).toBe('Cursor');
  });

  it('initialize 요청에만 라벨을 만든다 (tools/call·알림·id 없음 → null)', () => {
    expect(clientLabelFor(rpc('tools/list'), 'curl/8.5.0')).toBeNull();
    expect(clientLabelFor(rpc('tools/call', { name: 'search_benefits' }), 'curl/8.5.0')).toBeNull();
    expect(
      clientLabelFor({ jsonrpc: '2.0', method: 'initialize', params: { clientInfo: { name: 'claude-ai' } } }, 'curl/8.5.0'),
    ).toBeNull();
    expect(clientLabelFor(null, 'curl/8.5.0')).toBeNull();
  });

  it('결과는 고정 목록의 짧은 라벨이라 긴 UA·clientInfo 원문이 남지 않는다', () => {
    const ua = `Mozilla/5.0 ${'VeryLongAgentId-'.repeat(100)}`;
    expect(clientLabelFor(rpc('initialize', {}), ua)).toBe('browser');
    expect(clientLabelFor(rpc('initialize', { clientInfo: { name: 'x'.repeat(1000) } }), 'curl/8.5.0')).toBe('curl');
  });
});

describe('searchQueryFor · normalizeSearchQuery (익명 검색어)', () => {
  const call = (args: unknown, name = 'search_benefits') => rpc('tools/call', { name, arguments: args });

  it('앞뒤 공백·연속 공백·대소문자를 정리하고 NFC 로 합친다', () => {
    expect(normalizeSearchQuery('  청년   월세  ')).toBe('청년 월세');
    expect(normalizeSearchQuery('  Youth   Loan ')).toBe('youth loan');
    expect(normalizeSearchQuery('한'.normalize('NFD'))).toBe('한');
    expect(normalizeSearchQuery('  ')).toBeNull();
    expect(normalizeSearchQuery('')).toBeNull();
  });

  it('40자를 넘으면 코드포인트 단위로 자른다', () => {
    expect(normalizeSearchQuery('가'.repeat(60))).toBe('가'.repeat(MCP_QUERY_MAX_LEN));
    // 이모지(서로게이트 쌍)가 경계에 걸려도 깨지지 않는다
    const cut = normalizeSearchQuery('😀'.repeat(50));
    expect(cut).not.toBeNull();
    expect(Array.from(cut as string)).toHaveLength(MCP_QUERY_MAX_LEN);
  });

  it('이메일·전화번호·주민등록번호·13자리 이상 숫자가 든 검색어는 버린다', () => {
    for (const q of [
      'user@example.com',
      '010-1234-5678',
      '01012345678',
      '900101-1234567',
      '1234567890123',
      '계좌 11012345678901',
    ]) {
      expect(normalizeSearchQuery(q)).toBeNull();
    }
    // 날짜·금액처럼 짧은 숫자는 남는다
    expect(normalizeSearchQuery('2026-12-25')).toBe('2026-12-25');
    expect(normalizeSearchQuery('월 50만원')).toBe('월 50만원');
  });

  it('search_benefits 의 keyword 만 쓰고 다른 도구·인자·알림은 무시한다', () => {
    expect(searchQueryFor(call({ keyword: ' 월세 ' }))).toBe('월세');
    expect(searchQueryFor(call({ keyword: ' 청년  월세 ' }, 'get_grant_detail'))).toBeNull();
    expect(searchQueryFor(call({ title: '청년 월세' }))).toBeNull();
    expect(searchQueryFor(call({ category: '청년' }))).toBeNull();
    expect(searchQueryFor(call({ keyword: 123 }))).toBeNull();
    expect(searchQueryFor(call({ keyword: 'x@y.co' }))).toBeNull();
    // id 없는 알림은 세지 않는다
    expect(searchQueryFor({ jsonrpc: '2.0', method: 'tools/call', params: { name: 'search_benefits', arguments: { keyword: '월세' } } })).toBeNull();
    expect(searchQueryFor(rpc('tools/list'))).toBeNull();
  });

  it('metricExtraEventsFor 는 initialize → client:, search_benefits → q: 이벤트만 만든다', () => {
    expect(metricExtraEventsFor(rpc('initialize', { clientInfo: { name: 'claude-ai' } }), 'curl/8.5.0')).toEqual(['client:Claude']);
    expect(metricExtraEventsFor(rpc('tools/call', { name: 'search_benefits', arguments: { keyword: '  청년 월세 ' } }), 'curl/8.5.0')).toEqual([
      'q:청년 월세',
    ]);
    expect(metricExtraEventsFor(rpc('tools/call', { name: 'search_benefits', arguments: { keyword: 'user@example.com' } }))).toEqual([]);
    expect(metricExtraEventsFor(rpc('tools/list'), 'curl/8.5.0')).toEqual([]);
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
      byClient: {},
      topQueries: [],
    });
    expect(await loadMcpDailyStats(db, '2026-12-19')).toEqual({
      total: 1,
      initialize: 0,
      toolsList: 1,
      toolsCall: 0,
      byTool: {},
      byClient: {},
      topQueries: [],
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

  it('byClient·topQueries 를 기록·집계하고 다른 날짜와 섞지 않는다', async () => {
    const db = memDb();
    await recordMcpMetrics(db, '2026-12-20', ['initialize', 'client:Claude'], NOW_MS);
    await recordMcpMetrics(db, '2026-12-20', ['initialize', 'client:ChatGPT'], NOW_MS);
    await recordMcpMetrics(db, '2026-12-20', ['initialize', 'client:Claude'], NOW_MS);
    await recordMcpMetrics(db, '2026-12-20', ['tools/call', 'tool:search_benefits', 'q:월세'], NOW_MS);
    await recordMcpMetrics(db, '2026-12-20', ['tools/call', 'tool:search_benefits', 'q:월세'], NOW_MS);
    await recordMcpMetrics(db, '2026-12-20', ['tools/call', 'tool:search_benefits', 'q:청년 창업'], NOW_MS);
    await recordMcpMetrics(db, '2026-12-19', ['client:Gemini', 'q:월세'], NOW_MS);

    expect(await loadMcpDailyStats(db, '2026-12-20')).toEqual({
      total: 6,
      initialize: 3,
      toolsList: 0,
      toolsCall: 3,
      byTool: { search_benefits: 3 },
      byClient: { Claude: 2, ChatGPT: 1 },
      topQueries: [
        { query: '월세', hits: 2 },
        { query: '청년 창업', hits: 1 },
      ],
    });
    const prev = await loadMcpDailyStats(db, '2026-12-19');
    expect(prev.byClient).toEqual({ Gemini: 1 });
    expect(prev.topQueries).toEqual([{ query: '월세', hits: 1 }]);
  });

  it('인기 검색어는 많은 순 상위 20개까지만 돌려준다', () => {
    const rows = Array.from({ length: 25 }, (_, i) => ({
      key: `mcp:2026-12-20:q:검색어${String(i).padStart(2, '0')}`,
      count: i + 1,
    }));
    const s = parseMcpMetricRows(rows, '2026-12-20');
    expect(s.topQueries).toHaveLength(MCP_TOP_QUERIES_LIMIT);
    expect(s.topQueries[0]).toEqual({ query: '검색어24', hits: 25 });
    expect(s.topQueries[MCP_TOP_QUERIES_LIMIT - 1]).toEqual({ query: '검색어05', hits: 6 });
  });

  it('하루 검색어 키 수는 MCP_QUERY_MAX_PER_DAY 로 제한하고, 이미 있는 검색어는 계속 센다', async () => {
    const db = memDb();
    const events = Array.from({ length: MCP_QUERY_MAX_PER_DAY + 5 }, (_, i) => `q:검색어${i}`);
    await recordMcpMetrics(db, '2026-12-20', events, NOW_MS);
    const rows = await db.all<{ key: string; count: number }>(
      "SELECT key, count FROM rate_limits WHERE key LIKE 'mcp:2026-12-20:q:%'",
    );
    expect(rows).toHaveLength(MCP_QUERY_MAX_PER_DAY);

    await recordMcpMetrics(db, '2026-12-20', ['q:검색어0', `q:검색어${MCP_QUERY_MAX_PER_DAY}`], NOW_MS);
    const s = await loadMcpDailyStats(db, '2026-12-20');
    expect(s.topQueries.find((q) => q.query === '검색어0')?.hits).toBe(2);
    expect(s.topQueries.some((q) => q.query === `검색어${MCP_QUERY_MAX_PER_DAY}`)).toBe(false);
  });

  it('다른 용도의 rate_limits 키·알 수 없는 이벤트는 통계에 섞지 않는다', async () => {
    const db = memDb();
    await db.run('INSERT INTO rate_limits (key, count, expires_at) VALUES (?, ?, ?)', ['subscribe:1.2.3.4:99', 9, NOW_MS + DAY_MS]);
    await db.run('INSERT INTO rate_limits (key, count, expires_at) VALUES (?, ?, ?)', [metricKey('2026-12-20', 'bogus'), 7, NOW_MS + DAY_MS]);
    await recordMcpMetrics(db, '2026-12-20', ['tools/list'], NOW_MS);
    const s = await loadMcpDailyStats(db, '2026-12-20');
    expect(s).toEqual({ total: 1, initialize: 0, toolsList: 1, toolsCall: 0, byTool: {}, byClient: {}, topQueries: [] });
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

  const post = (body: unknown, deps: Record<string, unknown>, headers: Record<string, string> = {}) =>
    handleMcp(
      new Request('https://x.test/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      }),
      { store: fx.store, now: () => new Date(NOW_MS), ...deps } as never,
    );

  it('메서드·도구명 이벤트와 익명 분류(client·q)만 콜백에 넘기고 원문 UA·버전·개인정보는 넘기지 않는다', async () => {
    const seen: Array<{ events: string[]; date: string; nowMs: number }> = [];
    const deps = { onEvents: (events: string[], date: string, nowMs: number) => seen.push({ events, date, nowMs }) };
    await post(
      rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-ai', version: '0.1.2' } }),
      deps,
      { 'user-agent': 'node' },
    );
    await post(rpc('tools/list'), deps);
    await post(rpc('tools/call', { name: 'search_benefits', arguments: { keyword: '  비밀검색어-xyz  ' } }), deps);
    await post(rpc('tools/call', { name: 'search_benefits', arguments: { keyword: 'user@example.com' } }), deps);
    await post(rpc('tools/call', { name: 'unknown_tool' }), deps);
    await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, deps);
    await post(rpc('ping'), deps);
    await post({ jsonrpc: '2.0', id: 1, method: 'resources/list' }, deps);

    expect(seen.map((s) => s.events)).toEqual([
      ['initialize', 'client:Claude'],
      ['tools/list'],
      ['tools/call', 'tool:search_benefits', 'q:비밀검색어-xyz'],
      ['tools/call', 'tool:search_benefits'], // 이메일이 든 검색어는 기록하지 않는다
      ['tools/call', 'tool:other'],
    ]);
    for (const s of seen) {
      expect(s.date).toBe('2026-12-20');
      expect(s.nowMs).toBe(NOW_MS);
      const text = s.events.join(' ');
      expect(text).not.toContain('@');
      expect(text).not.toContain('0.1.2'); // clientInfo.version 은 넘기지 않는다
      expect(text).not.toContain('청년');
      expect(text).not.toContain('node'); // User-Agent 원문은 넘기지 않는다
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

  it('tools/call·initialize·tools/list 와 접속 AI·익명 검색어를 기록하고 /api/stats/daily · /admin 에 보인다', async () => {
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
    const post = (body: unknown, headers: Record<string, string> = {}) =>
      worker.fetch(
        new Request('https://mybenefitradar.com/mcp', {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify(body),
        }),
        env as never,
        ctx,
      );

    // clientInfo.name 우선(Claude), 없으면 User-Agent(browser) — 긴 UA 원문은 저장되면 안 된다
    expect(
      (await post(rpc('initialize', { protocolVersion: '2025-06-18', clientInfo: { name: 'claude-ai', version: '0.1.0' } }), {
        'user-agent': 'curl/8.5.0',
      })).status,
    ).toBe(200);
    expect(
      (await post(rpc('initialize', { protocolVersion: '2025-06-18' }), {
        'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) VerySecretAgentId-12345',
      })).status,
    ).toBe(200);
    expect((await post(rpc('tools/list'))).status).toBe(200);
    expect((await post(rpc('tools/call', { name: 'get_grant_detail', arguments: { id: 'a' } }))).status).toBe(200);
    expect((await post(rpc('tools/call', { name: 'search_benefits', arguments: { keyword: '  월세 ' } }))).status).toBe(200);
    expect((await post(rpc('tools/call', { name: 'search_benefits', arguments: { keyword: '월세' } }))).status).toBe(200);
    expect((await post(rpc('tools/call', { name: 'search_benefits', arguments: { keyword: 'user@example.com' } }))).status).toBe(200);
    expect((await post(rpc('tools/call', { name: 'get_refund_detail', arguments: {} }))).status).toBe(200);
    expect((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
    expect((await post(rpc('ping'))).status).toBe(200);
    await Promise.all(pending);

    const expectStats = {
      total: 8,
      initialize: 2,
      toolsList: 1,
      toolsCall: 5,
      byTool: { get_grant_detail: 1, get_refund_detail: 1, search_benefits: 3 },
      byClient: { Claude: 1, browser: 1 },
      topQueries: [{ query: '월세', hits: 2 }],
    };
    expect(await loadMcpDailyStats(db, today)).toEqual(expectStats);

    // 저장된 키에는 정규화된 검색어·고정 라벨만 있고 원문 UA·이메일은 없다
    const keys = (await db.all<{ key: string }>('SELECT key FROM rate_limits')).map((r) => r.key);
    expect(keys).toContain(`mcp:${today}:client:Claude`);
    expect(keys).toContain(`mcp:${today}:client:browser`);
    expect(keys).toContain(`mcp:${today}:q:월세`);
    const allKeys = keys.join('\n');
    expect(allKeys).not.toContain('VerySecretAgentId');
    expect(allKeys).not.toContain('Mozilla');
    expect(allKeys).not.toContain('example.com');
    expect(allKeys).not.toContain('claude-ai');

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
    expect(html).toContain('search_benefits 3');
    expect(html).toContain('get_grant_detail 1');
    expect(html).toContain('접속 AI (initialize): Claude 1 · browser 1');
    expect(html).toContain('인기 검색어 (search_benefits): 월세 2');
    expect(html).not.toContain('VerySecretAgentId');
    expect(html).not.toContain('user@example.com');
    expect(html).not.toContain('claude-ai'); // 라벨만 보이고 clientInfo.name 원문은 없다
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
