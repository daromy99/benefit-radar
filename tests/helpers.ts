import type { GrantIndexItem } from '../src/lib/filter';

export function item(over: Partial<GrantIndexItem> = {}): GrantIndexItem {
  return {
    id: 'x-1',
    title: '청년 월세 지원',
    agency: '○○시',
    audiences: ['youth'],
    regions: ['전국'],
    regionDetail: null,
    benefitTypes: ['cash'],
    headline: '월세를 지원합니다',
    amountText: null,
    period: { kind: 'always', startDate: null, endDate: null },
    ...over,
  };
}
