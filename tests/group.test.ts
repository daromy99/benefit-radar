import { describe, expect, it } from 'vitest';
import { EMPTY_FILTER } from '../src/lib/filter';
import {
  coreBusinessTitle,
  groupMetaLine,
  groupRegionSummary,
  groupRows,
  groupToggleLabel,
  localityOf,
  metaLine,
  orderGroupItems,
  shortRegionLabel,
  shortenProvinces,
  shouldGroup,
} from '../src/lib/group';
import { renderCardHtml } from '../src/lib/card-html';
import { item } from './helpers';

const eochon = (id: string, title: string, region: GrantIndexItem['regions'], detail: string | null = null) =>
  item({
    id,
    title,
    regions: region,
    regionDetail: detail,
    agency: '한국어촌어항공단',
    period: { kind: 'fixed', startDate: '2026-12-01', endDate: '2026-12-14' },
  });

type GrantIndexItem = ReturnType<typeof item>;

describe('coreBusinessTitle — 지역·연도·일반 접미어만 떼어 낸다', () => {
  it('시·도 대괄호 접두어, 시·군·구, 연도를 뗀다', () => {
    expect(coreBusinessTitle('[강원] 강릉시 2027년 청년어촌정착지원 사업 모집 공고')).toBe('청년어촌정착');
    expect(coreBusinessTitle('[부산] 강서구 2027년 청년어촌정착지원 신청 공고')).toBe('청년어촌정착');
    expect(coreBusinessTitle('[울산] 북구 2027년 청년어촌정착지원사업 신청 공고')).toBe('청년어촌정착');
    expect(coreBusinessTitle('[전남광주] 순천시 2027년 청년어촌정착지원사업 신청자 모집 공고')).toBe('청년어촌정착');
    expect(coreBusinessTitle('[인천] 강화군 2027년 청년어촌정착 지원사업 신청 공고')).toBe('청년어촌정착');
    expect(coreBusinessTitle('[경남] 김해시 2027년 청년창업농 맞춤형 지원사업 공모계획 공고')).toBe('청년창업농맞춤형');
    expect(coreBusinessTitle('[경남] 하동군 2027년 청년창업농 맞춤형 지원사업 신청 공고')).toBe('청년창업농맞춤형');
  });

  it('데이터에 적힌 상세 지역명과 괄호 지역은 뗀다', () => {
    expect(coreBusinessTitle('산모·신생아 건강관리 지원(서산시)', null)).toBe('산모신생아건강관리');
    expect(coreBusinessTitle('마포구 청년 면접정장 대여사업', '마포구')).toBe('청년면접정장대여');
  });

  it('기관명 대괄호는 남긴다 (지역이 아니라 사업 주체라서)', () => {
    expect(coreBusinessTitle('[도봉구청년창업센터] 2027년 신규 입주기업 모집')).toContain('도봉구청년창업센터');
  });

  it('서로 다른 사업은 다른 핵심 사업명이 된다', () => {
    expect(coreBusinessTitle('청년 월세 지원')).not.toBe(coreBusinessTitle('청년 교육 바우처'));
    expect(coreBusinessTitle('2027년 대전광역시 서구 청년창업지원센터 입주기업 1차 모집 공고')).not.toBe(
      coreBusinessTitle('서대문청년창업센터 기업입주공간 2027년 상반기 입주기업 모집 공고'),
    );
  });
});

describe('localityOf — 목록에서 지역을 구분해 보여 주기', () => {
  it('제목의 시·군·구 이름을 읽는다', () => {
    expect(localityOf('[강원] 강릉시 2027년 청년어촌정착지원 사업 모집 공고')).toBe('강릉시');
    expect(localityOf('[울산] 북구 2027년 청년어촌정착지원사업 신청 공고')).toBe('북구');
    expect(localityOf('2026년 다자녀 가정 이사비 지원')).toBe('');
    expect(localityOf('[제주] 2027년 청년어촌정착지원 사업 대상자 모집 공고')).toBe('');
  });
});

