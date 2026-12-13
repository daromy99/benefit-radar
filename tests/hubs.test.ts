import { describe, expect, it } from 'vitest';
import { AUDIENCES, REGIONS } from '../src/lib/constants';
import { REGION_CODES } from '../src/lib/mcp/regions';
import { sortGrants } from '../src/lib/filter';
import {
  CITY_HUBS,
  HUB_LIST_LIMIT,
  REGION_HUBS,
  TARGET_HUBS,
  guideMatchesRegion,
  hubDescription,
  hubFaq,
  hubH1,
  hubIntro,
  hubStats,
  hubTitle,
  limitHubList,
  matchGrantsForCity,
  matchGrantsForRegion,
  matchGrantsForTarget,
  renderInline,
  siblingCities,
} from '../src/lib/hubs';
import { item } from './helpers';

const TODAY = '2026-12-13';
const hwaseong = CITY_HUBS.find((c) => c.slug === 'hwaseong')!;
const suwon = CITY_HUBS.find((c) => c.slug === 'suwon')!;
const gyeonggi = REGION_HUBS.find((r) => r.slug === 'gyeonggi')!;
const youth = TARGET_HUBS.find((t) => t.slug === 'youth')!;
const parent = TARGET_HUBS.find((t) => t.slug === 'parent')!;

const fixed = (end: string) => ({ kind: 'fixed' as const, startDate: '2026-01-01', endDate: end });

describe('허브 정의', () => {
  it('REGION_HUBS 17개: slug 는 REGION_CODES 와 1:1, name 은 REGIONS(전국 제외)', () => {
    expect(REGION_HUBS).toHaveLength(17);
    const expected = REGIONS.filter((r) => r !== '전국');
    expect(REGION_HUBS.map((h) => h.name).sort()).toEqual([...expected].sort());
    for (const h of REGION_HUBS) expect(h.slug).toBe(REGION_CODES[h.name]);
    expect(new Set(REGION_HUBS.map((h) => h.slug)).size).toBe(17);
  });

  it('CITY_HUBS 21개(이슈 표 기준): slug·name 중복 없음, parent 는 유효한 시·도', () => {
    expect(CITY_HUBS).toHaveLength(21); // 표의 실제 행 수. 1+17+21+1+6 = 46페이지
    expect(new Set(CITY_HUBS.map((c) => c.slug)).size).toBe(CITY_HUBS.length);
    expect(new Set(CITY_HUBS.map((c) => c.name)).size).toBe(CITY_HUBS.length);
    const provinces = new Set(REGION_HUBS.map((r) => r.name));
    for (const c of CITY_HUBS) {
      expect(provinces.has(c.parent)).toBe(true);
      expect(REGIONS).toContain(c.parent);
    }
    expect(CITY_HUBS.some((c) => c.name === '제주시')).toBe(false);
    // 시·도 slug 와 충돌하면 /regions/[slug] 가 겹친다.
    const provinceSlugs = new Set(REGION_HUBS.map((r) => r.slug));
    for (const c of CITY_HUBS) expect(provinceSlugs.has(c.slug)).toBe(false);
  });

  it('TARGET_HUBS 6개: slug 는 AUDIENCES 와 1:1', () => {
    expect(TARGET_HUBS.map((t) => t.slug).sort()).toEqual([...AUDIENCES].sort());
  });

  it('지역 전용 가이드는 그 지역·상위 시·도에서만 노출한다', () => {
    expect(guideMatchesRegion('hidden-refunds-finding-order', '서울특별시')).toBe(true);
    expect(guideMatchesRegion('yeoncheon-citizen-safety-insurance', '연천군')).toBe(true);
    expect(guideMatchesRegion('yeoncheon-citizen-safety-insurance', '서울특별시')).toBe(false);
    expect(guideMatchesRegion('suwon-city-safety-insurance-guide', '수원시')).toBe(true);
    expect(guideMatchesRegion('suwon-city-safety-insurance-guide', '경기도')).toBe(true);
    expect(guideMatchesRegion('suwon-city-safety-insurance-guide', '서울특별시')).toBe(false);
  });

  it('siblingCities 는 자기 자신을 빼고 같은 시·도만 돌려준다', () => {
    const sib = siblingCities(hwaseong);
    expect(sib.length).toBeLessThanOrEqual(6);
    expect(sib.length).toBeGreaterThanOrEqual(4);
    expect(sib.every((c) => c.parent === '경기' && c.slug !== 'hwaseong')).toBe(true);
    expect(siblingCities(CITY_HUBS.find((c) => c.slug === 'wonju')!)).toEqual([]);
  });
});

