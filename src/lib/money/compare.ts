// ‘지금 해지 vs 만료까지 유지’ 단순 비교. 네 값은 모두 이용자가 입력한 것이다.
// 설치비·사은품 반환금·결합 할인 해제·일할 계산은 넣지 않는다 (화면에 반드시 고지한다).
import { won } from './calc';
import { parseFee } from './validate';

export const MAX_MONTHS = 120;
export const COMPARE_NOTICE =
  '설치비·사은품 반환금·결합 할인 해제·일할 계산은 제외한 단순 비교이며, 실제 위약금은 통신사 앱에서 확인한 금액을 입력해 주세요.';

export interface CompareInput {
  /** 현재 월 요금(원) */
  currentFee: number;
  /** 남은 약정(개월) */
  months: number;
  /** 지금 해지할 때 위약금(원) */
  penalty: number;
  /** 변경 후 월 요금(원) */
  nextFee: number;
}

export interface CompareResult {
  cancelTotal: number;
  keepTotal: number;
  /** 두 총비용의 차이 (항상 0 이상) */
  diff: number;
  cheaper: 'cancel' | 'keep' | 'same';
}

export function compare({ currentFee, months, penalty, nextFee }: CompareInput): CompareResult {
  const cancelTotal = penalty + nextFee * months;
  const keepTotal = currentFee * months;
  const cheaper = cancelTotal === keepTotal ? 'same' : cancelTotal < keepTotal ? 'cancel' : 'keep';
  return { cancelTotal, keepTotal, diff: Math.abs(cancelTotal - keepTotal), cheaper };
}

export function compareHeadline({ cheaper, diff }: CompareResult): string {
  if (cheaper === 'same') return '두 경우의 총비용이 같아요 (차이 0원)';
  return cheaper === 'cancel' ? `지금 해지가 ${won(diff)} 더 저렴해요` : `만료까지 유지가 ${won(diff)} 더 저렴해요`;
}

/** '12개월' → 12, 빈 값 → null(미입력), 정수가 아니거나 범위를 넘으면 undefined(오류). */
export function parseMonths(raw: string): number | null | undefined {
  const s = raw.replace(/[\s,]|개월/g, '');
  if (s === '') return null;
  if (!/^\d{1,3}$/.test(s) || Number(s) > MAX_MONTHS) return undefined;
  return Number(s);
}

export type CompareField = keyof CompareInput;
export type CompareForm = Record<CompareField, string>;
export interface CheckedCompare {
  /** 네 칸이 모두 올바를 때만 채워진다. 빈 칸을 0 으로 간주하지 않는다. */
  input: CompareInput | null;
  errors: Partial<Record<CompareField, string>>;
}

export function checkCompare(form: CompareForm): CheckedCompare {
  const months = parseMonths(form.months);
  const fees = { currentFee: parseFee(form.currentFee), penalty: parseFee(form.penalty), nextFee: parseFee(form.nextFee) };
  const errors: CheckedCompare['errors'] = {};
  if (months === undefined) errors.months = `0~${MAX_MONTHS} 사이의 개월 수를 입력해 주세요.`;
  for (const key of ['currentFee', 'penalty', 'nextFee'] as const) {
    if (fees[key] === undefined) errors[key] = '숫자만 입력해 주세요. (원 단위)';
  }
  const { currentFee, penalty, nextFee } = fees;
  const filled = months != null && currentFee != null && penalty != null && nextFee != null;
  return { input: filled ? { currentFee, months, penalty, nextFee } : null, errors };
}
