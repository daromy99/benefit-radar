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
  it('기초생활보장 수급자·저소득층·북한이탈주민·학교 밖 청소년은 표현 그대로', () => {
    expect(displayAudiences({ title: '기초생활보장 수급자 생계 지원', audiences: [] })).toEqual(['기초생활보장 수급자']);
    expect(displayAudiences({ title: '난방비 지원', headline: '저소득층 가구에 지원', audiences: [] })).toEqual(['저소득층']);
    expect(displayAudiences({ title: '정착 안내', headline: '북한이탈주민 정착금', audiences: [] })).toEqual(['북한이탈주민']);
    expect(displayAudiences({ title: '학교 밖 청소년 지원', audiences: ['youth'] })).toEqual(['학교 밖 청소년']);
  });
  it('제목에서 대상을 못 읽으면 헤드라인에서 읽는다', () => {
    expect(displayAudiences({ title: '생활안정 지원', headline: '어르신 대상 지원', audiences: [] })).toEqual(['시니어']);
  });
  it('대상 정보 없음 → 빈 목록, 카드는 자격 조건 확인 필요을 muted 로 표시', () => {
    expect(displayAudiences({ title: '생활안정 지원', audiences: [] })).toEqual([]);
    const html = renderCardHtml(item({ title: '생활안정 지원', audiences: [] }), '2026-12-14');
    expect(html).toContain('fact__v fact__v--muted">자격 조건 확인 필요');
  });
});
