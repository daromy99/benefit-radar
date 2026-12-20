// /mcp 호출 카운터 — 메서드(initialize·tools/list·tools/call)와 도구명별 횟수만 D1 의 기존
// rate_limits 카운터 테이블(key, count, expires_at)에 날짜별로 기록한다.
//  - 요청 인자(검색어·id·title 등)와 IP 는 저장하지 않는다. 요청 내용 비저장 원칙 유지.
//  - 새 테이블·마이그레이션·유료 리소스 없음. 만료(expires_at)는 기록 시점 +400일이라
//    notify 의 purgeExpired(만료 행 삭제)에도 통계가 유지된다.
//  - 허용 목록 밖의 메서드·도구명은 키를 만들지 않거나 tool:other 하나로 묶어 행이 무한히 늘지 않게 한다.
import type { SubDb } from '../subscribe/types';
import { TOOL_NAMES } from './tools';

export const MCP_METRIC_PREFIX = 'mcp:';
/** 통계 보존 기간(일). rate_limits 정리 작업이 지난 행을 지운다. */
export const MCP_METRIC_TTL_DAYS = 400;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface McpDailyStats {
  /** 기록된 MCP 요청 수 (initialize + tools/list + tools/call) */
  total: number;
  initialize: number;
  toolsList: number;
  toolsCall: number;
  /** 도구명별 tools/call 횟수 (허용 목록 밖 도구 호출은 'other') */
  byTool: Record<string, number>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * JSON-RPC 메시지에서 기록할 이벤트 이름을 뽑는다.
 *  - id 가 있는 요청만 센다 (알림 notifications/* · 클라이언트 응답 제외).
 *  - initialize → ['initialize'], tools/list → ['tools/list'],
 *    tools/call → ['tools/call', 'tool:<도구명>'] (모르는 도구명은 'tool:other').
 *  - 그 밖의 메서드(ping, 알 수 없는 메서드)는 기록하지 않는다 ([]).
 */
export function metricEventsFor(msg: unknown): string[] {
  if (!isRecord(msg)) return [];
  if (typeof msg.method !== 'string') return [];
  const hasId = 'id' in msg && (typeof msg.id === 'string' || typeof msg.id === 'number' || msg.id === null);
  if (!hasId) return [];
  if (msg.method === 'initialize') return ['initialize'];
  if (msg.method === 'tools/list') return ['tools/list'];
  if (msg.method === 'tools/call') {
    const name = isRecord(msg.params) && typeof msg.params.name === 'string' ? msg.params.name : '';
    const tool = (TOOL_NAMES as readonly string[]).includes(name) ? name : 'other';
    return ['tools/call', `tool:${tool}`];
  }
  return [];
}

export function metricKey(date: string, event: string): string {
  return `${MCP_METRIC_PREFIX}${date}:${event}`;
}

/** 이벤트별 카운터를 하나씩 올린다. D1 쓰기 실패는 호출자(worker)가 삼켜 응답에 영향을 주지 않는다. */
export async function recordMcpMetrics(
  db: SubDb,
  date: string,
  events: readonly string[],
  nowMs: number,
): Promise<void> {
  if (!events.length) return;
  const expires = (Number.isFinite(nowMs) ? nowMs : Date.now()) + MCP_METRIC_TTL_DAYS * DAY_MS;
  for (const event of events) {
    await db.run(
      'INSERT INTO rate_limits (key, count, expires_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1',
      [metricKey(date, event), expires],
    );
  }
}

export function emptyMcpDailyStats(): McpDailyStats {
  return { total: 0, initialize: 0, toolsList: 0, toolsCall: 0, byTool: {} };
}

/** rate_limits 조회 행(key, count) 중 해당 날짜의 mcp:* 키만 집계한다. */
export function parseMcpMetricRows(rows: ReadonlyArray<{ key: string; count: unknown }>, date: string): McpDailyStats {
  const out = emptyMcpDailyStats();
  const prefix = `${MCP_METRIC_PREFIX}${date}:`;
  for (const row of rows) {
    if (typeof row.key !== 'string' || !row.key.startsWith(prefix)) continue;
    const event = row.key.slice(prefix.length);
    const n = Number(row.count);
    if (!Number.isFinite(n) || n <= 0) continue;
    if (event === 'initialize') out.initialize += n;
    else if (event === 'tools/list') out.toolsList += n;
    else if (event === 'tools/call') out.toolsCall += n;
    else if (event.startsWith('tool:')) {
      const tool = event.slice('tool:'.length);
      if (tool) out.byTool[tool] = (out.byTool[tool] ?? 0) + n;
    }
  }
  out.total = out.initialize + out.toolsList + out.toolsCall;
  return out;
}

/** KST 날짜(YYYY-MM-DD) 기준 MCP 호출 통계. 키가 날짜별 PK 라 범위 스캔이 작다. */
export async function loadMcpDailyStats(db: SubDb, date: string): Promise<McpDailyStats> {
  const from = `${MCP_METRIC_PREFIX}${date}:`;
  const rows = await db.all<{ key: string; count: number }>(
    'SELECT key, count FROM rate_limits WHERE key >= ? AND key < ?',
    [from, `${from}~`],
  );
  return parseMcpMetricRows(rows, date);
}
