import { describe, expect, it } from 'vitest';
import { buildLlmsFullTxt, buildLlmsTxt, type LlmsInput, type LlmsRefund } from '../src/lib/llms';
import type { Grant } from '../src/lib/schema';

const TODAY = '2026-11-30';
const SITE = 'https://example.test';

function grant(over: Partial<Grant> = {}): Grant {
  return {
    id: 'gov24-1',
    source: 'gov24',
    sourceId: '1',
    sourceUrl: 'https://example.com/1',
    applyUrl: null,
    title: '청년 월세 지원',
    agency: '국토부',
    groupKey: 'g1',
    seriesKey: null,
    audiences: ['youth'],
    regions: ['전국'],
    regionDetail: null,
    benefitTypes: ['cash'],
    benefit: { headline: '월세 지원', amountText: null, amountMax: null },
    period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-12-31', rawText: '' },
    summary3: ['a', 'b', 'c'],
    eligibility: [],
    exclusions: [],
    documents: [],
    howToApply: [],
    faq: [],
    ai: { generated: true, provider: null, generatedAt: null, grounded: true },
    sourceHash: 'h',
    enrichedHash: null,
    firstSeenAt: '2026-11-01',
    lastSeenAt: TODAY,
    missCount: 0,
    verifiedAt: TODAY,
    lifecycle: 'active',
    isSample: false,
    indexable: true,
    ...over,
  };
}

function refund(slug: string, over: Partial<LlmsRefund['data']> = {}, body = ''): LlmsRefund {
  return {
    slug,
    body,
    data: {
      title: `환급 ${slug}`,
      summary: `요약 ${slug}`,
      agency: '국세청',
      officialUrl: 'https://example.com/r',
      officialName: '공식',
      howTo: ['하나', '둘'],
      eligibility: '누구나',
      cautions: '주의',
      reviewStatus: 'verified',
      updatedAt: '2026-11-01',
      order: 1,
      ...over,
    },
  };
}

function input(over: Partial<LlmsInput> = {}): LlmsInput {
  return { siteUrl: SITE + '/', today: TODAY, preview: false, refunds: [], grants: [], ...over };
}

