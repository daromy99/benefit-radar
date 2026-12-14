import { describe, expect, it, vi } from 'vitest';

// 금액 추출은 공고 1건당 한 번만 돌아야 한다.
// (목록·상세 페이지가 매번 "전체 공고 → toIndexItem"을 다시 돌리므로, 캐시가 없으면
//  빌드 비용이 페이지 수 × 공고 수로 늘어나 배포가 15분 타임아웃에 걸린다 — 2026-12-14 회귀)
const calls = { n: 0 };

vi.mock('../src/lib/benefit-amount', async (importOriginal) => {
  const orig = await importOriginal<typeof import('../src/lib/benefit-amount')>();
  return {
    ...orig,
    extractBenefit: (g: Parameters<typeof orig.extractBenefit>[0]) => {
      calls.n += 1;
      return orig.extractBenefit(g);
    },
  };
});

const { toIndexItem } = await import('../src/lib/grant-index');
type Grant = Parameters<typeof toIndexItem>[0];

function grant(i: number): Grant {
  return {
    id: `cache-test-${i}`,
    title: `청년 지원금 ${i}`,
    agency: '○○시',
    audiences: ['youth'],
    regions: ['전국'],
    regionDetail: null,
    benefitTypes: ['cash'],
    benefit: { headline: '최대 50만원을 지원합니다', amountText: null, amountMax: null },
    summary3: ['지원 대상은 청년입니다', '최대 50만원을 지원합니다', '온라인 신청'],
    period: { kind: 'always', startDate: null, endDate: null, rawText: '상시' },
    lifecycle: 'active',
  } as unknown as Grant;
}

describe('toIndexItem 금액 추출 캐시', () => {
  it('같은 공고를 여러 번 변환해도 추출은 id 당 한 번만 한다', () => {
    const grants = Array.from({ length: 50 }, (_, i) => grant(i));

    const first = grants.map(toIndexItem);
    expect(calls.n).toBe(50);
    expect(first[0].amountHint).toBe('최대 50만원');

    // 상세 페이지 1장이 하는 일: 전체를 두 번 매핑
    for (let page = 0; page < 5; page++) {
      grants.map(toIndexItem);
      grants.map(toIndexItem);
    }
    expect(calls.n).toBe(50);
  });

  it('amountText 가 있는 공고는 원천 금액을 쓰고, 파생값(입주 부담 포함)은 여전히 id 당 한 번만 계산한다', () => {
    const before = calls.n;
    const g = { ...grant(999), benefit: { headline: '지원', amountText: '100만원', amountMax: 1000000 } } as unknown as Grant;
    const item = toIndexItem(g);
    toIndexItem(g);
    expect(item.amountText).toBe('100만원');
    expect(item.amountHint).toBeNull();
    expect(calls.n).toBe(before + 1);
  });
});
