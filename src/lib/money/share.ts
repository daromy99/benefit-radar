import type { LeakKind, MoneyItem } from './types';

const GROUPS: ReadonlyArray<{ label: string; kinds: readonly LeakKind[] }> = [
  { label: '통신', kinds: ['mobile', 'internet'] },
  { label: '구독', kinds: ['ott'] },
  { label: '렌탈', kinds: ['rental'] },
];

export interface GroupCount {
  label: string;
  count: number;
}

/** 이번 달에 끝나는 ‘확인 전’ 항목을 유형별로 센다. 0건인 유형은 뺀다. */
export function countThisMonth(items: readonly Pick<MoneyItem, 'endDate' | 'kind' | 'status'>[], today: string): GroupCount[] {
  const due = items.filter((it) => it.status === 'pending' && it.endDate.slice(0, 7) === today.slice(0, 7));
  return GROUPS.map(({ label, kinds }) => ({ label, count: due.filter((it) => kinds.includes(it.kind)).length })).filter((g) => g.count > 0);
}

/** 공유 문구. 유형별 개수 말고는 아무것도 받지 않으므로 서비스명·금액·날짜가 섞일 수 없다. */
export function shareText(counts: readonly GroupCount[], siteUrl: string): string {
  const total = counts.reduce((sum, g) => sum + g.count, 0);
  if (total === 0) return `이번 달 확인할 고정비 만료일이 없어요. ${siteUrl}`;
  return `이번 달 확인할 고정비 만료일이 ${total}건 있어요. (${counts.map((g) => `${g.label} ${g.count}`).join(' · ')}) ${siteUrl}`;
}
