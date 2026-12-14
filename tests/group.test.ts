import { describe, expect, it } from 'vitest';
import { EMPTY_FILTER } from '../src/lib/filter';
import { coreBusinessTitle, groupRows, localityOf, shouldGroup } from '../src/lib/group';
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