describe('llms.txt', () => {
  it('MCP 엔드포인트와 4개 도구, verified 환급금 slug 를 안내한다', () => {
    const inp = input({ refunds: [refund('a'), refund('d', { reviewStatus: 'draft' })] });
    for (const out of [buildLlmsTxt(inp), buildLlmsFullTxt(inp)]) {
      expect(out).toContain('## AI 에이전트용 API (MCP)');
      expect(out).toContain(`${SITE}/mcp`);
      for (const tool of ['search_benefits', 'get_grant_detail', 'get_refund_detail', 'list_urgent_deadlines']) expect(out).toContain(tool);
      expect(out).toContain('(slug: a)');
    }
    expect(buildLlmsTxt({ ...inp, preview: true })).not.toContain('/mcp');
  });

  it('대표 공고는 곧 마감(D-2 이내)인 공고를 빼고 절대 날짜로 표시한다', () => {
    const out = buildLlmsTxt(
      input({
        grants: [
          grant({ id: 'gov24-today', title: '오늘마감공고', period: { kind: 'fixed', startDate: null, endDate: TODAY, rawText: '' } }),
          grant({ id: 'gov24-d2', title: '이틀남은공고', period: { kind: 'fixed', startDate: null, endDate: '2026-12-02', rawText: '' } }),
          grant({ id: 'gov24-d3', title: '사흘남은공고', period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-12-03', rawText: '' } }),
          grant({ id: 'gov24-always', title: '상시공고', period: { kind: 'always', startDate: null, endDate: null, rawText: '' } }),
        ],
      }),
    );
    expect(out).not.toContain('오늘마감공고');
    expect(out).not.toContain('이틀남은공고');
    expect(out).toContain('사흘남은공고](https://example.test/grants/gov24-d3) — 국토부 · 2026.11.01 ~ 2026.12.03');
    expect(out).toContain('상시공고');
    expect(out).not.toMatch(/D-\d|오늘 마감/);
    // 건수에는 곧 마감 공고도 포함된다 (대표 링크에서만 제외)
    expect(out).toContain('접수 가능·예정 공고 4건');
  });

  it('지역·대상 허브와 생활·환급 가이드 섹션을 넣고, 없으면 생략한다', () => {
    const base = input();
    expect(buildLlmsTxt(base)).not.toContain('## 지역·대상별 찾기');
    expect(buildLlmsTxt(base)).not.toContain('## 생활·환급 가이드');

    const out = buildLlmsTxt(
      input({
        hubs: [
          { label: '지역별 지원금', path: '/regions' },
          { label: '서울특별시 지원금', path: '/regions/seoul' },
        ],
        guides: [
          { slug: 'card-points-cashout-guide', data: { title: '카드포인트 현금화', description: '카드사 포인트를 계좌로 받는 방법입니다.', category: '세금·환급' } },
        ],
      }),
    );
    expect(out).toContain('## 지역·대상별 찾기');
    expect(out).toContain(`[서울특별시 지원금](${SITE}/regions/seoul)`);
    expect(out).toContain('## 생활·환급 가이드 (1편)');
    expect(out).toContain(`[카드포인트 현금화](${SITE}/guides/card-points-cashout-guide): 카드사 포인트를 계좌로 받는 방법입니다.`);
  });

  it('draft 환급금은 제외하고 verified 는 order 순서로 포함한다', () => {
    const out = buildLlmsTxt(
      input({
        refunds: [refund('b', { order: 2 }), refund('d', { reviewStatus: 'draft', order: 0 }), refund('a', { order: 1 })],
      }),
    );
    expect(out).not.toContain('환급 d');
    expect(out.indexOf('환급 a')).toBeGreaterThan(-1);
    expect(out.indexOf('환급 a')).toBeLessThan(out.indexOf('환급 b'));
    expect(out).toContain(`(${SITE}/refunds/a)`);
  });

  it('noindex·removed·sample·마감 공고는 제외하고 색인 대상 공고는 링크한다', () => {
    const out = buildLlmsTxt(
      input({
        grants: [
          grant({ id: 'ok-1', title: '정상공고' }),
          grant({ id: 'ni-1', title: '비색인공고', indexable: false }),
          grant({ id: 'rm-1', title: '삭제공고', lifecycle: 'removed' }),
          grant({ id: 'sm-1', title: '샘플공고', isSample: true }),
          grant({
            id: 'cl-1',
            title: '마감공고',
            period: { kind: 'fixed', startDate: '2026-01-01', endDate: '2026-02-01', rawText: '' },
          }),
        ],
      }),
    );
    expect(out).toContain(`[정상공고](${SITE}/grants/ok-1)`);
    for (const t of ['비색인공고', '삭제공고', '샘플공고', '마감공고']) expect(out).not.toContain(t);
  });

  it('카테고리 건수는 비색인 공고도 세지만 대표 링크에는 넣지 않는다', () => {
    const out = buildLlmsTxt(
      input({
        grants: [
          grant({ id: 'a', title: '색인A' }),
          grant({ id: 'b', title: '비색인B', indexable: false }),
          grant({ id: 'c', title: '창업C', audiences: ['founder'], benefitTypes: ['startup'] }),
        ],
      }),
    );
    expect(out).toContain(`[청년](${SITE}/?a=youth): 접수 가능·예정 공고 2건`);
    expect(out).toContain(`[예비창업자](${SITE}/?a=founder): 접수 가능·예정 공고 1건`);
    expect(out).toContain(`[창업·사업화](${SITE}/?t=startup): 접수 가능·예정 공고 1건`);
    expect(out).toContain('색인A');
    expect(out).not.toContain('비색인B');
  });

  it('링크 텍스트의 대괄호를 이스케이프한다', () => {
    const out = buildLlmsTxt(input({ grants: [grant({ title: '[경기] 청년 지원' })] }));
    expect(out).toContain(`[\\[경기\\] 청년 지원](${SITE}/grants/gov24-1)`);
  });

  it('preview 면 데이터를 전혀 내보내지 않는다', () => {
    const i = input({ preview: true, refunds: [refund('a')], grants: [grant({ title: '정상공고' })] });
    for (const out of [buildLlmsTxt(i), buildLlmsFullTxt(i)]) {
      expect(out).not.toContain('환급 a');
      expect(out).not.toContain('정상공고');
      expect(out).toContain('미리보기');
    }
  });
});

describe('llms-full.txt', () => {
  it('amountText 는 원문 그대로, null 이면 금액 항목이 없다', () => {
    const out = buildLlmsFullTxt(
      input({
        grants: [
          grant({ id: 'a', title: '금액있음', benefit: { headline: '', amountText: '월 최대 20만원', amountMax: 200000 } }),
          grant({ id: 'b', title: '금액없음' }),
        ],
      }),
    );
    const lineA = out.split('\n').find((l) => l.includes('금액있음'))!;
    const lineB = out.split('\n').find((l) => l.includes('금액없음'))!;
    expect(lineA).toContain('금액: 월 최대 20만원');
    expect(lineB).not.toContain('금액:');
    expect(lineA).toContain('2026.11.01 ~ 2026.12.31');
  });

  it('환급금 전문과 공고 건수를 포함하고 draft 는 제외한다', () => {
    const out = buildLlmsFullTxt(
      input({
        refunds: [refund('a', {}, '  본문입니다  '), refund('d', { reviewStatus: 'draft' })],
        grants: [grant()],
      }),
    );
    expect(out).toContain('### 환급 a');
    expect(out).toContain('1. 하나');
    expect(out).toContain('본문입니다');
    expect(out).not.toContain('환급 d');
    expect(out).toContain('AI 요약 완료 공고, 1건');
  });
});
