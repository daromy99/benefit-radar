// 12개월 예상 추가 지출. 이용자가 입력한 요금에 기반한 '추정'이며, 실제로 절약한 돈이 아니다.
// 실제 절약액은 이 서비스가 알 수 없으므로 어디에서도 자동으로 계산하지 않는다.
import type { MoneyItem } from './types';

export const MONTHS = 12;

type Fees = Pick<MoneyItem, 'currentFee' | 'afterFee'>;

export interface Estimate {
  /** 종료 후 월 요금 − 현재 월 요금 (줄어들면 음수) */
  monthlyDiff: number;
  /** 12개월 예상 추가 지출. 요금이 같거나 줄어들면 0 */
  annualExtra: number;
}

/** 두 요금 중 하나라도 모르면 null (= '확인 필요'). */
export function estimate({ currentFee, afterFee }: Fees): Estimate | null {
  if (currentFee === null || afterFee === null) return null;
  const monthlyDiff = afterFee - currentFee;
  return { monthlyDiff, annualExtra: Math.max(0, monthlyDiff) * MONTHS };
}

export function needsCheck(fees: Fees): boolean {
  return estimate(fees) === null;
}

export interface Summary {
  count: number;
  needsCheck: number;
  annualExtra: number;
}

export function summarize(items: readonly Fees[]): Summary {
  let annualExtra = 0;
  let unknown = 0;
  for (const it of items) {
    const e = estimate(it);
    if (e) annualExtra += e.annualExtra;
    else unknown += 1;
  }
  return { count: items.length, needsCheck: unknown, annualExtra };
}

export function won(n: number): string {
  return `${n.toLocaleString('ko-KR')}원`;
}

/** 화면에 보여 줄 계산식. 예: (39,600원 − 17,600원) × 12개월 = 264,000원 */
export function formula({ currentFee, afterFee }: Fees): string | null {
  const e = estimate({ currentFee, afterFee });
  if (!e || currentFee === null || afterFee === null || e.monthlyDiff <= 0) return null;
  return `(${won(afterFee)} − ${won(currentFee)}) × ${MONTHS}개월 = ${won(e.annualExtra)}`;
}
