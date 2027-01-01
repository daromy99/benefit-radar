// 입력 폼과 백업 파일이 함께 쓰는 검증 규칙.
import { isValidYmd } from '../date';
import { ITEM_STATUSES, LEAK_KINDS, type ItemStatus, type LeakKind } from './types';

export const LIMITS = { name: 60, memo: 200, fee: 100_000_000, items: 500 } as const;

export function isLeakKind(v: unknown): v is LeakKind {
  return typeof v === 'string' && (LEAK_KINDS as readonly string[]).includes(v);
}

export function isItemStatus(v: unknown): v is ItemStatus {
  return typeof v === 'string' && (ITEM_STATUSES as readonly string[]).includes(v);
}

/** 실제로 있는 날짜이면서 2000~2100년 사이인지. */
export function isItemDate(v: unknown): v is string {
  if (typeof v !== 'string' || !isValidYmd(v)) return false;
  const year = Number(v.slice(0, 4));
  return year >= 2000 && year <= 2100;
}

export function isFee(v: unknown): v is number | null {
  return v === null || (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 && v <= LIMITS.fee);
}

/** '17,600원' → 17600, 빈 값 → null(모름), 숫자가 아니면 undefined(오류). */
export function parseFee(raw: string): number | null | undefined {
  const s = raw.replace(/[\s,원₩]/g, '');
  if (s === '') return null;
  if (!/^\d+$/.test(s)) return undefined;
  const n = Number(s);
  return isFee(n) ? n : undefined;
}

export interface DraftInput {
  kind: string;
  name: string;
  endDate: string;
  currentFee: string;
  afterFee: string;
  memo: string;
}

export interface Draft {
  kind: LeakKind;
  name: string;
  endDate: string;
  currentFee: number | null;
  afterFee: number | null;
  memo: string;
}

export type FieldErrors = Partial<Record<keyof DraftInput, string>>;
export type DraftResult = { ok: true; draft: Draft } | { ok: false; errors: FieldErrors };

/** 필수는 서비스명과 날짜뿐이다. 요금·메모는 비어 있어도 저장된다. */
export function validateDraft(input: DraftInput): DraftResult {
  const errors: FieldErrors = {};
  const name = input.name.trim();
  const memo = input.memo.trim();
  const currentFee = parseFee(input.currentFee);
  const afterFee = parseFee(input.afterFee);

  if (!isLeakKind(input.kind)) errors.kind = '종류를 골라 주세요.';
  if (!name) errors.name = '서비스명을 입력해 주세요.';
  else if (name.length > LIMITS.name) errors.name = `서비스명은 ${LIMITS.name}자까지 쓸 수 있습니다.`;
  if (!isItemDate(input.endDate)) errors.endDate = '날짜를 골라 주세요.';
  const feeError = '숫자만 입력해 주세요. 모르면 비워 두어도 됩니다.';
  if (currentFee === undefined) errors.currentFee = feeError;
  if (afterFee === undefined) errors.afterFee = feeError;
  if (memo.length > LIMITS.memo) errors.memo = `메모는 ${LIMITS.memo}자까지 쓸 수 있습니다.`;

  if (Object.keys(errors).length > 0 || !isLeakKind(input.kind) || currentFee === undefined || afterFee === undefined) {
    return { ok: false, errors };
  }
  return { ok: true, draft: { kind: input.kind, name, endDate: input.endDate, currentFee, afterFee, memo } };
}