describe('groupRows — 첫 화면 도배 방지', () => {
  it('지역만 다른 같은 사업 7건을 대표 카드 1장으로 묶는다', () => {
    const list: GrantIndexItem[] = [
      eochon('a', '[강원] 강릉시 2027년 청년어촌정착지원 사업 모집 공고', ['강원']),
      eochon('b', '[강원] 삼척시 2027년 청년어촌정착지원 사업 대상자 모집 공고', ['강원']),
      eochon('c', '[부산] 강서구 2027년 청년어촌정착지원 신청 공고', ['부산'], '강서구'),
      eochon('d', '2026년 다자녀 가정 이사비 지원', ['전국']),
      eochon('e', '[전남광주] 순천시 2027년 청년어촌정착지원사업 신청자 모집 공고', ['전남', '광주']),
      eochon('f', '[인천] 강화군 2027년 청년어촌정착 지원사업 신청 공고', ['인천']),
      eochon('g', '[제주] 2027년 청년어촌정착지원 사업 대상자 모집 공고', ['제주']),
      eochon('h', '[울산] 북구 2027년 청년어촌정착지원사업 신청 공고', ['울산'], '북구'),
    ];
    const rows = groupRows(list);
    const eochonRows = rows.filter((r) => r.group.length > 1);
    expect(eochonRows).toHaveLength(1);
    expect(eochonRows[0].group.map((g) => g.id)).toEqual(['a', 'b', 'c', 'e', 'f', 'g', 'h']);
    // 대표 카드는 정렬상 가장 먼저 오는 공고
    expect(eochonRows[0].item.id).toBe('a');
    // 다른 사업은 그대로 한 장씩
    expect(rows.find((r) => r.item.id === 'd')?.group).toHaveLength(1);
  });

  it('핵심 사업명이 같아도 4자 미만이면 묶지 않는다', () => {
    const rows = groupRows([
      item({ id: 'x1', title: '2027년 지원사업 공고' }),
      item({ id: 'x2', title: '2027년 지원 사업 모집 공고' }),
    ]);
    expect(rows).toHaveLength(2);
  });

  it('묶이지 않은 공고도 대표 1건짜리 줄로 남는다 (목록 순서 유지)', () => {
    const list = [item({ id: 'p1', title: '청년 월세 지원' }), item({ id: 'p2', title: '청년 교육 바우처' })];
    const rows = groupRows(list);
    expect(rows.map((r) => r.item.id)).toEqual(['p1', 'p2']);
    expect(rows.every((r) => r.group.length === 1)).toBe(true);
  });
});

describe('shouldGroup — 필터·검색 중에는 묶지 않는다', () => {
  it('기본 목록에서만 묶는다', () => {
    expect(shouldGroup(EMPTY_FILTER)).toBe(true);
    expect(shouldGroup({ ...EMPTY_FILTER, audiences: ['youth'] })).toBe(true);
    expect(shouldGroup({ ...EMPTY_FILTER, types: ['cash'], statuses: ['open'] })).toBe(true);
  });

  it('지역 필터나 검색어가 있으면 개별 표시', () => {
    expect(shouldGroup({ ...EMPTY_FILTER, regions: ['강원'] })).toBe(false);
    expect(shouldGroup({ ...EMPTY_FILTER, q: '청년어촌정착지원' })).toBe(false);
    expect(shouldGroup({ ...EMPTY_FILTER, q: '  ' })).toBe(true);
  });
});

describe('shortRegionLabel · metaLine (이슈 #38)', () => {
  it('시·도 + 시군구 하나만', () => {
    expect(shortRegionLabel({ regions: ['부산'], regionDetail: '부산광역시 서구' })).toBe('부산 서구');
    expect(shortRegionLabel({ regions: ['경기'], regionDetail: '포천시' })).toBe('경기 포천시');
    expect(shortRegionLabel({ regions: ['강원'], regionDetail: null })).toBe('강원');
    expect(shortRegionLabel({ regions: ['전국'], regionDetail: null })).toBe('전국');
    expect(shortenProvinces('강원특별자치도')).toBe('강원');
    expect(shortenProvinces('전북특별자치도')).toBe('전북');
  });
  it('전남·광주 통합은 기관명의 시·도를 따른다', () => {
    const it1 = { agency: '전남광주통합특별시 화순군', regions: ['광주', '전남'] as GrantIndexItem['regions'], regionDetail: '화순군' };
    expect(shortRegionLabel(it1)).toBe('전남 화순군');
    expect(metaLine(it1)).toBe('전남 화순군');
  });
  it('기관명과 같은 지역이면 반복하지 않고(시·도는 짧게), 다른 정보면 · 로 잇는다', () => {
    expect(metaLine({ agency: '강원특별자치도', regions: ['강원'], regionDetail: null })).toBe('강원');
    expect(metaLine({ agency: '부산광역시 서구청', regions: ['부산'], regionDetail: '서구' })).toBe('부산 서구청');
    expect(metaLine({ agency: '서울특별시 종로구', regions: ['서울'], regionDetail: '종로구' })).toBe('서울 종로구');
    expect(metaLine({ agency: '도봉구 청년창업센터', regions: ['서울'], regionDetail: null })).toBe('도봉구 청년창업센터 · 서울');
  });
});

