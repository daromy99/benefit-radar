// GET /api/stats/daily — 알림 구독자 수를 숫자로만 돌려준다(이메일 등 개인정보 없음).
// 인증: `Authorization: Bearer <STATS_TOKEN>`. 시크릿이 없으면 엔드포인트를 끈다(503).
//
// 반환(dailyStatsResponse):
//   { date, cumulative: { subscribers, activeSubscribers }, daily: { newSubscribers }, mcp: { ... } }
//   - subscribers       : subscribers 행 전체(미인증 포함)
//   - activeSubscribers : verified = 1 (Double Opt-in 완료)
//   - newSubscribers    : 해당 날짜(KST) 에 created_at 이 들어온 수
//   - mcp               : 그 날짜(KST) 의 /mcp 호출 횟수 (메서드·도구명·접속 AI 라벨·익명 검색어별, IP 없음)
// 날짜는 모두 KST 기준이며, date 를 생략하면 "어제"(KST) 를 쓴다.
import { emptyMcpDailyStats, loadMcpDailyStats, type McpDailyStats } from '../mcp/metrics';
import type { SubDb } from '../subscribe/types';
import { sha256Hex } from '../subscribe/validate';

export const STATS_PATH = '/api/stats/daily';

/** KST 는 서머타임이 없으므로 고정 +9시간 오프셋으로 계산한다. */
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const NO_STORE = { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } as const;

export interface StatsDeps {
  db: SubDb;
  /** 시크릿 STATS_TOKEN. 비어 있으면 503 (엔드포인트 비활성). */
  token?: string | null;
  /** 테스트·재현용 시계 */
  now?: () => number;
}

export interface DailyStats {
  /** 기준일 (KST, YYYY-MM-DD) */
  date: string;
  cumulative: { subscribers: number; activeSubscribers: number };
  daily: { newSubscribers: number };
  /** 같은 날짜(KST) 의 /mcp 호출 집계 (메서드·도구명·접속 AI 라벨·익명 검색어별 횟수만) */
  mcp: McpDailyStats;
}

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...NO_STORE, ...extra },
  });
}

/** epoch ms → KST 기준 날짜 문자열(YYYY-MM-DD). */
export function kstDate(ms: number): string {
  return new Date(ms + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** `YYYY-MM-DD` 형식이면서 실제로 있는 날짜인지 (2026-02-31 같은 값 거부). */
export function isIsoDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/**
 * Bearer 토큰 비교. 둘 다 SHA-256 해시로 바꿔 비교해,
 * 길이가 다르거나 앞부분이 같은 경우에도 응답 시간으로 값이 새지 않게 한다.
 */
async function isAuthorized(request: Request, token: string): Promise<boolean> {
  const header = request.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!m) return false;
  const [got, want] = await Promise.all([sha256Hex(m[1].trim()), sha256Hex(token)]);
  return got === want;
}

function count(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export async function handleStatsApi(request: Request, deps: StatsDeps): Promise<Response> {
  if (!deps.token) return json(503, { ok: false, error: '통계 API가 비활성 상태입니다.' });
  if (request.method !== 'GET') return json(405, { ok: false, error: 'GET만 지원합니다.' }, { allow: 'GET' });
  if (!(await isAuthorized(request, deps.token))) {
    return json(401, { ok: false, error: '인증이 필요합니다.' }, { 'www-authenticate': 'Bearer' });
  }

  const now = (deps.now ?? Date.now)();
  const raw = new URL(request.url).searchParams.get('date');
  const date = raw ? raw : kstDate(now - DAY_MS);
  if (!isIsoDate(date)) return json(400, { ok: false, error: 'date 는 YYYY-MM-DD 형식이어야 합니다.' });

  let row: Record<string, unknown> | undefined;
  try {
    // 한 번의 스캔으로 누적·활성·신규를 함께 센다 (subscribers 는 수백 행 규모).
    // created_at 은 ISO8601 UTC 이므로 +9시간을 더해 KST 날짜로 비교한다.
    [row] = await deps.db.all<Record<string, unknown>>(
      `SELECT COUNT(*) AS total,
              COUNT(CASE WHEN verified = 1 THEN 1 END) AS active,
              COUNT(CASE WHEN date(created_at, '+9 hours') = ? THEN 1 END) AS fresh
         FROM subscribers`,
      [date],
    );
  } catch {
    return json(500, { ok: false, error: '통계를 계산하지 못했습니다.' });
  }

  const stats: DailyStats = {
    date,
    cumulative: { subscribers: count(row?.total), activeSubscribers: count(row?.active) },
    daily: { newSubscribers: count(row?.fresh) },
    mcp: emptyMcpDailyStats(),
  };
  try {
    stats.mcp = await loadMcpDailyStats(deps.db, date);
  } catch {
    // 계측 테이블 조회 실패는 구독 통계를 막지 않는다.
  }
  return json(200, stats);
}
