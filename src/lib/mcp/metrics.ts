// /mcp 호출 카운터 — 메서드(initialize·tools/list·tools/call)와 도구명별 횟수에 더해
// 접속 AI 라벨(byClient)과 익명 검색어 횟수(topQueries)를 D1 의 기존 rate_limits 카운터
// 테이블(key, count, expires_at)에 날짜별로 기록한다.
//  - IP·전체 User-Agent 원문·공고 ID·title 등 요청 내용은 저장하지 않는다.
//  - 접속 AI 는 initialize 의 params.clientInfo.name(우선) 또는 User-Agent 를 짧은 고정 라벨로만 분류한다.
//  - 검색어는 tools/call(search_benefits) 의 keyword 만 앞뒤 공백·대소문자·공백을 정리하고 40자로 줄이며,
//    이메일·전화번호·주민등록번호 형태·13자리 이상 숫자가 든 검색어는 버린다. 검색어별 횟수만 센다.
//  - 새 테이블·마이그레이션·유료 리소스 없음. 만료(expires_at)는 기록 시점 +400일이라
//    notify 의 purgeExpired(만료 행 삭제)에도 통계가 유지된다.
//  - 허용 목록 밖의 메서드·도구명은 키를 만들지 않거나 tool:other 하나로 묶고,
//    하루 검색어 키 수를 MCP_QUERY_MAX_PER_DAY 로 제한해 행이 무한히 늘지 않게 한다.
import type { SubDb } from '../subscribe/types';
import { TOOL_NAMES } from './tools';

export const MCP_METRIC_PREFIX = 'mcp:';
/** 통계 보존 기간(일). rate_limits 정리 작업이 지난 행을 지운다. */
export const MCP_METRIC_TTL_DAYS = 400;

/** 저장하는 검색어의 최대 길이 (유니코드 코드포인트 기준) */
export const MCP_QUERY_MAX_LEN = 40;
/** 하루에 새로 만들 수 있는 검색어 키(q:…)의 최대 개수 — 임의 문자열로 행이 무한히 늘지 않게 */
export const MCP_QUERY_MAX_PER_DAY = 200;
/** 통계 응답에 싣는 인기 검색어 상위 개수 */
export const MCP_TOP_QUERIES_LIMIT = 20;

/** 접속 AI 라벨 이벤트 접두 (`client:ChatGPT`) */
export const MCP_CLIENT_EVENT_PREFIX = 'client:';
/** 익명 검색어 이벤트 접두 (`q:월세`) */
export const MCP_QUERY_EVENT_PREFIX = 'q:';
/** 어느 규칙에도 맞지 않는 접속 AI 라벨 */
export const UNKNOWN_CLIENT = 'unknown';

const DAY_MS = 24 * 60 * 60 * 1000;

export interface McpQueryCount {
  query: string;
  hits: number;
}

