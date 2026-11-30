import { describe, expect, it } from 'vitest';
import { AUDIENCES, BENEFIT_TYPES } from '../src/lib/constants';
import type { Audience, BenefitType, Region } from '../src/lib/constants';
import { addDays } from '../src/lib/date';
import { EMPTY_FILTER, filterGrants, sortGrants } from '../src/lib/filter';
import { toIndexItem } from '../src/lib/grant-index';
import { getStatus } from '../src/lib/status';
import { listUrgentDeadlines, searchBenefits } from '../src/lib/mcp/search';
import type { SearchParams } from '../src/lib/mcp/search';
import { buildFixture, makeGrant, syntheticGrants, TODAY } from './mcp-helpers';

const grants = syntheticGrants(150);
const fx = buildFixture(grants);
const activeItems = grants.filter((g) => g.lifecycle === 'active').map(toIndexItem);

function siteIds(p: Omit<SearchParams, 'limit'>): string[] {
  const state = {
    ...EMPTY_FILTER,
    q: p.keyword ?? '',
    regions: p.region ? [p.region] : [],
    audiences: p.category && (AUDIENCES as readonly string[]).includes(p.category) ? [p.category] : [],
    types: p.category && (BENEFIT_TYPES as readonly string[]).includes(p.category) ? [p.category] : [],
  };
  return sortGrants(filterGrants(activeItems, state, TODAY), TODAY)
    .filter((i) => getStatus(i.period, TODAY) !== 'closed')
    .filter((i) => !p.deadlineBefore || (i.period.kind === 'fixed' && !!i.period.endDate && i.period.endDate <= p.deadlineBefore))
    .map((i) => i.id);
}

async function mcpIds(p: Omit<SearchParams, 'limit'>): Promise<string[]> {
  const r = await searchBenefits(fx.store, { ...p, limit: 1000 }, TODAY);
  expect(r.hasMore).toBe(false);
  return r.items.map((i) => i.id);
}

describe('searchBenefits parity with site filter', () => {
  const keywords = [undefined, '청년', '월세', '청년 월세', '서울시', '지원 3', '없는검색어xyz', '융자', '비용을'];
  const categories: Array<Audience | BenefitType | undefined> = [undefined, ...AUDIENCES, ...BENEFIT_TYPES];
  const regions: Array<Region | undefined> = [undefined, '전국', '서울', '경기', '세종', '제주', '강원'];

  it('키워드', async () => {
    for (const keyword of keywords) expect(await mcpIds({ keyword })).toEqual(siteIds({ keyword }));
  });
  it('카테고리', async () => {
    for (const category of categories) expect(await mcpIds({ category })).toEqual(siteIds({ category }));
  });
  it('지역', async () => {
    for (const region of regions) expect(await mcpIds({ region })).toEqual(siteIds({ region }));
  });
  it('조합', async () => {
    let nonEmpty = 0;
    for (const keyword of ['청년', '창업 융자', undefined]) {
      for (const category of categories) {
        for (const region of regions) {
          const want = siteIds({ keyword, category, region });
          if (want.length) nonEmpty++;
          expect(await mcpIds({ keyword, category, region })).toEqual(want);
        }
      }
    }
    expect(nonEmpty).toBeGreaterThan(20);
  });
  it('마감일 조건 (+ 조합)', async () => {
    for (const days of [3, 14, 40]) {
      const deadlineBefore = addDays(TODAY, days);
      for (const p of [{}, { keyword: '청년' }, { region: '서울' as Region }, { category: 'youth' as Audience }]) {
        expect(await mcpIds({ ...p, deadlineBefore })).toEqual(siteIds({ ...p, deadlineBefore }));
      }
    }
  });
});

describe('searchBenefits 동작', () => {
  it('limit 에서 멈추고 hasMore 를 알린다', async () => {
    const all = siteIds({});
    expect(all.length).toBeGreaterThan(10);
    const r = await searchBenefits(fx.store, { limit: 5 }, TODAY);
    expect(r.items.map((i) => i.id)).toEqual(all.slice(0, 5));
    expect(r.hasMore).toBe(true);
    const exact = await searchBenefits(fx.store, { limit: all.length }, TODAY);
    expect(exact.hasMore).toBe(false);
    const rr = await searchBenefits(fx.store, { limit: 4, region: '서울' }, TODAY);
    expect(rr.items.map((i) => i.id)).toEqual(siteIds({ region: '서울' }).slice(0, 4));
  });

  it('조회 시점에 마감된 공고는 인덱스에 있어도 제외된다', async () => {
    const future = '2027-03-01';
    const r = await searchBenefits(fx.store, { limit: 1000 }, future);
    const ids = r.items.map((i) => i.id);
    for (const it of r.items) {
      expect(getStatus({ kind: it.period.kind, startDate: it.period.startDate, endDate: it.period.endDate }, future)).not.toBe('closed');
    }
    expect(ids.length).toBeLessThan(siteIds({}).length);
  });

  it('prefix 영역(숫자·마스크)에 걸리는 토큰으로 오탐하지 않는다', async () => {
    const one = buildFixture([makeGrant({ id: 'z-1', title: '가나다', audiences: ['youth'] })]);
    // 'f' 'a' 같은 한 글자 토큰은 prefix 의 kind 문자에 걸릴 수 있다.
    expect((await searchBenefits(one.store, { keyword: 'a', limit: 5 }, TODAY)).items).toHaveLength(0);
    expect((await searchBenefits(one.store, { keyword: '0', limit: 5 }, TODAY)).items).toHaveLength(0);
    expect((await searchBenefits(one.store, { keyword: '가나', limit: 5 }, TODAY)).items).toHaveLength(1);
  });
});

describe('listUrgentDeadlines', () => {
  const day = (n: number) => addDays(TODAY, n);
  const f = buildFixture([
    makeGrant({ id: 'today', period: { kind: 'fixed', startDate: day(-5), endDate: day(0), rawText: '' } }),
    makeGrant({ id: 'd3', period: { kind: 'fixed', startDate: null, endDate: day(3), rawText: '' } }),
    makeGrant({ id: 'd7', period: { kind: 'fixed', startDate: day(-1), endDate: day(7), rawText: '' } }),
    makeGrant({ id: 'd8', period: { kind: 'fixed', startDate: day(-1), endDate: day(8), rawText: '' } }),
    makeGrant({ id: 'past', period: { kind: 'fixed', startDate: day(-9), endDate: day(-1), rawText: '' } }),
    makeGrant({ id: 'upcoming', period: { kind: 'fixed', startDate: day(1), endDate: day(4), rawText: '' } }),
    makeGrant({ id: 'always' }),
  ]);

  it('윈도 경계: D-0 포함, 지난 것/예정/범위 밖 제외', async () => {
    const r = await listUrgentDeadlines(f.store, 7, TODAY);
    expect(r.map((i) => i.id)).toEqual(['today', 'd3', 'd7']);
    expect((await listUrgentDeadlines(f.store, 1, TODAY)).map((i) => i.id)).toEqual(['today']);
    expect((await listUrgentDeadlines(f.store, 30, TODAY)).map((i) => i.id)).toEqual(['today', 'd3', 'd7', 'd8']);
  });

  it('입력한 today 기준으로 계산한다 (KST 날짜 경계)', async () => {
    const r = await listUrgentDeadlines(f.store, 1, day(3));
    expect(r.map((i) => i.id)).toEqual(['d3', 'upcoming']);
  });
});
