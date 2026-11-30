import { AUDIENCES, BENEFIT_TYPES, REGIONS } from '../src/lib/constants';
import type { Audience, BenefitType, Region } from '../src/lib/constants';
import type { Grant, Refund } from '../src/lib/schema';
import { addDays } from '../src/lib/date';
import { buildMcpIndex } from '../src/lib/mcp/build-index';
import { createStore } from '../src/lib/mcp/store';
import type { FetchAsset } from '../src/lib/mcp/store';

export const TODAY = '2026-11-30';

export function makeGrant(over: Partial<Grant> & { id: string }): Grant {
  return {
    source: 'gov24',
    sourceId: over.id,
    sourceUrl: `https://example.com/src/${over.id}`,
    applyUrl: null,
    title: `공고 ${over.id}`,
    agency: '테스트기관',
    groupKey: over.id,
    seriesKey: null,
    audiences: [],
    regions: ['전국'],
    regionDetail: null,
    benefitTypes: [],
    benefit: { headline: '지원 내용', amountText: null, amountMax: null },
    period: { kind: 'always', startDate: null, endDate: null, rawText: '상시' },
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
    lastSeenAt: TODAY,
    missCount: 0,
    verifiedAt: TODAY,
    lifecycle: 'active',
    isSample: false,
    indexable: true,
    ...over,
  };
}

export function makeRefund(over: Partial<Refund> = {}): Refund {
  return {
    title: '환급금',
    summary: '요약',
    agency: '기관',
    officialUrl: 'https://example.com/refund',
    officialName: '공식 조회',
    howTo: ['1단계', '2단계'],
    eligibility: '대상',
    cautions: '사칭 주의',
    reviewStatus: 'verified',
    updatedAt: TODAY,
    order: 1,
    ...over,
  };
}

/** 결정적 의사 난수 (mulberry32). */
export function rng(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = ['청년', '월세', '창업', '융자', '농업', '바우처', '교육', '육아', '주거', '대출', '소상공인', '임대', '장학', '돌봄', '디지털'];
const AGENCIES = ['서울시', '경기도', '중소벤처기업부', '세종시', '제주도', '고용노동부'];

/** 날짜·지역·대상이 섞인 합성 공고 N건 (닫힌 공고·removed 포함). */
export function syntheticGrants(count: number, seed = 7): Grant[] {
  const r = rng(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)];
  const subset = <T,>(xs: readonly T[], max: number): T[] => {
    const n = Math.floor(r() * (max + 1));
    const out: T[] = [];
    for (let i = 0; i < n; i++) {
      const v = pick(xs);
      if (!out.includes(v)) out.push(v);
    }
    return out;
  };
  const grants: Grant[] = [];
  for (let i = 0; i < count; i++) {
    const kindRoll = r();
    let period: Grant['period'];
    if (kindRoll < 0.55) {
      const s = Math.floor(r() * 40) - 25;
      const e = s + Math.floor(r() * 45);
      const noStart = r() < 0.2;
      period = {
        kind: 'fixed',
        startDate: noStart ? null : addDays(TODAY, s),
        endDate: addDays(TODAY, e - 5),
        rawText: '기간 원문',
      };
    } else if (kindRoll < 0.7) period = { kind: 'always', startDate: null, endDate: null, rawText: '상시' };
    else if (kindRoll < 0.8) period = { kind: 'budget', startDate: null, endDate: null, rawText: '예산 소진 시' };
    else if (kindRoll < 0.9) period = { kind: 'unknown', startDate: null, endDate: null, rawText: '' };
    else period = { kind: 'always', startDate: null, endDate: null, rawText: '자동 적용', noApply: true };
    const regions: Region[] = r() < 0.35 ? ['전국'] : ([pick(REGIONS.slice(1)), ...(r() < 0.2 ? [pick(REGIONS)] : [])] as Region[]);
    grants.push(
      makeGrant({
        id: `g-${String(i).padStart(3, '0')}`,
        title: `${pick(WORDS)} ${pick(WORDS)} 지원 ${i % 7}`,
        agency: pick(AGENCIES),
        audiences: subset<Audience>(AUDIENCES, 2),
        benefitTypes: subset<BenefitType>(BENEFIT_TYPES, 2),
        regions: [...new Set(regions)],
        regionDetail: r() < 0.3 ? '일부 구' : null,
        benefit: { headline: `${pick(WORDS)} 비용을 지원합니다`, amountText: r() < 0.5 ? '최대 100만원' : null, amountMax: null },
        period,
        lifecycle: r() < 0.06 ? 'removed' : 'active',
        indexable: r() < 0.7,
        applyUrl: r() < 0.5 ? `https://example.com/apply/${i}` : null,
      }),
    );
  }
  return grants;
}

export function buildFixture(grants: Grant[], opts: { today?: string; isSample?: boolean } = {}) {
  const today = opts.today ?? TODAY;
  const files = buildMcpIndex({
    grants,
    refunds: [
      { slug: 'b-refund', data: makeRefund({ title: 'B 환급', order: 2 }), body: '\n본문 B\n' },
      { slug: 'a-refund', data: makeRefund({ title: 'A 환급', order: 1 }), body: '본문 A' },
      { slug: 'draft-refund', data: makeRefund({ title: '초안', reviewStatus: 'draft', order: 0 }), body: 'draft' },
    ],
    today,
    isSample: opts.isSample ?? false,
    siteUrl: 'https://example.test/',
  });
  const fetchAsset: FetchAsset = async (path) => {
    const key = path.replace(/^\/mcp-data\//, '');
    const body = files.get(key);
    return body === undefined ? new Response('nf', { status: 404 }) : new Response(body, { status: 200 });
  };
  const store = createStore(fetchAsset, new Map());
  return { files, fetchAsset, store, today };
}
