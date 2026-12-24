// GET/POST /admin — 구독자 관리자 페이지 (서버 렌더링 HTML, 읽기 전용).
// 인증: `Authorization: Bearer <토큰>` 또는 로그인 폼 → HttpOnly 서명 쿠키.
//   토큰 = ADMIN_TOKEN, 없으면 STATS_TOKEN. 둘 다 없으면 503 (비활성).
// 쿠키 값은 `<만료 epoch초>.<HMAC-SHA256(토큰, 만료)>` 이며 토큰이 바뀌면 자동으로 무효가 된다.
// 개인정보 보호: 이메일은 기본 마스킹이고, `?full=1` 일 때만 전체를 보여준다. 모든 응답은 noindex·no-store.
import { AUDIENCES, BENEFIT_TYPES } from '../constants';
import { isSameOriginRequest } from '../http/origin';
import { AUDIENCE_LABELS, BENEFIT_LABELS } from '../labels';
import { loadMcpDailyStats, type McpDailyStats } from '../mcp/metrics';
import { kstDate } from '../stats/http';
import { selectionValues } from '../subscribe/selection';
import type { SubDb } from '../subscribe/types';
import { maskEmail, sha256Hex } from '../subscribe/validate';

export const ADMIN_PATH = '/admin';
export const COOKIE_NAME = 'br_admin';
const SESSION_SEC = 8 * 60 * 60;
const LIST_LIMIT = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

const HEADERS = {
  'cache-control': 'no-store',
  'x-robots-tag': 'noindex',
  'x-content-type-options': 'nosniff',
  // referrer-policy 는 same-origin — 외부로는 Referer 를 보내지 않되, 같은 출처 폼 POST 에서 브라우저가
  // Origin 헤더를 정상 값으로 보내게 한다 (no-referrer 문서에서는 Chromium 이 Origin: null 을 보내 CSRF 검사가 막았음).
  'referrer-policy': 'same-origin',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
} as const;

export interface AdminDeps {
  db: SubDb;
  adminToken?: string | null;
  /** ADMIN_TOKEN 이 없을 때 쓰는 폴백 */
  statsToken?: string | null;
  /** 서비스 대표 URL (www 변형도 같은 출처로 허용) */
  siteUrl?: string | null;
  now?: () => number;
}

export interface SubscriberRow {
  email: string;
  target_group: string;
  benefit_types: string | null;
  verified: number;
  created_at: string;
  last_notified_on: string | null;
}

export interface AdminSummary {
  total: number;
  verified: number;
  unverified: number;
  new7d: number;
  /** 최근 7일(KST, 오늘 포함) 안에 알림을 받은 구독자 수 — last_notified_on 기준 */
  notified7d: number;
  notifiedToday: number;
}

export interface Distribution {
  /** 코드 → 구독자 수 */
  counts: Record<string, number>;
  /** '전체'(제한 없음)를 고른 구독자 수 */
  any: number;
}

// ───────────────────────── 순수 집계 ─────────────────────────

/** 저장값(`전체` | `a,b`) 행들을 코드별로 센다. 여러 개를 고른 구독자는 각 항목에 한 번씩 들어간다. */
export function distribution(stored: Array<string | null | undefined>, allowed: readonly string[]): Distribution {
  const counts: Record<string, number> = Object.fromEntries(allowed.map((a) => [a, 0]));
  let any = 0;
  for (const s of stored) {
    const picked = selectionValues(s, allowed);
    if (!picked.length) any += 1;
    for (const p of picked) counts[p] += 1;
  }
  return { counts, any };
}

export interface ListFilter {
  q: string;
  status: 'all' | 'verified' | 'unverified';
}

export function parseFilter(params: URLSearchParams): ListFilter {
  const s = params.get('status');
  return {
    q: (params.get('q') ?? '').trim().toLowerCase().slice(0, 100),
    status: s === 'verified' || s === 'unverified' ? s : 'all',
  };
}

export function filterRows(rows: SubscriberRow[], f: ListFilter): SubscriberRow[] {
  return rows.filter((r) => {
    if (f.status === 'verified' && r.verified !== 1) return false;
    if (f.status === 'unverified' && r.verified === 1) return false;
    return !f.q || r.email.toLowerCase().includes(f.q);
  });
}

