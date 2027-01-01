import { diffDays } from '../date';
import type { MoneyItem } from './types';

export const SOON_DAYS = 30;

/** 오늘부터 30일 이내(오늘·30일째 포함)에 끝나는 항목. ‘확인 전’ 을 먼저, 그 안에서는 가까운 날짜부터. */
export function dueSoon(items: readonly MoneyItem[], today: string, days: number = SOON_DAYS): MoneyItem[] {
  const handled = (it: MoneyItem) => Number(it.status !== 'pending');
  return items
    .filter((it) => {
      const left = diffDays(today, it.endDate);
      return left >= 0 && left <= days;
    })
    .sort((a, b) => handled(a) - handled(b) || a.endDate.localeCompare(b.endDate));
}

export function dday(endDate: string, today: string): string {
  const left = diffDays(today, endDate);
  if (left === 0) return 'D-DAY';
  return left > 0 ? `D-${left}` : `${-left}일 지남`;
}
