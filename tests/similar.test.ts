import { describe, expect, it } from 'vitest';
import { findNewerInSeries, findSimilar, titleYear } from '../src/lib/similar';
import { item } from './helpers';

const T = '2026-11-28';
const open = { kind: 'fixed' as const, startDate: '2026-11-01', endDate: '2026-12-20' };
const closed = { kind: 'fixed' as const, startDate: '2026-09-01', endDate: '2026-10-01' };

describe('findSimilar', () => {
  const target = item({ id: 't', audiences: ['business'], benefitTypes: ['cash'], regions: ['서울'], period: closed });
  it('같은 대상 우선, 마감·자기 자신 제외', () => {
    const all = [
      target,
      item({ id: 's1', audiences: ['business'], period: open }),
      item({ id: 's2', audiences: ['business'], period: closed }),
      item({ id: 'o', audiences: ['youth'], benefitTypes: ['loan'], period: open }),
    ];
    const r = findSimilar(target, all, T);
    expect(r.items.map((g) => g.id)).toEqual(['s1']);
  });
  it('폴백 체인: 대상 → 유형 → 전국 상시', () => {
    const all = [
      target,
      item({ id: 'aud', audiences: ['business'], period: open }),
      item({ id: 'typ', audiences: ['youth'], benefitTypes: ['cash'], regions: ['부산'], period: open }),
      item({ id: 'alw', audiences: ['senior'], benefitTypes: ['loan'], regions: ['전국'], period: { kind: 'always', startDate: null, endDate: null } }),
      item({ id: 'zzz', audiences: ['senior'], benefitTypes: ['loan'], regions: ['부산'], period: open }),
    ];
    const r = findSimilar(target, all, T);
    expect(r.items.map((g) => g.id)).toEqual(['aud', 'typ', 'alw']);
    expect(r.levels).toEqual([0, 1, 2]);
  });
  it('후보가 없으면 빈 배열', () => {
    expect(findSimilar(target, [target], T).items).toEqual([]);
  });
});

describe('series', () => {
  it('제목 연도 추출 및 최신 연도 공고 찾기', () => {
    expect(titleYear('2026년 창업 패키지')).toBe(2026);
    const mk = (id: string, title: string) => ({ ...item({ id, title }), seriesKey: 'k', firstSeenAt: '2026-01-01' });
    const a = mk('a', '2026년 창업 패키지');
    const b = mk('b', '2027년 창업 패키지');
    expect(findNewerInSeries(a, [a, b])?.id).toBe('b');
    expect(findNewerInSeries(b, [a, b])).toBeNull();
  });
});