describe('groupRegionSummary · orderGroupItems (이슈 #38)', () => {
  const TODAY = '2026-12-14';
  const open = { kind: 'fixed' as const, startDate: '2026-12-01', endDate: '2026-12-30' };
  const closed = { kind: 'fixed' as const, startDate: '2026-10-01', endDate: '2026-11-01' };
  const gw = (i: number, over: Partial<GrantIndexItem> = {}) =>
    item({ id: `g${i}`, regions: ['강원'], regionDetail: `시${i}군`, period: open, ...over });
  it('강원 11개 → 시군구까지 적은 대표 지역 + 외 10개 지역', () => {
    const group = Array.from({ length: 11 }, (_, i) => gw(i));
    const s = groupRegionSummary(group, TODAY);
    expect(s).toMatchObject({ label: '강원 시0군 외 10개 지역', validCount: 11, closedCount: 0, nationalCount: 0 });
  });
  it('마감됨·전국은 지역 수에서 제외하고 따로 센다, 항목은 지우지 않는다', () => {
    const group = [
      ...Array.from({ length: 11 }, (_, i) => gw(i)),
      gw(98, { period: closed }),
      gw(99, { regions: ['전국'], regionDetail: null, period: { kind: 'unknown', startDate: null, endDate: null } }),
    ];
    const s = groupRegionSummary(group, TODAY);
    expect(s.label).toBe('강원 시0군 외 10개 지역 · 마감 1건 · 전국 별도 1건');
    expect(s).toMatchObject({ validCount: 11, closedCount: 1, nationalCount: 1 });
    const ordered = orderGroupItems(group, TODAY);
    expect(ordered).toHaveLength(13);
    expect(ordered.slice(-2).map((o) => o.kind)).toEqual(['national', 'closed']);
  });
  it('같은 지역 표기 중복(부산=부산 부산시=부산광역시)은 하나로 센다', () => {
    const group = [
      item({ id: 'a', regions: ['부산'], regionDetail: '서구', period: open }),
      item({ id: 'b', regions: ['부산'], regionDetail: '부산광역시 서구', period: open }),
      item({ id: 'c', regions: ['부산'], regionDetail: null, title: '[부산] 서구 청년 월세 지원', period: open }),
      item({ id: 'd', regions: ['부산'], regionDetail: '해운대구', period: open }),
    ];
    const s = groupRegionSummary(group, TODAY);
    expect(s).toMatchObject({ label: '부산 서구 외 1개 지역', validCount: 2 });
    expect(orderGroupItems(group, TODAY).map((o) => o.item.id)).toEqual(['a', 'd']);
  });
  it('regionDetail 이 없으면 제목의 시·군·구로 지역을 구분하고, 확정 못 하면 세지 않는다', () => {
    const group = [
      item({ id: 'a', regions: ['강원'], regionDetail: null, title: '[강원] 강릉시 청년 지원', period: open }),
      item({ id: 'b', regions: ['강원'], regionDetail: null, title: '[강원] 삼척시 청년 지원', period: open }),
      item({ id: 'c', regions: [], regionDetail: null, title: '청년 지원', period: open }),
    ];
    expect(groupRegionSummary(group, TODAY)).toMatchObject({ label: '강원 강릉시 외 1개 지역', validCount: 2 });
  });
  it('펼침 버튼 문구: 신청 가능 N개 지역 · 마감 M건 · 전국 별도 확인 K건', () => {
    expect(groupToggleLabel({ validCount: 3, closedCount: 0, nationalCount: 0 })).toBe('신청 가능 3개 지역');
    expect(groupToggleLabel({ validCount: 3, closedCount: 2, nationalCount: 0 })).toBe('신청 가능 3개 지역 · 마감 2건');
    expect(groupToggleLabel({ validCount: 3, closedCount: 2, nationalCount: 1 })).toBe(
      '신청 가능 3개 지역 · 마감 2건 · 전국 별도 확인 1건',
    );
  });
  it('묶음 meta: 기관명이 대표 지역을 말하면 기관명을 반복하지 않는다', () => {
    const a = item({ id: 'a', agency: '부산광역시 서구청', regions: ['부산'], regionDetail: '서구', period: open });
    const b = item({ id: 'b', agency: '부산광역시 해운대구청', regions: ['부산'], regionDetail: '해운대구', period: open });
    expect(groupMetaLine(a, [a, b], TODAY)).toBe('부산 서구 외 1개 지역');
    const c = item({ id: 'c', agency: '부산시', regions: ['부산'], regionDetail: '남구', period: open });
    const d = item({ id: 'd', agency: '부산시', regions: ['부산'], regionDetail: '북구', period: open });
    expect(groupMetaLine(c, [c, d], TODAY)).toBe('부산시 · 부산 남구 외 1개 지역');
  });
  it('카드: 전국 (별도 확인) 표기 + meta 요약 + 마감됨 하단', () => {
    const group = [gw(1), gw(2), gw(3, { id: 'nat', regions: ['전국'], regionDetail: null }), gw(4, { id: 'old', period: closed })];
    const html = renderCardHtml(group[0], TODAY, group);
    expect(html).toContain('강원 시1군 외 1개 지역');
    expect(html).toContain('신청 가능 2개 지역 · 마감 1건 · 전국 별도 확인 1건</summary>');
    expect(html).toContain('전국 (별도 확인)');
    expect(html.indexOf('/grants/old')).toBeGreaterThan(html.indexOf('/grants/nat'));
    expect(html).toContain('grant-card__group-item--closed');
  });
});
