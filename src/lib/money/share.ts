import type { MoneyItem } from './types';

/** 이번 달에 끝나는 항목 수. */
export function countThisMonth(items: readonly Pick<MoneyItem, 'endDate'>[], today: string): number {
  return items.filter((it) => it.endDate.slice(0, 7) === today.slice(0, 7)).length;
}

/** 공유 문구. 개수 말고는 아무것도 받지 않으므로 서비스명·금액·날짜가 섞일 수 없다. */
export function shareText(count: number, siteUrl: string): string {
  return `이번 달 돈 새는 날짜 ${count}개 확인 완료\n새는돈 캘린더 ${siteUrl}`;
}
