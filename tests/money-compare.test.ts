import { describe, expect, it } from 'vitest';
import { checkCompare, compare, compareHeadline, parseMonths } from '../src/lib/money/compare';

const base = { currentFee: 40_000, months: 10, penalty: 100_000, nextFee: 20_000 };

describe('지금 해지 vs 만료까지 유지', () => {
  it('해지가 유리: 100,000 + 20,000×10 = 300,000 < 400,000', () => {
    const r = compare(base);
    expect(r).toEqual({ cancelTotal: 300_000, keepTotal: 400_000, diff: 100_000, cheaper: 'cancel' });
    expect(compareHeadline(r)).toBe('지금 해지가 100,000원 더 저렴해요');
  });
  it('유지가 유리: 위약금이 차액보다 크다', () => {
    const r = compare({ ...base, penalty: 250_000 });
    expect(r).toEqual({ cancelTotal: 450_000, keepTotal: 400_000, diff: 50_000, cheaper: 'keep' });
    expect(compareHeadline(r)).toBe('만료까지 유지가 50,000원 더 저렴해요');
  });
  it('차이가 0원이면 같다고 표시한다', () => {
    const r = compare({ ...base, penalty: 200_000 });
    expect(r).toMatchObject({ diff: 0, cheaper: 'same' });
    expect(compareHeadline(r)).toContain('같아요');
  });
  it('남은 약정 0개월이면 위약금만 남는다', () => {
    expect(compare({ ...base, months: 0 })).toEqual({ cancelTotal: 100_000, keepTotal: 0, diff: 100_000, cheaper: 'keep' });
    expect(compare({ ...base, months: 0, penalty: 0 }).cheaper).toBe('same');
  });
  it('0원 요금·0원 위약금도 그대로 계산한다', () => {
    expect(compare({ ...base, penalty: 0, nextFee: 0 })).toMatchObject({ cancelTotal: 0, keepTotal: 400_000, cheaper: 'cancel' });
    expect(compare({ currentFee: 0, months: 12, penalty: 0, nextFee: 0 })).toMatchObject({ diff: 0, cheaper: 'same' });
  });
  it('입력 상한에서도 정수로 정확하다', () => {
    const r = compare({ currentFee: 100_000_000, months: 120, penalty: 100_000_000, nextFee: 100_000_000 });
    expect(r.diff).toBe(100_000_000);
    expect(Number.isSafeInteger(r.cancelTotal)).toBe(true);
  });
});

describe('비교기 입력', () => {
  const form = { currentFee: '40,000원', months: '10개월', penalty: '100,000', nextFee: '20000' };
  it('원·쉼표·개월 표기를 읽는다', () => {
    expect(checkCompare(form)).toEqual({ input: base, errors: {} });
  });
  it('빈 칸을 0 으로 간주하지 않는다', () => {
    expect(checkCompare({ ...form, penalty: '' })).toEqual({ input: null, errors: {} });
    expect(checkCompare({ ...form, penalty: '0' }).input?.penalty).toBe(0);
  });
  it('잘못된 칸만 오류로 알린다', () => {
    const r = checkCompare({ ...form, months: '1.5', nextFee: '-1' });
    expect(r.input).toBeNull();
    expect(Object.keys(r.errors)).toEqual(['months', 'nextFee']);
    for (const bad of ['-1', '121', 'abc', '1e2']) expect(parseMonths(bad)).toBeUndefined();
  });
});