export interface McpDailyStats {
  /** 기록된 MCP 요청 수 (initialize + tools/list + tools/call) */
  total: number;
  initialize: number;
  toolsList: number;
  toolsCall: number;
  /** 도구명별 tools/call 횟수 (허용 목록 밖 도구 호출은 'other') */
  byTool: Record<string, number>;
  /** initialize 기준 접속 AI 라벨별 횟수 (고정 라벨만, 원문 User-Agent 미저장) */
  byClient: Record<string, number>;
  /** search_benefits 검색어별 횟수 (정규화·익명화, 상위 MCP_TOP_QUERIES_LIMIT 개) */
  topQueries: McpQueryCount[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** id 가 있는 JSON-RPC 요청인지 (알림 notifications/* · 클라이언트 응답 제외). */
function hasRequestId(msg: Record<string, unknown>): boolean {
  return 'id' in msg && (typeof msg.id === 'string' || typeof msg.id === 'number' || msg.id === null);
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
  if (!hasRequestId(msg)) return [];
  if (msg.method === 'initialize') return ['initialize'];
  if (msg.method === 'tools/list') return ['tools/list'];
  if (msg.method === 'tools/call') {
    const name = isRecord(msg.params) && typeof msg.params.name === 'string' ? msg.params.name : '';
    const tool = (TOOL_NAMES as readonly string[]).includes(name) ? name : 'other';
    return ['tools/call', `tool:${tool}`];
  }
  return [];
}

// ---------- 접속 AI 분류 (byClient) ----------

/**
 * 접속 AI 분류 규칙 — 짧은 고정 라벨만 남긴다 (clientInfo.name·User-Agent 원문은 저장하지 않음).
 * 위에서부터 먼저 맞는 규칙 하나를 쓴다. 새 클라이언트가 보이면 여기에 한 줄 추가한다.
 */
const CLIENT_RULES: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: 'ChatGPT', re: /chatgpt|openai/i },
  { label: 'Claude', re: /claude|anthropic/i },
  { label: 'Perplexity', re: /perplexity/i },
  { label: 'Gemini', re: /gemini|google/i },
  { label: 'Copilot', re: /copilot/i },
  { label: 'Cursor', re: /cursor/i },
  { label: 'MCP-Inspector', re: /mcp[-_ ]?inspector/i },
  { label: 'curl', re: /\bcurl\b/i },
  { label: 'python', re: /python|httpx|aiohttp/i },
  { label: 'node', re: /\bnode\b|undici|axios|node-fetch/i },
  { label: 'postman', re: /postman/i },
  { label: 'browser', re: /mozilla\//i },
];

/** 문자열 하나를 고정 라벨로 분류한다. 맞는 규칙이 없으면 null. */
export function classifyClient(text: string): string | null {
  for (const { label, re } of CLIENT_RULES) if (re.test(text)) return label;
  return null;
}

/**
 * initialize 요청이면 접속 AI 라벨을 돌려준다.
 *  - params.clientInfo.name 이 있으면 우선 분류하고, 없거나 모르는 값이면 User-Agent 로 분류한다.
 *  - initialize 요청이 아니면(또는 id 없는 알림이면) null — 라벨을 만들지 않는다.
 */
export function clientLabelFor(msg: unknown, userAgent?: string | null): string | null {
  if (!isRecord(msg) || msg.method !== 'initialize' || !hasRequestId(msg)) return null;
  const params = isRecord(msg.params) ? msg.params : {};
  const info = isRecord(params.clientInfo) ? params.clientInfo : {};
  const name = typeof info.name === 'string' ? info.name.slice(0, 200) : '';
  const ua = typeof userAgent === 'string' ? userAgent.slice(0, 512) : '';
  return classifyClient(name) ?? classifyClient(ua) ?? UNKNOWN_CLIENT;
}

// ---------- 익명 검색어 (topQueries) ----------

/** 이메일·휴대전화·주민등록번호 형태·13자리 이상 연속 숫자가 든 검색어는 저장하지 않는다. */
const SENSITIVE_QUERY_PATTERNS: readonly RegExp[] = [
  /[^\s@]+@[^\s@]+\.[^\s@]+/, // 이메일
  /01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/, // 휴대전화
  /\d{6}[-\s]?[1-4]\d{6}/, // 주민등록번호 형태
  /\d(?:[-\s]?\d){12,}/, // 13자리 이상 연속 숫자 (계좌·사업자번호 등)
];

export function isSensitiveQuery(text: string): boolean {
  return SENSITIVE_QUERY_PATTERNS.some((re) => re.test(text));
}

/**
 * 검색어 정규화 — NFC·제어문자 제거·공백 축소·소문자·앞뒤 공백 정리 후 40자로 자른다.
 * 비었거나 개인정보 형태가 들어 있으면 null (기록하지 않음).
 */
export function normalizeSearchQuery(raw: string): string | null {
  const cleaned = raw
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  if (!cleaned || isSensitiveQuery(cleaned)) return null;
  const chars = Array.from(cleaned); // 코드포인트 단위로 잘라 서로게이트 쌍을 깨지 않는다
  const cut = chars.length > MCP_QUERY_MAX_LEN ? chars.slice(0, MCP_QUERY_MAX_LEN).join('').trim() : cleaned;
  return cut || null;
}

/** tools/call(search_benefits) 의 keyword 인자만 정규화해 돌려준다. 그 밖의 도구·인자는 null. */
export function searchQueryFor(msg: unknown): string | null {
  if (!isRecord(msg) || msg.method !== 'tools/call' || !hasRequestId(msg)) return null;
  const params = msg.params;
  if (!isRecord(params) || params.name !== 'search_benefits') return null;
  const args = isRecord(params.arguments) ? params.arguments : null;
  if (!args || typeof args.keyword !== 'string') return null;
  return normalizeSearchQuery(args.keyword);
}

/**
 * 메서드 이벤트(metricEventsFor)에 더해 익명 분류 이벤트를 돌려준다.
 *  - initialize → `client:<라벨>` (고정 라벨 또는 unknown)
 *  - tools/call(search_benefits, keyword 있음) → `q:<정규화 검색어>`
 */
export function metricExtraEventsFor(msg: unknown, userAgent?: string | null): string[] {
  const out: string[] = [];
  const client = clientLabelFor(msg, userAgent);
  if (client) out.push(`${MCP_CLIENT_EVENT_PREFIX}${client}`);
  const query = searchQueryFor(msg);
  if (query) out.push(`${MCP_QUERY_EVENT_PREFIX}${query}`);
  return out;
}

// ---------- 기록 · 집계 ----------

export function metricKey(date: string, event: string): string {
  return `${MCP_METRIC_PREFIX}${date}:${event}`;
}

/** 그 날짜에 이미 만들어진 검색어 키(q:…) 수. q: ≤ key < q; 범위. */
async function countQueryKeys(db: SubDb, date: string): Promise<number> {
  const from = metricKey(date, MCP_QUERY_EVENT_PREFIX);
  const to = `${from.slice(0, -1)};`;
  const [row] = await db.all<{ n: number }>('SELECT COUNT(*) AS n FROM rate_limits WHERE key >= ? AND key < ?', [from, to]);
  const n = Number(row?.n);
  return Number.isFinite(n) && n > 0 ? n : 0;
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
  let queryRoom: number | null = null; // 오늘 새로 만들 수 있는 검색어 키 수 (지연 계산)
  for (const event of events) {
    const key = metricKey(date, event);
    if (event.startsWith(MCP_QUERY_EVENT_PREFIX)) {
      // 이미 있는 검색어 키면 바로 올린다.
      const bumped = await db.run('UPDATE rate_limits SET count = count + 1 WHERE key = ?', [key]);
      if (bumped.changes > 0) continue;
      if (queryRoom === null) queryRoom = Math.max(0, MCP_QUERY_MAX_PER_DAY - (await countQueryKeys(db, date)));
      if (queryRoom <= 0) continue; // 하루 상한 초과 — 새 검색어 키는 만들지 않는다.
      queryRoom -= 1;
    }
    await db.run(
      'INSERT INTO rate_limits (key, count, expires_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1',
      [key, expires],
    );
  }
}

export function emptyMcpDailyStats(): McpDailyStats {
  return { total: 0, initialize: 0, toolsList: 0, toolsCall: 0, byTool: {}, byClient: {}, topQueries: [] };
}

/** rate_limits 조회 행(key, count) 중 해당 날짜의 mcp:* 키만 집계한다. */
export function parseMcpMetricRows(rows: ReadonlyArray<{ key: string; count: unknown }>, date: string): McpDailyStats {
  const out = emptyMcpDailyStats();
  const queries = new Map<string, number>();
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
    } else if (event.startsWith(MCP_CLIENT_EVENT_PREFIX)) {
      const label = event.slice(MCP_CLIENT_EVENT_PREFIX.length);
      if (label) out.byClient[label] = (out.byClient[label] ?? 0) + n;
    } else if (event.startsWith(MCP_QUERY_EVENT_PREFIX)) {
      const query = event.slice(MCP_QUERY_EVENT_PREFIX.length);
      if (query) queries.set(query, (queries.get(query) ?? 0) + n);
    }
  }
  out.total = out.initialize + out.toolsList + out.toolsCall;
  out.topQueries = [...queries.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .slice(0, MCP_TOP_QUERIES_LIMIT)
    .map(([query, hits]) => ({ query, hits }));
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
