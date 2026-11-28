import { diffDays, formatDotted } from './date';

export type Status = 'upcoming' | 'open' | 'closing' | 'closed' | 'always' | 'budget' | 'unknown';

export interface PeriodLike {
  kind: 'fixed' | 'always' | 'budget' | 'unknown';
  startDate: string | null;
  endDate: string | null;
  /** 원문이 "별도 신청 불필요(자동 적용)"인 경우 */
  noApply?: boolean;
}

/** 마감 임박 기준: 마감일까지 7일 이내(D-7 포함). */
export const CLOSING_DAYS = 7;

/** 상태는 저장하지 않고 항상 계산한다. */
export function getStatus(period: PeriodLike, today: string): Status {
  switch (period.kind) {
    case 'always':
      return 'always';
    case 'budget':
      return 'budget';
    case 'unknown':
      return 'unknown';
  }
  const { startDate, endDate } = period;
  if (!startDate && !endDate) return 'unknown';
  if (startDate && diffDays(today, startDate) > 0) return 'upcoming';
  if (endDate) {
    const left = diffDays(today, endDate);
    if (left < 0) return 'closed';
    if (left <= CLOSING_DAYS) return 'closing';
  }
  return 'open';
}

/** 마감까지 남은 일수. fixed + endDate 가 있을 때만. */
export function daysLeft(period: PeriodLike, today: string): number | null {
  if (period.kind !== 'fixed' || !period.endDate) return null;
  return diffDays(today, period.endDate);
}

export const APPLICABLE_STATUSES: readonly Status[] = ['open', 'closing', 'always', 'budget'];

export function isApplicable(status: Status): boolean {
  return APPLICABLE_STATUSES.includes(status);
}

export interface StatusView {
  status: Status;
  /** 짧은 상태 이름 */
  label: string;
  /** D-Day 라벨 (해당 없으면 null) */
  dDay: string | null;
  /** 배지에 표시할 전체 문구 */
  text: string;
  /** 별도 신청이 필요 없는 혜택인지 */
  noApply: boolean;
}

/** 신청 불필요 혜택의 배지 보조 문구. */
export const NO_APPLY_LABEL = '신청 불필요';

const LABELS: Record<Status, string> = {
  upcoming: '접수예정',
  open: '접수중',
  closing: '마감임박',
  closed: '마감됨',
  always: '상시',
  budget: '예산소진시',
  unknown: '기간 확인필요',
};

export function dDayLabel(daysRemaining: number): string {
  return daysRemaining === 0 ? 'D-Day' : `D-${daysRemaining}`;
}

export function getStatusView(period: PeriodLike, today: string): StatusView {
  const status = getStatus(period, today);
  const label = LABELS[status];
  let dDay: string | null = null;
  let text = label;
  if (status === 'open' || status === 'closing') {
    const left = daysLeft(period, today);
    if (left !== null) {
      dDay = dDayLabel(left);
      text = left === 0 ? '오늘 마감' : `${label} ${dDay}`;
    }
  } else if (status === 'upcoming' && period.startDate) {
    dDay = dDayLabel(diffDays(today, period.startDate));
    text = `${label} ${formatDotted(period.startDate)}~`;
  }
  const noApply = period.noApply === true;
  // 목록에서 '상시'로 묶여도 "신청 버튼이 없는 이유"가 배지에서 바로 보이게 한다.
  if (noApply && (status === 'always' || status === 'budget')) text = `${label} · ${NO_APPLY_LABEL}`;
  return { status, label, dDay, text, noApply };
}

/** 목록 정렬 우선순위 (낮을수록 위). */
const RANK: Record<Status, number> = {
  closing: 0,
  open: 1,
  always: 2,
  budget: 2,
  upcoming: 3,
  unknown: 4,
  closed: 5,
};

export function statusRank(status: Status): number {
  return RANK[status];
}
