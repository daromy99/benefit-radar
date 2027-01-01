import { diffDays, formatDotted } from './date';

export type Status = 'upcoming' | 'open' | 'closing' | 'closed' | 'always' | 'budget' | 'unknown';

/**
 * getStatus 가 보는 기간 모양. rawText·closed 는 "기간 문구가 이미 마감을 뜻하는데 kind 가 옛날 파싱 결과로 남은"
 * 저장 데이터(예: 예산소진시로 저장된 "현재 접수 마감-예산소진")를 마감으로 판정하기 위한 선택 필드다.
 */
export interface PeriodLike {
  kind: 'fixed' | 'always' | 'budget' | 'unknown' | 'closed';
  startDate: string | null;
  endDate: string | null;
  /** 원문이 "별도 신청 불필요(자동 적용)"인 경우 */
  noApply?: boolean;
  /** 카드 인덱스가 미리 계산해 둔 마감 여부 (rawText 없이도 마감 표시) */
  closed?: boolean;
  /** 기간 원문 — 있으면 마감 표기·지난 연도 폴백을 여기서 판정한다 */
  rawText?: string;
}

/**
 * 기간 문구가 이미 "접수 마감·마감완료"를 뜻하는지.
 * "예산 소진 시 조기 마감", "선착순 마감"처럼 아직 접수 중일 수 있는 표현은 넣지 않는다.
 */
export function isExplicitlyClosedText(rawText: string | null | undefined): boolean {
  const t = (rawText ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  return /마감\s*완료|마감\s*(?:됨|되었|종료)|접수\s*마감(?!일)|신청\s*마감(?!일)|모집\s*마감(?!일|시|까지)|(?:신청|접수|모집)\s*종료/.test(t);
}

/**
 * 기간 문구에 적힌 연도가 모두 지난해 이전인지 (예: 2027년에 보는 "2026년 선착순", "26년 접수").
 * "2026년 기준" 같은 참고 연도 표기는 기간으로 보지 않는다.
 */
export function isPastYearText(rawText: string | null | undefined, today: string): boolean {
  const t = (rawText ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  const cleaned = t.replace(/\(?\s*(?:19|20)\d{2}\s*년(?:도)?\s*기준\s*\)?/g, ' ');
  const years: number[] = [];
  for (const m of cleaned.matchAll(/(?<!\d)(20\d{2})(?!\d)/g)) years.push(Number(m[1]));
  for (const m of cleaned.matchAll(/(?<!\d)(2\d)\s*년/g)) years.push(2000 + Number(m[1]));
  if (!years.length) return false;
  return Math.max(...years) < Number(today.slice(0, 4));
}

/** 마감 임박 기준: 마감일까지 7일 이내(D-7 포함). */
export const CLOSING_DAYS = 7;

/** 상태는 저장하지 않고 항상 계산한다. */
export function getStatus(period: PeriodLike, today: string): Status {
  if (period.kind === 'closed' || period.closed === true) return 'closed';
  // 저장된 kind 가 예산소진시·상시·미정이어도 기간 문구가 마감을 뜻하거나 지난 연도만 적혀 있으면 마감으로 본다.
  if (period.kind !== 'fixed' && period.rawText && (isExplicitlyClosedText(period.rawText) || isPastYearText(period.rawText, today))) {
    return 'closed';
  }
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
