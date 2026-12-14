import { describe, expect, it } from 'vitest';
import { displayAudiences, refineAudiences } from '../src/lib/audience';
import { renderCardHtml } from '../src/lib/card-html';
import { item } from './helpers';

describe('refineAudiences (제목 우선)', () => {
  it('제목에 청년만 있으면 본문 키워드로 붙은 소상공인·사업자는 뺀다', () => {
    expect(refineAudiences({ title: '서구 청년 자격증 응시료 지원', audiences: ['youth', 'business'] })).toEqual(['youth']);
  });
  it('제목에 둘 다 있으면 둘 다 유지', () => {
    expect(refineAudiences({ title: '청년 소상공인 창업지원', audiences: ['youth'] }).sort()).toEqual(['business', 'youth']);
  });
  it('청소년 → youth', () => {
    expect(refineAudiences({ title: '학교 밖 청소년 지원', audiences: [] })).toEqual(['youth']);
  });
  it('제목으로 못 뽑으면 저장된 audiences 유지', () => {
    expect(refineAudiences({ title: '생활안정 지원', audiences: ['senior'] })).toEqual(['senior']);
  });
});

describe('displayAudiences', () => {
  it('신입생 → parent, 표시 라벨 육아·학부모(신입생)', () => {
    const t = { title: '신입생 대상 교복 지원', audiences: ['youth' as const] };
    expect(refineAudiences(t)).toEqual(['parent']);
    expect(displayAudiences(t)).toEqual(['육아·학부모(신입생)']);
  });
  it('대상 정보 없음 → 빈 목록, 카드는 대상 공고 확인을 muted 로 표시', () => {
    expect(displayAudiences({ title: '생활안정 지원', audiences: [] })).toEqual([]);
    const html = renderCardHtml(item({ title: '생활안정 지원', audiences: [] }), '2026-12-14');
    expect(html).toContain('fact__v fact__v--muted">대상 공고 확인');
  });
});
