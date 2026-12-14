import { describe, expect, it } from 'vitest';
import {
  EMPTY_FILTER, audienceTier, filterGrants, normalizeText, parseQuery, serializeQuery, sortGrants, toggleChip,
} from '../src/lib/filter';
import { item } from './helpers';

const T = '2026-11-28';
const list = [
  item({ id: 'a', title: '청년 월세', audiences: ['youth'], regions: ['서울'], benefitTypes: ['cash'], period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-12-20' } }),
  item({ id: 'b', title: '직장인 교육 바우처', audiences: ['worker'], regions: ['전국'], benefitTypes: ['voucher'] }),
  item({ id: 'c', title: '부산 소상공인 융자', agency: '부산시', audiences: ['business'], regions: ['부산'], benefitTypes: ['loan'], period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-12-01' } }),
  item({ id: 'd', title: '마감된 사업', audiences: ['youth', 'worker'], regions: ['경기'], benefitTypes: ['cash', 'voucher'], period: { kind: 'fixed', startDate: '2026-09-01', endDate: '2026-10-01' } }),
];
const ids = (s: Parameters<typeof filterGrants>[1]) => filterGrants(list, s, T).map((g) => g.id);

describe('filter', () => {
  it('빈 필터는 전부', () => expect(ids(EMPTY_FILTER)).toEqual(['a', 'b', 'c', 'd']));
  it('그룹 내 OR', () => expect(ids({ ...EMPTY_FILTER, audiences: ['youth', 'business'] })).toEqual(['a', 'c', 'd']));
  it('주거 유형 필터', () => {
    const l = [...list, item({ id: 'h', title: '공공임대 입주자 모집', benefitTypes: ['housing'] })];
    expect(filterGrants(l, { ...EMPTY_FILTER, types: parseQuery('?t=housing').types }, T).map((g) => g.id)).toEqual(['h']);
  });
  it('그룹 간 AND', () => expect(ids({ ...EMPTY_FILTER, audiences: ['youth'], types: ['voucher'] })).toEqual(['d']));
  it('지역 선택 시 전국 공고도 포함', () => expect(ids({ ...EMPTY_FILTER, regions: ['서울'] })).toEqual(['a', 'b']));
  it('전국만 선택하면 전국 공고만', () => expect(ids({ ...EMPTY_FILTER, regions: ['전국'] })).toEqual(['b']));
  it('기타 시·도 = 서울·경기·인천 외', () => expect(ids({ ...EMPTY_FILTER, regions: ['기타'] })).toEqual(['b', 'c']));
  it('신청 가능만: 마감 제외 / 마감 임박: closing 만', () => {
    expect(ids({ ...EMPTY_FILTER, statuses: ['open'] })).toEqual(['a', 'b', 'c']);
    expect(ids({ ...EMPTY_FILTER, statuses: ['closing'] })).toEqual(['c']);
    expect(filterGrants(list, { ...EMPTY_FILTER, statuses: ['closing'] }, '2026-11-25').map((g) => g.id)).toEqual(['c']);
  });
  it('텍스트 검색: 공백·기호 무시, 토큰 AND, 기관명 포함', () => {
    expect(ids({ ...EMPTY_FILTER, q: '청년월세' })).toEqual(['a']);
    expect(ids({ ...EMPTY_FILTER, q: '부산시' })).toEqual(['c']);
    expect(ids({ ...EMPTY_FILTER, q: '교육 바우처' })).toEqual(['b']);
    expect(ids({ ...EMPTY_FILTER, q: '없는검색어' })).toEqual([]);
  });
  it('normalizeText', () => expect(normalizeText('「청년」·월세 (A)')).toBe('청년월세a'));
});

describe('toggleChip', () => {
  it('전체 는 대상 선택을 비운다', () => {
    const s = toggleChip(toggleChip(EMPTY_FILTER, 'audiences', 'youth'), 'audiences', 'worker');
    expect(s.audiences).toEqual(['youth', 'worker']);
    expect(toggleChip(s, 'audiences', '전체').audiences).toEqual([]);
  });
  it('전국 은 다른 지역과 배타적', () => {
    let s = toggleChip(EMPTY_FILTER, 'regions', '서울');
    s = toggleChip(s, 'regions', '경기');
    expect(s.regions).toEqual(['서울', '경기']);
    s = toggleChip(s, 'regions', '전국');
    expect(s.regions).toEqual(['전국']);
    s = toggleChip(s, 'regions', '서울');
    expect(s.regions).toEqual(['서울']);
    expect(toggleChip(toggleChip(EMPTY_FILTER, 'regions', '전국'), 'regions', '전국').regions).toEqual([]);
  });
});

describe('URL query', () => {
  it('왕복 변환', () => {
    const s = { q: '월세', audiences: ['youth'], regions: ['서울', '경기'], types: ['cash'], statuses: ['open'] };
    expect(parseQuery(serializeQuery(s))).toEqual(s);
    expect(serializeQuery(EMPTY_FILTER)).toBe('');
  });
  it('알 수 없는 값은 무시, 전국과 다른 지역 동시 지정 시 전국만', () => {
    expect(parseQuery('?a=hacker,youth&r=전국,서울&t=zzz').audiences).toEqual(['youth']);
    expect(parseQuery('?r=전국,서울').regions).toEqual(['전국']);
    expect(parseQuery('?t=zzz').types).toEqual([]);
    expect(parseQuery('?t=housing').types).toEqual(['housing']);
    expect(parseQuery('?t=cash,housing,zzz').types).toEqual(['cash', 'housing']);
  });
});

describe('sortGrants', () => {
  it('임박 → 접수중 → 상시 → 마감 순', () => {
    expect(sortGrants(list, '2026-11-25').map((g) => g.id)).toEqual(['c', 'a', 'b', 'd']);
  });
});

describe('개인 우선 정렬 (personalFirst)', () => {
  const soon = '2026-11-20';
  const mixed = [
    item({ id: 'biz-close', title: '소상공인 자금', audiences: ['business'], period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-11-21' } }),
    item({ id: 'founder-close', title: '창업 패키지', audiences: ['founder'], period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-11-22' } }),
    item({ id: 'youth-open', title: '청년 월세', audiences: ['youth'], period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-12-20' } }),
    item({ id: 'parent-always', title: '육아수당', audiences: ['parent'], period: { kind: 'always', startDate: null, endDate: null } }),
    item({ id: 'none-always', title: '대상 미분류 사업', audiences: [], period: { kind: 'always', startDate: null, endDate: null } }),
    item({ id: 'mixed-close', title: '청년 소상공인 응원금', audiences: ['business', 'youth'], period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-11-23' } }),
    item({ id: 'biz-open', title: '중소기업 수출지원', audiences: ['business'], period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-12-30' } }),
  ];

  it('대상 등급: 개인 0 / 미분류 1 / 기업 전용 2', () => {
    expect(audienceTier({ audiences: ['youth'] })).toBe(0);
    expect(audienceTier({ audiences: ['business', 'senior'] })).toBe(0); // 혼합은 개인 대상
    expect(audienceTier({ audiences: [] })).toBe(1);
    expect(audienceTier({ audiences: ['business'] })).toBe(2);
    expect(audienceTier({ audiences: ['founder'] })).toBe(2);
  });

  it('같은 마감 상태 안에서는 개인·가족 대상이 기업 전용보다 앞', () => {
    const ids = sortGrants(mixed, soon, { personalFirst: true }).map((g) => g.id);
    expect(ids.indexOf('mixed-close')).toBeLessThan(ids.indexOf('biz-close'));
    expect(ids.indexOf('youth-open')).toBeLessThan(ids.indexOf('biz-open'));
  });

  it('마감 임박이 1순위라서 기업 전용 임박 공고가 개인 상시 공고보다 앞 (마감 신호 유지)', () => {
    const ids = sortGrants(mixed, soon, { personalFirst: true }).map((g) => g.id);
    expect(ids.indexOf('biz-close')).toBeLessThan(ids.indexOf('parent-always'));
  });

  it('기업 전용 공고도 목록에서 사라지지 않는다', () => {
    const ids = sortGrants(mixed, soon, { personalFirst: true }).map((g) => g.id);
    expect(ids).toContain('biz-close');
    expect(ids).toContain('founder-close');
  });

  // 변경 이유: 예전에는 audienceTier(0/1/2)가 같은 마감 상태 안에서 마감일보다 먼저 적용되어
  // 대상 미분류(1) D-1 카드가 개인(0) D-6 카드들 뒤로 밀렸다. 이제 개인·미분류는 한 구간, 기업 전용만 뒤 구간.
  it('개인(0)·미분류(1)는 같은 구간이라 마감일 순 — 미분류 D-1이 개인 D-6보다 앞', () => {
    const list2 = [
      item({ id: 'personal-d6', title: '청년 지원 A', audiences: ['youth'], period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-11-26' } }),
      item({ id: 'none-d1', title: '미분류 지원 B', audiences: [], period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-11-21' } }),
      item({ id: 'biz-d2', title: '기업 지원 C', audiences: ['business'], period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-11-22' } }),
    ];
    const ids = sortGrants(list2, soon, { personalFirst: true }).map((g) => g.id);
    expect(ids).toEqual(['none-d1', 'personal-d6', 'biz-d2']);
  });

  it('같은 마감 상태 안에서 기업 전용 이전 구간의 마감일은 단조 증가', () => {
    const ids = sortGrants(mixed, soon, { personalFirst: true });
    const close = ids.filter((g) => g.audiences.every((a) => a !== 'business' && a !== 'founder') && g.period.endDate);
    const dates = close.map((g) => g.period.endDate as string);
    expect(dates).toEqual([...dates].sort());
  });

  it('옵션을 주지 않으면 기존 정렬 그대로', () => {
    const a = sortGrants(mixed, soon).map((g) => g.id);
    const b = sortGrants(mixed, soon, {}).map((g) => g.id);
    expect(a).toEqual(b);
    expect(a).toEqual(['biz-close', 'founder-close', 'mixed-close', 'youth-open', 'biz-open', 'none-always', 'parent-always']);
  });
});
