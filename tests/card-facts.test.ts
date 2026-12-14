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

  it('금액이 없으면 지원 유형 라벨로 혜택을 보여 준다', () => {
    const html = renderCardHtml({ ...base, benefitTypes: ['cash', 'housing'] }, TODAY);
    expect(html).toContain('현금·환급·주거');
    expect(html).not.toContain('fact__v--amount');
  });

  it('금액이 있으면 금액을 앞세우고 유형은 보조로 붙인다', () => {
    const html = renderCardHtml({ ...base, amountText: '월 최대 20만원', benefitTypes: ['cash'] }, TODAY);
    expect(html).toContain('fact__v fact__v--amount">월 최대 20만원');
    expect(html).toContain('fact__sub">현금·환급');
  });

  it('금액·유형이 모두 없으면 수치를 만들지 않고 원문 확인 안내', () => {
    const html = renderCardHtml({ ...base, amountText: null, benefitTypes: [] }, TODAY);
    expect(html).toContain('공고 원문 확인');
    expect(html).not.toContain('fact__v--amount');
  });

  it('대상이 여러 개면 두 개까지 보이고 나머지는 외 N 으로 줄인다', () => {
    const html = renderCardHtml({ ...base, audiences: ['youth', 'parent', 'worker'] }, TODAY);
    expect(html).toContain('청년·육아·학부모 외 1');
  });

  it('대상 정보가 없는 공고는 대상 확인 필요로 표시한다', () => {
    const html = renderCardHtml({ ...base, audiences: [] }, TODAY);
    expect(html).toContain('대상 확인 필요');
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
