import { describe, expect, it } from 'vitest';
import { renderCardHtml } from '../src/lib/card-html';
import type { GrantIndexItem } from '../src/lib/filter';

const TODAY = '2026-12-14';

const base: GrantIndexItem = {
  id: 'gov24-1',
  title: '청년 월세 지원',
  agency: '○○시',
  audiences: ['youth'],
  regions: ['전국'],
  regionDetail: null,
  benefitTypes: ['cash'],
  headline: '월세를 지원합니다',
  amountText: null,
  period: { kind: 'fixed', startDate: '2026-12-01', endDate: '2026-12-20' },
};

describe('카드 한눈 요약 (혜택·대상·마감)', () => {
  it('마감 배지는 D-Day 를, 그 옆에 마감 날짜를 보여 준다', () => {
    const html = renderCardHtml(base, TODAY);
    expect(html).toContain('마감임박 D-6');
    expect(html).toContain('12.20 마감');
  });

  it('상시 공고는 상시로 표기하고 날짜를 지어내지 않는다', () => {
    const html = renderCardHtml({ ...base, period: { kind: 'always', startDate: null, endDate: null } }, TODAY);
    expect(html).toContain('>상시<');
    expect(html).not.toContain('grant-card__enddate');
  });

  it('금액이 없으면 유형 라벨과 함께 금액은 공고에서 확인을 분명히 적는다', () => {
    const html = renderCardHtml({ ...base, benefitTypes: ['cash', 'housing'] }, TODAY);
    expect(html).toContain('금액은 공고에서 확인');
    expect(html).toContain('fact__sub">현금·환급·주거');
    expect(html).not.toContain('fact__v--amount');
  });

  it('금액이 있으면 금액을 앞세우고 유형은 보조로 붙인다', () => {
    const html = renderCardHtml({ ...base, amountText: '월 최대 20만원', benefitTypes: ['cash'] }, TODAY);
    expect(html).toContain('fact__v fact__v--amount">월 최대 20만원');
    expect(html).toContain('fact__sub">현금·환급');
  });

  it('금액·유형이 모두 없어도 수치를 만들지 않고 금액은 공고에서 확인으로 안내한다', () => {
    const html = renderCardHtml({ ...base, amountText: null, benefitTypes: [] }, TODAY);
    expect(html).toContain('금액은 공고에서 확인');
    expect(html).not.toContain('fact__v--amount');
    expect(html).not.toMatch(/\d+\s*만원/);
  });

  it('원천 금액이 없고 요약에서 뽑은 금액이 있으면 요약 기준임을 밝혀 보여 준다', () => {
    const html = renderCardHtml({ ...base, amountText: null, amountHint: '월 110만원', benefitTypes: [] }, TODAY);
    expect(html).toContain('fact__v fact__v--amount">월 110만원');
    expect(html).toContain('요약 기준');
    expect(html).not.toContain('금액은 공고에서 확인');
  });

  it('원천 금액이 있으면 보조 추출값보다 원천 금액을 쓴다', () => {
    const html = renderCardHtml({ ...base, amountText: '최대 300만원', amountHint: '월 110만원' }, TODAY);
    expect(html).toContain('최대 300만원');
    expect(html).not.toContain('월 110만원');
    expect(html).not.toContain('요약 기준');
  });

  it('대상이 여러 개면 두 개까지 보이고 나머지는 외 N 으로 줄인다', () => {
    // 제목에 대상 키워드가 없어야 저장된 audiences 가 그대로 쓰인다 (제목 우선 규칙, 이슈 #38)
    const html = renderCardHtml({ ...base, title: '생활 지원', audiences: ['youth', 'parent', 'worker'] }, TODAY);
    expect(html).toContain('청년·육아·학부모 외 1');
  });

  it('대상 정보가 없는 공고는 자격 조건 확인 필요으로 표시한다', () => {
    const html = renderCardHtml({ ...base, title: '생활 지원', audiences: [] }, TODAY);
    expect(html).toContain('자격 조건 확인 필요');
  });

  it('마감 배지는 클라이언트 재계산용 data 속성을 그대로 유지한다', () => {
    const html = renderCardHtml(base, TODAY);
    expect(html).toContain('data-status');
    expect(html).toContain('data-end="2026-12-20"');
  });

  it('마감된 공고에는 마감 날짜 보조 문구를 붙이지 않는다', () => {
    const html = renderCardHtml({ ...base, period: { kind: 'fixed', startDate: '2026-10-01', endDate: '2026-11-01' } }, TODAY);
    expect(html).toContain('마감됨');
    expect(html).not.toContain('grant-card__enddate');
  });

  it('금액 텍스트는 HTML 이스케이프된다', () => {
    const html = renderCardHtml({ ...base, amountText: '<b>10만원</b>' }, TODAY);
    expect(html).not.toContain('<b>10만원</b>');
    expect(html).toContain('&lt;b&gt;10만원&lt;/b&gt;');
  });
});