describe('매칭', () => {
  it('matchGrantsForCity: regionDetail 일치 / 부모 시·도 다른 본문 제외 / 전국+제목 포함', () => {
    const a = item({ id: 'a', regions: ['경기'], regionDetail: '화성시', title: '청년 지원' });
    const b = item({ id: 'b', regions: ['경남'], regionDetail: null, title: '화성시 연계 사업' });
    const c = item({ id: 'c', regions: ['전국'], regionDetail: null, title: '화성시 청년 월세' });
    const d = item({ id: 'd', regions: ['경기'], regionDetail: null, agency: '화성시청', title: '소상공인 지원' });
    const e = item({ id: 'e', regions: ['전국', '서울'], regionDetail: null, title: '화성시 행사' });
    const f = item({ id: 'f', regions: ['경기'], regionDetail: '수원시', title: '수원시 지원' });
    const ids = matchGrantsForCity([a, b, c, d, e, f], hwaseong).map((g) => g.id);
    expect(ids).toEqual(['a', 'c', 'd']);
  });

  it('동명 충돌: 경기 광주시 공고는 광주광역시 허브에 섞이지 않는다 (시·도 매칭은 regions 기준)', () => {
    const gj = item({ id: 'gj', regions: ['경기'], regionDetail: '광주시' });
    expect(matchGrantsForRegion([gj], '광주')).toEqual([]);
  });

  it('matchGrantsForRegion 은 전국 공고를 넣지 않는다', () => {
    const items = [item({ id: '1', regions: ['전국'] }), item({ id: '2', regions: ['경기'] }), item({ id: '3', regions: ['경기', '서울'] })];
    expect(matchGrantsForRegion(items, '경기').map((g) => g.id)).toEqual(['2', '3']);
    expect(matchGrantsForRegion(items, '서울').map((g) => g.id)).toEqual(['3']);
  });

  it('matchGrantsForTarget', () => {
    const items = [item({ id: '1', audiences: ['youth'] }), item({ id: '2', audiences: ['parent', 'youth'] }), item({ id: '3', audiences: [] })];
    expect(matchGrantsForTarget(items, 'youth').map((g) => g.id)).toEqual(['1', '2']);
    expect(matchGrantsForTarget(items, 'senior')).toEqual([]);
  });
});

describe('hubStats', () => {
  const items = [
    item({ id: '1', regions: ['경기'], regionDetail: '화성시', audiences: ['youth', 'parent'], benefitTypes: ['cash'], period: fixed('2026-12-15') }),
    item({ id: '2', regions: ['경기'], regionDetail: '화성시', audiences: ['youth'], benefitTypes: ['cash', 'loan'], period: fixed('2026-12-20') }),
    item({ id: '3', regions: ['경기'], regionDetail: '수원시', audiences: ['senior'], benefitTypes: ['housing'], period: fixed('2026-12-13') }),
    item({ id: '4', regions: ['경기', '서울'], regionDetail: null, audiences: ['youth'], benefitTypes: [], period: { kind: 'always', startDate: null, endDate: null, noApply: true } }),
    item({ id: '5', regions: ['전국'], regionDetail: null, audiences: [], benefitTypes: [], period: { kind: 'always', startDate: null, endDate: null } }),
  ];
  const s = hubStats(items, TODAY);

  it('대상·유형 집계', () => {
    expect(s.total).toBe(5);
    expect(s.audiences).toMatchObject({ youth: 3, parent: 1, senior: 1, worker: 0 });
    expect(s.benefitTypes).toMatchObject({ cash: 2, loan: 1, housing: 1, voucher: 0 });
  });
  it('시·군 집계는 건수 내림차순', () => {
    expect(s.cities).toEqual([
      { name: '화성시', count: 2 },
      { name: '수원시', count: 1 },
    ]);
  });
  it('시·도 집계는 전국을 분리한다', () => {
    expect(s.regions[0]).toEqual({ region: '경기', count: 4 });
    expect(s.regions.find((r) => r.region === '서울')?.count).toBe(1);
    expect(s.nationwide).toBe(1);
  });
  it('D-7 마감 임박과 noApply 수', () => {
    expect(s.closing).toBe(3); // 12-13(오늘), 12-15, 12-20(D-7)
    expect(s.noApply).toBe(1);
  });
});

