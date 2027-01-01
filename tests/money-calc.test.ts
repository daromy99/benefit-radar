import { describe, expect, it } from 'vitest';
import { estimate, formula, needsCheck, summarize } from '../src/lib/money/calc';
import { countThisMonth, shareText } from '../src/lib/money/share';
import { parseFee, validateDraft } from '../src/lib/money/validate';
import { money } from './money-helpers';

describe('12개월 예상 추가 지출', () => {
  it('월 차액 × 12 (대표 예시: 17,600 → 39,600 = 264,000)', () => {
    expect(estimate({ currentFee: 17_600, afterFee: 39_600 })).toEqual({ monthlyDiff: 22_000, annualExtra: 264_000 });
    expect(formula({ currentFee: 17_600, afterFee: 39_600 })).toBe('(39,600원 − 17,600원) × 12개월 = 264,000원');
  });
  it('무료체험은 현재 요금 0원으로 계산한다 (0 을 미입력으로 보지 않는다)', () => {
    expect(estimate({ currentFee: 0, afterFee: 13_500 })?.annualExtra).toBe(162_000);
  });
  it('요금이 같거나 내려가면 0원이고, 마이너스나 절약액으로 표시하지 않는다', () => {
    expect(estimate({ currentFee: 30_000, afterFee: 30_000 })?.annualExtra).toBe(0);
    expect(estimate({ currentFee: 30_000, afterFee: 10_000 })?.annualExtra).toBe(0);
    expect(formula({ currentFee: 30_000, afterFee: 10_000 })).toBeNull();
  });
  it('요금을 하나라도 모르면 계산하지 않는다', () => {
    expect(estimate({ currentFee: 17_600, afterFee: null })).toBeNull();
    expect(estimate({ currentFee: null, afterFee: 39_600 })).toBeNull();
  });
  it('합계는 아는 항목만 더하고, 내려간 항목으로 상쇄하지 않는다', () => {
    const items = [money(), money({ currentFee: 30_000, afterFee: 10_000 }), money({ afterFee: null })];
    expect(summarize(items)).toEqual({ count: 3, needsCheck: 1, annualExtra: 264_000 });
  });
});

describe('최소 입력 저장', () => {
  const input = { kind: 'mobile', name: ' 알뜰폰 ', endDate: '2027-03-20', currentFee: '', afterFee: '', memo: '' };

  it('서비스명과 날짜만 있으면 통과하고 확인 필요 상태가 된다', () => {
    const r = validateDraft(input);
    expect(r).toEqual({ ok: true, draft: { kind: 'mobile', name: '알뜰폰', endDate: '2027-03-20', currentFee: null, afterFee: null, memo: '' } });
    expect(r.ok && needsCheck(r.draft)).toBe(true);
  });
  it.each(['mobile', 'internet', 'ott', 'rental'])('%s 도 종료 후 요금 없이 저장된다', (kind) => {
    expect(validateDraft({ ...input, kind, currentFee: '10,000' }).ok).toBe(true);
  });
  it('이미 지난 날짜도 저장된다', () => {
    expect(validateDraft({ ...input, endDate: '2026-01-01' }).ok).toBe(true);
  });
  it('이름이나 날짜가 없거나 날짜가 잘못되면 그 칸의 오류만 알려 준다', () => {
    const r = validateDraft({ ...input, name: '  ', endDate: '2027-02-30' });
    expect(!r.ok && Object.keys(r.errors)).toEqual(['name', 'endDate']);
  });
  it('요금 표기를 읽는다', () => {
    expect(parseFee('17,600원')).toBe(17_600);
    expect(parseFee('0')).toBe(0);
    expect(parseFee(' ')).toBeNull();
    for (const bad of ['모름', '-100', '1.5', '1e5', '99999999999']) expect(parseFee(bad)).toBeUndefined();
  });
});

describe('공유 문구', () => {
  it('이번 달 종료 항목만 센다 (같은 달이라도 해가 다르면 제외)', () => {
    const items = [{ endDate: '2027-01-02' }, { endDate: '2027-01-31' }, { endDate: '2027-02-01' }, { endDate: '2028-01-05' }];
    expect(countThisMonth(items, '2027-01-15')).toBe(2);
  });
  it('개수와 사이트 주소만 들어간다', () => {
    expect(shareText(2, 'https://mybenefitradar.com')).toBe('이번 달 돈 새는 날짜 2개 확인 완료\n새는돈 캘린더 https://mybenefitradar.com');
  });
});