function count(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

export async function loadSummary(db: SubDb, nowMs: number): Promise<AdminSummary> {
  const today = kstDate(nowMs);
  const from = kstDate(nowMs - 6 * DAY_MS);
  const [row] = await db.all<Record<string, unknown>>(
    `SELECT COUNT(*) AS total,
            COUNT(CASE WHEN verified = 1 THEN 1 END) AS verified,
            COUNT(CASE WHEN date(created_at, '+9 hours') >= ? THEN 1 END) AS new7d,
            COUNT(CASE WHEN last_notified_on >= ? THEN 1 END) AS notified7d,
            COUNT(CASE WHEN last_notified_on = ? THEN 1 END) AS notified_today
       FROM subscribers`,
    [from, from, today],
  );
  const total = count(row?.total);
  const verified = count(row?.verified);
  return {
    total,
    verified,
    unverified: total - verified,
    new7d: count(row?.new7d),
    notified7d: count(row?.notified7d),
    notifiedToday: count(row?.notified_today),
  };
}

export async function loadRows(db: SubDb): Promise<SubscriberRow[]> {
  const cols = 'email, target_group, verified, created_at, last_notified_on';
  try {
    return await db.all<SubscriberRow>(`SELECT ${cols}, benefit_types FROM subscribers ORDER BY created_at DESC, id DESC`);
  } catch {
    // 0002 마이그레이션 전 스키마 — 혜택 유형은 모두 '전체'로 취급
    const rows = await db.all<SubscriberRow>(`SELECT ${cols} FROM subscribers ORDER BY created_at DESC, id DESC`);
    return rows.map((r) => ({ ...r, benefit_types: null }));
  }
}

// ───────────────────────── 인증 ─────────────────────────

async function hmacHex(key: string, msg: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(sig), (x) => x.toString(16).padStart(2, '0')).join('');
}

/** 해시로 바꿔 비교해 길이·앞부분 일치 여부가 응답 시간으로 새지 않게 한다. */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  return x === y;
}

export async function signSession(token: string, nowMs: number): Promise<string> {
  const exp = Math.floor(nowMs / 1000) + SESSION_SEC;
  return `${exp}.${await hmacHex(token, `admin:${exp}`)}`;
}

export async function verifySession(token: string, value: string, nowMs: number): Promise<boolean> {
  const m = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(value);
  if (!m || Number(m[1]) * 1000 < nowMs) return false;
  return sameSecret(m[2], await hmacHex(token, `admin:${m[1]}`));
}

function cookieValue(request: Request): string {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === COOKIE_NAME) return v.join('=');
  }
  return '';
}

async function isAuthorized(request: Request, token: string, nowMs: number): Promise<boolean> {
  const m = /^Bearer\s+(.+)$/i.exec((request.headers.get('authorization') ?? '').trim());
  if (m && (await sameSecret(m[1].trim(), token))) return true;
  const c = cookieValue(request);
  return c !== '' && verifySession(token, c, nowMs);
}

// ───────────────────────── 렌더링 ─────────────────────────

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

const STYLE = `body{font:14px/1.5 system-ui,sans-serif;margin:0;padding:24px;background:#f6f7f9;color:#1a1a1a}
h1{font-size:20px;margin:0 0 16px}h2{font-size:15px;margin:24px 0 8px}
.cards{display:flex;flex-wrap:wrap;gap:12px}.card{background:#fff;border:1px solid #e2e5ea;border-radius:8px;padding:12px 16px;min-width:130px}
.card b{display:block;font-size:24px}.card span{color:#555;font-size:12px}
table{border-collapse:collapse;background:#fff;width:100%}th,td{border:1px solid #e2e5ea;padding:6px 10px;text-align:left;vertical-align:top}
th{background:#eef0f3}.dist{width:auto;min-width:260px;margin-right:16px}.row{display:flex;flex-wrap:wrap;gap:24px;align-items:flex-start}
form.f{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}input,select,button{font:inherit;padding:6px 10px}
.muted{color:#666;font-size:12px}.err{color:#b00020}`;

function page(title: string, body: string, status = 200, extra: Record<string, string> = {}): Response {
  const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>${esc(title)}</title><style>${STYLE}</style></head><body>${body}</body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...HEADERS, ...extra } });
}

function loginPage(error = '', status = 200): Response {
  return page(
    '관리자 로그인',
    `<h1>혜택레이더 관리자</h1>${error ? `<p class="err">${esc(error)}</p>` : ''}
<form method="post" action="${ADMIN_PATH}" class="f"><input type="password" name="token" placeholder="관리자 토큰" autocomplete="current-password" required autofocus>
<button type="submit">로그인</button></form>`,
    status,
  );
}

