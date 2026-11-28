// 마감 후 보관 기간. 의존성 없는 순수 함수만 둔다.
import { diffDays } from '../../src/lib/date';

export const DEFAULT_CLOSED_RETENTION_DAYS = 30;

/** 환경변수 값 → 보관 일수. 숫자가 아니거나 음수면 기본값(30). 0 허용. */
export function parseRetentionDays(raw: string | number | undefined | null): number {
  if (raw === undefined || raw === null || raw === '') return DEFAULT_CLOSED_RETENTION_DAYS;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_CLOSED_RETENTION_DAYS;
}

/** fixed + endDate 가 있고, 마감 후 retentionDays 를 "초과"해 지났으면 true. 그 외 상태는 절대 true 가 아니다. */
export function isStaleClosed(
  period: { kind: string; endDate: string | null },
  today: string,
  retentionDays: number,
): boolean {
  return period.kind === 'fixed' && period.endDate != null && diffDays(period.endDate, today) > retentionDays;
}