describe('문구', () => {
  const big = Array.from({ length: 1234 }, (_, i) => item({ id: `g${i}`, regions: ['경기'], audiences: ['youth'], regionDetail: '화성시' }));
  const stBig = hubStats(big, TODAY);
  const stSmall = hubStats(big.slice(0, 7), TODAY);

  it('H1 은 천 단위 구분 숫자를 쓴다', () => {
    expect(hubH1(gyeonggi, stBig, TODAY)).toBe('경기도 지원금 1,234개 — 지금 신청 가능한 지원사업');
    expect(hubH1(hwaseong, stBig, TODAY)).toBe('화성시 지원금 1,234개 — 화성시·경기도 공고 모아보기');
    expect(hubH1(youth, stBig, TODAY)).toBe('청년 지원금 총정리 — 2026년 신청 가능한 청년 지원사업 1,234개');
  });

  it('title 에 연도와 지원금/지원사업이 있고 사이트명은 없다', () => {
    for (const h of [...REGION_HUBS, ...CITY_HUBS, ...TARGET_HUBS]) {
      const t = hubTitle(h, TODAY);
      expect(t).toContain('2026');
      expect(t).toMatch(/지원금/);
      expect(t).toMatch(/지원사업/);
      expect(t).not.toContain('혜택레이더');
    }
  });

  it('title·description·H1·FAQ 가 허브마다 서로 다르다', () => {
    const hubs = [...REGION_HUBS, ...CITY_HUBS, ...TARGET_HUBS];
    const uniq = (f: (h: (typeof hubs)[number]) => string) => new Set(hubs.map(f)).size;
    expect(uniq((h) => hubTitle(h, TODAY))).toBe(hubs.length);
    expect(uniq((h) => hubDescription(h, stBig, TODAY))).toBe(hubs.length);
    expect(uniq((h) => hubH1(h, stBig, TODAY))).toBe(hubs.length);
    expect(uniq((h) => hubFaq(h, stBig, TODAY).map((f) => f.q).join('|'))).toBe(hubs.length);
  });

  it('description 은 80~150자', () => {
    for (const st of [stBig, stSmall, hubStats([], TODAY)]) {
      for (const h of [...REGION_HUBS, ...CITY_HUBS, ...TARGET_HUBS]) {
        const d = hubDescription(h, st, TODAY);
        expect(d.length, `${h.slug}: ${d}`).toBeGreaterThanOrEqual(80);
        expect(d.length, `${h.slug}: ${d}`).toBeLessThanOrEqual(150);
      }
    }
  });

  it('FAQ 는 3개이고 건수·기준일·링크를 담는다', () => {
    const f = hubFaq(gyeonggi, stBig, TODAY);
    expect(f).toHaveLength(3);
    expect(f[0].a).toContain('1,234개');
    expect(f[0].a).toContain(TODAY);
    expect(f[1].links?.[0].href).toBe('/targets/youth');
    expect(f[1].a).toContain('1,234개');
    expect(f[2].a).toContain('06시'.replace('06시', '오전 6시'));
    expect(hubFaq(hwaseong, stBig, TODAY)).toHaveLength(3);
    expect(hubFaq(youth, stBig, TODAY)).toHaveLength(3);
  });

  it('noApply 가 있는 대상 허브 FAQ 는 자동 적용 안내를 포함한다', () => {
    const withNo = hubStats([item({ period: { kind: 'always', startDate: null, endDate: null, noApply: true } })], TODAY);
    expect(hubFaq(parent, withNo, TODAY)[0].a).toContain('자동 적용');
    expect(hubFaq(parent, stBig, TODAY)[0].a).not.toContain('자동 적용');
  });

  it('시·군 소개는 부모 시·도 허브 링크를 문장 안에 넣는다', () => {
    const intro = hubIntro(hwaseong, stBig, TODAY);
    expect(intro[0]).toContain('[경기도](/regions/gyeonggi)');
    expect(renderInline(intro[0])).toContain('<a href="/regions/gyeonggi">경기도</a>');
    expect(suwon.parent).toBe('경기');
  });

  it('renderInline 은 HTML 을 이스케이프한다', () => {
    expect(renderInline('<b>x</b>')).toBe('&lt;b&gt;x&lt;/b&gt;');
  });
});

describe('목록 제한·정렬', () => {
  it('최대 120개이고 sortGrants 순서를 유지한다', () => {
    const items = Array.from({ length: 150 }, (_, i) =>
      item({ id: `g${String(i).padStart(3, '0')}`, title: `공고 ${i}`, period: fixed(`2027-01-${String((i % 28) + 1).padStart(2, '0')}`) }),
    );
    const { shown, total } = limitHubList(items, TODAY);
    expect(total).toBe(150);
    expect(shown).toHaveLength(HUB_LIST_LIMIT);
    expect(shown.map((g) => g.id)).toEqual(sortGrants(items, TODAY).slice(0, HUB_LIST_LIMIT).map((g) => g.id));
  });
  it('120개 이하이면 전부 돌려준다', () => {
    expect(limitHubList([item({ id: 'a' })], TODAY).shown).toHaveLength(1);
  });
});
