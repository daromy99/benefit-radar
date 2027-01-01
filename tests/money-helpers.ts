import type { HoldItem, MoneyItem } from '../src/lib/money/types';

export const NOW = '2027-01-01T03:00:00.000Z';

export function money(over: Partial<MoneyItem> = {}): MoneyItem {
  return {
    type: 'money',
    id: 'abc123',
    kind: 'mobile',
    name: '알뜰폰 7GB',
    endDate: '2027-03-20',
    currentFee: 17_600,
    afterFee: 39_600,
    memo: '',
    status: 'pending',
    createdAt: NOW,
    updatedAt: NOW,
    ...over,
  };
}

export function hold(over: Partial<HoldItem> = {}): HoldItem {
  return { type: 'hold', id: 'hold1', name: '로봇청소기', memo: '', price: 500_000, decideOn: '2027-02-01', createdAt: NOW, updatedAt: NOW, ...over };
}

/** 메모리 localStorage. */
export function memoryKv(init: Record<string, string> = {}) {
  const map = new Map(Object.entries(init));
  return { map, getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
}
