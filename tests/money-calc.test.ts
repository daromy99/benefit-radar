import { describe, expect, it } from 'vitest';
import { chicken, estimate, formula, needsCheck, summarize } from '../src/lib/money/calc';
import { countThisMonth, shareText } from '../src/lib/money/share';
import { parseFee, validateDraft } from '../src/lib/money/validate';
import { money } from './money-helpers';

describe('종료 후 12개월간 예상 추가 부담', () => {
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
  it('이미 변경·해지한 항목의 부담은 합계에 넣지 않는다', () => {
    const items = [money(), money({ status: 'changed' }), money({ status: 'cancelled', afterFee: null })];
    expect(summarize(items)).toEqual({ count: 3, needsCheck: 0, annualExtra: 264_000 });
  });
});

describe('치킨 환산', () => {
  it('22,000원 기준으로 내림하고, 한 마리가 안 되면 생략한다', () => {
    expect(chicken(0)).toBeNull();
    expect(chicken(21_999)).toBeNull();
    expect(chicken(22_000)).toBe('치킨 약 1마리');
    expect(chicken(43_999)).toBe('치킨 약 1마리');
    expect(chicken(264_000)).toBe('치킨 약 12마리');
    expect(chicken(22_000_000)).toBe('치킨 약 1,000마리');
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
  const url = 'https://mybenefitradar.com';
  it('이번 달에 끝나는 확인 전 항목만 유형별로 센다 (같은 달이라도 해가 다르면 제외)', () => {
    const items = [
      money({ kind: 'mobile', endDate: '2027-01-02' }),
      money({ kind: 'internet', endDate: '2027-01-31' }),
      money({ kind: 'ott', endDate: '2027-01-20' }),
      money({ kind: 'ott', endDate: '2027-01-21', status: 'cancelled' }),
      money({ kind: 'rental', endDate: '2027-02-01' }),
      money({ kind: 'rental', endDate: '2028-01-05' }),
    ];
    expect(countThisMonth(items, '2027-01-15')).toEqual([
      { label: '통신', count: 2 },
      { label: '구독', count: 1 },
    ]);
  });
  it('유형별 개수와 사이트 주소만 들어간다', () => {
    const items = (['mobile', 'ott', 'rental'] as const).map((kind) => money({ kind, name: '비밀이름', endDate: '2027-01-20' }));
    const text = shareText(countThisMonth(items, '2027-01-15'), url);
    expect(text).toBe(`이번 달 확인할 고정비 만료일이 3건 있어요. (통신 1 · 구독 1 · 렌탈 1) ${url}`);
  });
  it('이번 달 항목이 없으면 없다고 말한다', () => {
    expect(shareText([], url)).toBe(`이번 달 확인할 고정비 만료일이 없어요. ${url}`);
  });
});
