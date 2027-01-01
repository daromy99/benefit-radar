// 모든 날짜 계산은 KST(Asia/Seoul) 기준 'YYYY-MM-DD' 문자열로만 한다.
// `new Date()` 를 직접 비교하지 말 것 (GitHub Actions 는 UTC, 엣지케이스 #3).

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** 지금(또는 주어진 시각)의 KST 날짜. */
export function todayKST(now: Date = new Date()): string {
  return new Date(now.getTime() + KST_OFFSET_MS).toISOString().slice(0, 10);
}

export function isValidYmd(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function dayNumber(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS);
}

/** from → to 까지 남은 일수 (to 가 미래면 양수). */
export function diffDays(from: string, to: string): number {
  return dayNumber(to) - dayNumber(from);
}

export function addDays(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** 달을 더한다. 그 달에 없는 날이면 말일로 맞춘다 (1월 31일 + 1개월 = 2월 28일). */
export function addMonths(ymd: string, months: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m + months, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

/** 2026-11-28 → 2026.11.28 */
export function formatDotted(ymd: string): string {
  return ymd.replaceAll('-', '.');
}

/** 2026-11-28 → 2026년 11월 28일 */
export function formatKorean(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return `${y}년 ${m}월 ${d}일`;
}

export function yearOf(ymd: string): number {
  return Number(ymd.slice(0, 4));
}
