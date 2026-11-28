import { describe, expect, it } from 'vitest';
import { renderCardHtml } from '../src/lib/card-html';
import type { GrantIndexItem } from '../src/lib/filter';

const base: GrantIndexItem = {
  id: 'gov24-1', title: '만 70세 어르신 생일축하금', agency: '○○시', audiences: ['senior'], regions: ['전국'],
  regionDetail: null, benefitTypes: ['cash'], headline: '생일에 자동 지급', amountText: null,
  period: { kind: 'always', startDate: null, endDate: null },
};

describe('카드: 신청 불필요 원문 노출', () => {
  it('noApply 이면 배지 문구와 원문 기한이 그대로 보인다', () => {
    const html = renderCardHtml({ ...base, period: { ...base.period, noApply: true }, periodNote: '신청불필요/생일 도래 시 자동 지급' }, '2026-11-29');
    expect(html).toContain('상시 · 신청 불필요');
    expect(html).toContain('data-noapply="1"');
    expect(html).toContain('공고 원문 기한: “신청불필요/생일 도래 시 자동 지급”');
  });
  it('원문은 HTML 이스케이프된다', () => {
    const html = renderCardHtml({ ...base, period: { ...base.period, noApply: true }, periodNote: '<b>신청불필요</b>' }, '2026-11-29');
    expect(html).not.toContain('<b>신청불필요</b>');
  });
  it('일반 상시 공고는 변화 없음', () => {
    const html = renderCardHtml(base, '2026-11-29');
    expect(html).not.toContain('period-note');
    expect(html).not.toContain('data-noapply');
  });
});