function distTable(title: string, d: Distribution, allowed: readonly string[], labels: Record<string, string>): string {
  const rows = [
    ...allowed.map((a) => `<tr><td>${esc(labels[a] ?? a)}</td><td>${d.counts[a]}</td></tr>`),
    `<tr><td>전체(제한 없음)</td><td>${d.any}</td></tr>`,
  ].join('');
  return `<table class="dist"><thead><tr><th>${esc(title)}</th><th>구독자 수</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function labelOf(stored: string | null, allowed: readonly string[], labels: Record<string, string>): string {
  const v = selectionValues(stored, allowed);
  return v.length ? v.map((x) => labels[x] ?? x).join(' · ') : '전체';
}

/** KST 표시용 날짜·시각 (created_at 은 UTC ISO8601). */
function kstDateTime(iso: string): string {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? iso : new Date(ms + 9 * 3600_000).toISOString().slice(0, 16).replace('T', ' ');
}

/** 숫자 맵을 많은 순 → 이름 순으로 '이름 횟수 · …' 한 줄로 (관리자 화면용, 값은 esc). */
function countList(counts: Record<string, number>): string {
  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([name, n]) => `${esc(name)} ${n}`)
    .join(' · ');
}

export function renderDashboard(s: AdminSummary, rows: SubscriberRow[], f: ListFilter, full: boolean, mcp: McpDailyStats | null = null): string {
  const shown = filterRows(rows, f);
  const aud = distribution(rows.map((r) => r.target_group), AUDIENCES);
  const typ = distribution(rows.map((r) => r.benefit_types), BENEFIT_TYPES);
  const card = (label: string, n: number) => `<div class="card"><b>${n}</b><span>${esc(label)}</span></div>`;
  const mcpCards = mcp ? Object.entries(mcp.byTool).map(([name, n]) => `${esc(name)} ${n}`).join(' · ') : '';
  const mcpClients = mcp ? countList(mcp.byClient) : '';
  const mcpQueries = mcp ? mcp.topQueries.map((q) => `${esc(q.query)} ${q.hits}`).join(' · ') : '';
  const mcpSection = mcp
    ? `<h2>MCP 호출 (오늘 · KST)</h2>
<div class="cards">${card('MCP 요청', mcp.total)}${card('initialize', mcp.initialize)}${card('tools/list', mcp.toolsList)}${card('tools/call', mcp.toolsCall)}</div>
<p class="muted">도구별 tools/call: ${mcpCards || '아직 없음'}</p>
<p class="muted">접속 AI (initialize): ${mcpClients || '아직 없음'}</p>
<p class="muted">인기 검색어 (search_benefits): ${mcpQueries || '아직 없음'}</p>
<p class="muted">메서드·도구명·접속 AI 라벨 횟수와 검색어별 횟수만 D1 카운터에 일별로 기록합니다. 접속 AI 는 고정 라벨로만 남기고 IP·User-Agent 원문은 저장하지 않습니다. 검색어는 공백·대소문자 정리 후 40자로 줄이고 이메일·전화번호·13자리 숫자가 든 검색어는 버립니다.</p>`
    : '';
  const body = shown
    .slice(0, LIST_LIMIT)
    .map(
      (r) => `<tr><td>${esc(full ? r.email : maskEmail(r.email))}</td><td>${r.verified === 1 ? '인증' : '미인증'}</td>
<td>${esc(labelOf(r.target_group, AUDIENCES, AUDIENCE_LABELS))}</td><td>${esc(labelOf(r.benefit_types, BENEFIT_TYPES, BENEFIT_LABELS))}</td>
<td>${esc(kstDateTime(r.created_at))}</td><td>${esc(r.last_notified_on ?? '-')}</td></tr>`,
    )
    .join('');
  const sel = (v: string, l: string) => `<option value="${v}"${f.status === v ? ' selected' : ''}>${l}</option>`;
  return `<h1>혜택레이더 구독자 관리</h1>
<div class="cards">${card('전체 구독자', s.total)}${card('인증 완료', s.verified)}${card('미인증', s.unverified)}${card('최근 7일 신규', s.new7d)}
${card('최근 7일 알림 수신자', s.notified7d)}${card('오늘 알림 수신자', s.notifiedToday)}</div>
<p class="muted">발송 이력 테이블은 없어 구독자별 마지막 발송일(last_notified_on) 기준으로 집계합니다. 한 구독자가 여러 항목을 고르면 각 항목에 한 번씩 집계됩니다.</p>
<h2>선택 분포</h2><div class="row">${distTable('대상', aud, AUDIENCES, AUDIENCE_LABELS)}${distTable('혜택 유형', typ, BENEFIT_TYPES, BENEFIT_LABELS)}</div>
${mcpSection}
<h2>구독자 목록 (${shown.length}명${shown.length > LIST_LIMIT ? `, 상위 ${LIST_LIMIT}명 표시` : ''})</h2>
<form method="get" action="${ADMIN_PATH}" class="f"><input name="q" value="${esc(f.q)}" placeholder="이메일 검색">
<select name="status">${sel('all', '전체 상태')}${sel('verified', '인증 완료')}${sel('unverified', '미인증')}</select>
<label><input type="checkbox" name="full" value="1"${full ? ' checked' : ''}> 이메일 전체 보기</label><button type="submit">조회</button></form>
<table><thead><tr><th>이메일</th><th>상태</th><th>대상</th><th>혜택 유형</th><th>가입일(KST)</th><th>최근 발송일</th></tr></thead><tbody>${body || '<tr><td colspan="6">결과 없음</td></tr>'}</tbody></table>
<form method="post" action="${ADMIN_PATH}" class="f"><input type="hidden" name="action" value="logout"><button type="submit">로그아웃</button></form>`;
}

// ───────────────────────── 핸들러 ─────────────────────────

export async function handleAdmin(request: Request, deps: AdminDeps): Promise<Response> {
  const token = deps.adminToken || deps.statsToken;
  if (!token) return page('비활성', '<p>관리자 페이지가 비활성 상태입니다.</p>', 503);
  const now = (deps.now ?? Date.now)();
  const url = new URL(request.url);
  if (url.pathname.replace(/\/$/, '') !== ADMIN_PATH) return page('Not found', '<p>Not found</p>', 404);

  const secure = url.protocol === 'https:' ? '; Secure' : '';
  const cookie = (v: string, maxAge: number) => `${COOKIE_NAME}=${v}; Path=${ADMIN_PATH}; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;

  if (request.method === 'POST') {
    // 로그인·로그아웃 CSRF 방어: 같은 출처에서 온 폼만 허용.
    // Referrer-Policy: no-referrer 문서의 Chromium 이 보내는 `Origin: null` + `Sec-Fetch-Site: same-origin` 도
    // 같은 출처 제출로 인정한다 (isSameOriginRequest 참고). Origin 헤더가 없는 비브라우저 요청은 기존처럼 통과.
    if (!isSameOriginRequest(request, { siteUrl: deps.siteUrl, allowMissingOrigin: true })) {
      return page('거부', '<p>잘못된 요청 출처입니다.</p>', 403);
    }
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return loginPage('요청을 읽을 수 없습니다.', 400);
    }
    if (form.get('action') === 'logout') {
      return new Response(null, { status: 303, headers: { ...HEADERS, location: ADMIN_PATH, 'set-cookie': cookie('', 0) } });
    }
    const given = form.get('token');
    if (typeof given !== 'string' || !(await sameSecret(given.trim(), token))) return loginPage('토큰이 올바르지 않습니다.', 401);
    return new Response(null, {
      status: 303,
      headers: { ...HEADERS, location: ADMIN_PATH, 'set-cookie': cookie(await signSession(token, now), SESSION_SEC) },
    });
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return page('허용 안 됨', '<p>허용되지 않는 메서드입니다.</p>', 405, { allow: 'GET, HEAD, POST' });
  }
  if (!(await isAuthorized(request, token, now))) {
    // Bearer 를 보낸 API 호출은 401 + 챌린지, 브라우저는 로그인 폼
    if (request.headers.has('authorization')) {
      return page('인증 필요', '<p>인증이 필요합니다.</p>', 401, { 'www-authenticate': 'Bearer' });
    }
    return loginPage();
  }

  try {
    const [summary, rows, mcp] = await Promise.all([
      loadSummary(deps.db, now),
      loadRows(deps.db),
      loadMcpDailyStats(deps.db, kstDate(now)).catch(() => null),
    ]);
    const full = url.searchParams.get('full') === '1';
    return page('구독자 관리', renderDashboard(summary, rows, parseFilter(url.searchParams), full, mcp));
  } catch {
    return page('오류', '<p class="err">집계를 불러오지 못했습니다.</p>', 500);
  }
}
