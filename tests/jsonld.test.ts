import { describe, expect, it } from 'vitest';
import { breadcrumbLd, faqLd, grantLd, refundFaq, refundLd, refundsItemListLd } from '../src/lib/jsonld';
import type { Grant, Refund } from '../src/lib/schema';

function grant(over: Partial<Grant> = {}): Grant {
  return {
    id: 'gov24-1',
    source: 'gov24',
    sourceId: '1',
    sourceUrl: 'https://example.com/src',
    applyUrl: 'https://example.com/apply',
    title: '청년 월세 지원',
    agency: '○○시',
    groupKey: 'g',
    seriesKey: null,
    audiences: ['youth', 'worker'],
    regions: ['전국'],
    regionDetail: null,
    benefitTypes: ['cash', 'housing'],
    benefit: { headline: '월세를 지원합니다', amountText: '월 20만원', amountMax: 200000 },
    period: { kind: 'always', startDate: null, endDate: null },
    summary3: ['a', 'b', 'c'],
    eligibility: [],
    exclusions: [],
    documents: [],
    howToApply: [],
    faq: [],
    ai: { generated: false, provider: null, generatedAt: null, grounded: false },
    sourceHash: 'h',
    enrichedHash: null,
    firstSeenAt: '2026-01-01',
    lastSeenAt: '2026-01-02',
    missCount: 0,
    verifiedAt: '2026-01-02',
    lifecycle: 'active',
    isSample: false,
    indexable: true,
    ...over,
  } as Grant;
}

function refund(over: Partial<Refund> = {}): Refund {
  return {
    title: '국세 환급금',
    summary: '국세 환급금을 조회합니다',
    agency: '국세청',
    officialUrl: 'https://example.com/tax',
    officialName: '홈택스',
    howTo: ['로그인', '조회'],
    eligibility: '세금을 더 낸 사람',
    cautions: '사칭 문자 주의',
    reviewStatus: 'verified',
    updatedAt: '2026-11-01',
    order: 1,
    ...over,
  };
}

describe('jsonld', () => {
  it('breadcrumbLd: positions and absolute URLs', () => {
    const ld = breadcrumbLd([{ name: '홈', path: '/' }, { name: 'a', path: '/a' }, { name: 'b', path: '/a/b' }]);
    const els = ld.itemListElement as Array<{ position: number; item: string }>;
    expect(els.map((e) => e.position)).toEqual([1, 2, 3]);
    for (const e of els) expect(e.item.startsWith('http')).toBe(true);
  });

  it('faqLd: empty -> null', () => {
    expect(faqLd([])).toBeNull();
  });

  it('refundFaq: answers are source text', () => {
    const r = refund();
    const f = refundFaq(r);
    expect(f[0].a).toBe(r.eligibility);
    expect(f[1].a).toBe('1. 로그인 2. 조회');
    expect(f[2].a).toBe(r.cautions);
  });

  it('refundLd: verified has GovernmentService, draft has none', () => {
    const r = refund();
    const about = refundLd(r, '/refunds/x').about as any;
    expect(about['@type']).toBe('GovernmentService');
    expect(about.availableChannel.serviceUrl).toBe(r.officialUrl);
    expect(about.areaServed).toEqual({ '@type': 'Country', name: '대한민국' });
    expect(refundLd(refund({ reviewStatus: 'draft' }), '/refunds/x').about).toBeUndefined();
  });

  it('grantLd: areaServed, serviceUrl, labels, isBasedOn', () => {
    const g = grant();
    const ld = grantLd(g, '/grants/gov24-1') as any;
    expect(ld.about.areaServed['@type']).toBe('Country');
    expect(ld.about.availableChannel.serviceUrl).toBe(g.applyUrl);
    expect(ld.about.audience.audienceType.length).toBeGreaterThan(0);
    expect(ld.about.serviceType.length).toBeGreaterThan(0);
    expect(ld.isBasedOn).toBe(g.sourceUrl);

    const regional = grantLd(grant({ regions: ['서울', '경기'], applyUrl: null }), '/grants/x') as any;
    expect(regional.about.areaServed).toEqual([
      { '@type': 'AdministrativeArea', name: '서울' },
      { '@type': 'AdministrativeArea', name: '경기' },
    ]);
    expect(regional.about.availableChannel.serviceUrl).toBe('https://example.com/src');
  });

  it('깨진 headline 이면 구조화 데이터 설명도 summary3 첫 문장으로 대체한다', () => {
    const ld = grantLd(grant({ benefit: { headline: '○ 지원내용', amountText: null, amountMax: null }, summary3: ['실제 요약 첫 문장', '둘', '셋'] }), '/grants/x') as any;
    expect(ld.about.description).toBe('실제 요약 첫 문장');
  });

  it('no invented numeric/monetary keys', () => {
    const s = JSON.stringify([grantLd(grant(), '/g'), refundLd(refund(), '/r')]);
    for (const k of ['offers', 'price', 'amount', 'amountMax']) expect(s).not.toContain(`"${k}"`);
  });

  it('refundsItemListLd: verified only, null when none', () => {
    const items = [
      { slug: 'a', data: refund({ title: 'A' }) },
      { slug: 'b', data: refund({ title: 'B', reviewStatus: 'draft' }) },
      { slug: 'c', data: refund({ title: 'C' }) },
    ];
    const els = (refundsItemListLd(items) as any).itemListElement;
    expect(els.map((e: any) => [e.position, e.name])).toEqual([[1, 'A'], [2, 'C']]);
    expect(els[0].url.startsWith('http')).toBe(true);
    expect(refundsItemListLd([items[1]])).toBeNull();
  });
});
