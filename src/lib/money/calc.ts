// 종료 후 12개월간 예상 추가 부담. 이용자가 입력한 요금에 기반한 '추정'이며, 실제로 절약한 돈이 아니다.
// 실제 절약액은 이 서비스가 알 수 없으므로 어디에서도 자동으로 계산하지 않는다.
import type { MoneyItem } from './types';

export const MONTHS = 12;
export const BURDEN_LABEL = `종료 후 ${MONTHS}개월간 예상 추가 부담`;

type Fees = Pick<MoneyItem, 'currentFee' | 'afterFee'>;

export interface Estimate {
  /** 종료 후 월 요금 − 현재 월 요금 (줄어들면 음수) */
  monthlyDiff: number;
  /** 종료 후 12개월간 예상 추가 부담. 요금이 같거나 줄어들면 0 */
  annualExtra: number;
}

/** 두 요금 중 하나라도 모르면 null (= '요금 확인 필요'). */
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

/** 금액 합계와 ‘요금 확인 필요’ 는 아직 ‘확인 전’ 인 항목만 센다. 이미 바꾸거나 해지했다면 그 부담은 생기지 않는다. */
export function summarize(items: readonly (Fees & Pick<MoneyItem, 'status'>)[]): Summary {
  let annualExtra = 0;
  let unknown = 0;
  for (const it of items) {
    if (it.status !== 'pending') continue;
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

export const CHICKEN_PRICE = 22_000;

/** 큰 금액 옆에 붙이는 체감용 표기. 한 마리 값이 안 되면 null. */
export function chicken(amount: number): string | null {
  const n = Math.floor(amount / CHICKEN_PRICE);
  return n >= 1 ? `치킨 약 ${n.toLocaleString('ko-KR')}마리` : null;
}