describe('카드 지역 묶기 배지', () => {
  const a: GrantIndexItem = {
    ...base,
    id: 'bizinfo-1',
    title: '[강원] 강릉시 2027년 청년어촌정착지원 사업 모집 공고',
    agency: '강원특별자치도',
    regions: ['강원'],
    regionDetail: null,
  };
  const b: GrantIndexItem = {
    ...a,
    id: 'bizinfo-2',
    title: '[부산] 강서구 2027년 청년어촌정착지원 신청 공고',
    regions: ['부산'],
    regionDetail: '강서구',
  };

  it('묶인 공고가 2건 이상이면 📍 N개 지역 접이식 목록을 붙인다', () => {
    const html = renderCardHtml(a, TODAY, [a, b]);
    expect(html).toContain('grant-card__group');
    expect(html).toContain('개 지역</summary>');
    expect(html).toContain('> 신청 가능 2개 지역</summary>');
    expect(html).toContain('href="/grants/bizinfo-2"');
    expect(html).toContain('부산 강서구');
  });

  it('대표 카드는 그대로 한 장이고, 자기 자신도 목록에 들어간다', () => {
    const html = renderCardHtml(a, TODAY, [a, b]);
    expect(html).toContain('data-grant-id="bizinfo-1"');
    expect(html).toContain('href="/grants/bizinfo-1"');
  });

  it('혼자면 배지를 만들지 않는다', () => {
    expect(renderCardHtml(a, TODAY, [a])).not.toContain('grant-card__group');
    expect(renderCardHtml(a, TODAY)).not.toContain('grant-card__group');
  });

  it('묶인 공고의 지역 표기도 이스케이프된다', () => {
    const html = renderCardHtml(a, TODAY, [a, { ...b, agency: '<i>x</i>' }]);
    expect(html).not.toContain('<i>x</i>');
  });

  it('상세 지역이 비어 있어도 제목의 시·군·구로 구분해 보여 준다', () => {
    const gangneung = { ...a, id: 'g1', title: '[강원] 강릉시 2027년 청년어촌정착지원 사업 모집 공고', regionDetail: null };
    const samcheok = { ...a, id: 'g2', title: '[강원] 삼척시 2027년 청년어촌정착지원 사업 대상자 모집 공고', regionDetail: null };
    const html = renderCardHtml(gangneung, TODAY, [gangneung, samcheok]);
    expect(html).toContain('강원 강릉시');
    expect(html).toContain('강원 삼척시');
  });

  it('지역이 많으면 12개까지 보여 주고 나머지는 외 N개 지역으로 적는다', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({
      ...a,
      id: `m${i}`,
      title: `[강원] ${['춘천시', '원주시', '강릉시', '동해시', '태백시', '속초시', '삼척시', '홍천군', '횡성군', '영월군', '평창군', '정선군', '철원군', '화천군', '양구군', '인제군', '고성군', '양양군', '북구', '남구'][i]} 2027년 청년어촌정착지원 사업 모집 공고`,
    }));
    const html = renderCardHtml(many[0], TODAY, many);
    expect(html).toContain('> 신청 가능 20개 지역</summary>');
    expect(html).toContain('강원 춘천시 외 19개 지역');
    expect(html).toContain('외 8개 지역');
  });
});
