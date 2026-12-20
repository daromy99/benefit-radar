import { describe, expect, it } from 'vitest';
import { addDays } from '../src/lib/date';
import { handleRpc } from '../src/lib/mcp/protocol';
import { buildFixture, makeGrant, TODAY } from './mcp-helpers';

const grants = [
  makeGrant({
    id: 'g-detail-1',
    title: '청년 월세 한시 특별지원',
    agency: '서울시',
    regions: ['서울'],
    audiences: ['youth'],
    benefitTypes: ['cash'],
    benefit: { headline: '월세 최대 20만원 지원', amountText: '월 20만원', amountMax: null },
    applyUrl: 'https://example.com/apply/detail-1',
    period: { kind: 'fixed', startDate: addDays(TODAY, -1), endDate: addDays(TODAY, 3), rawText: '기간 원문' },
    summary3: ['요약 하나', '요약 둘', '요약 셋'],
    eligibility: ['만 19~34세 서울 거주 청년'],
    exclusions: ['전세보증금 1억 초과'],
    documents: ['주민등록등본', '임대차계약서'],
    howToApply: ['온라인 신청', '방문 접수'],
    faq: [{ q: '재학생도 되나요?', a: '네, 재학생도 신청할 수 있습니다.' }],
    verifiedAt: TODAY,
  }),
  // hay(요약·기관)에만 검색어가 있고 제목에는 없는 공고 — 제목 조회에서 버려져야 한다.
  makeGrant({
    id: 'g-hay-only',
    title: '겨울방학 프로그램',
    agency: '서울시',
    benefit: { headline: '영어특강 무료 수강', amountText: null, amountMax: null },
    period: { kind: 'fixed', startDate: addDays(TODAY, -1), endDate: addDays(TODAY, 1), rawText: '' },
  }),
  makeGrant({
    id: 'g-title-match',
    title: '청년 영어특강 지원사업',
    agency: '경기도',
    regions: ['경기'],
    period: { kind: 'fixed', startDate: addDays(TODAY, -1), endDate: addDays(TODAY, 5), rawText: '' },
  }),
  makeGrant({
    id: 'g-closed',
    title: '이미 마감된 공고',
    period: { kind: 'fixed', startDate: addDays(TODAY, -10), endDate: addDays(TODAY, -1), rawText: '' },
  }),
];
const fx = buildFixture(grants);
const ctx = { store: fx.store, today: TODAY };

const call = (name: string, args?: unknown) => handleRpc({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, ctx);

type Structured = Record<string, any>;
async function ok(args: unknown): Promise<Structured> {
  const r = await call('get_grant_detail', args);
  expect(r!.error).toBeUndefined();
  const res = r!.result as { isError?: boolean; content: Array<{ text: string }>; structuredContent: Structured };
  expect(res.isError, JSON.stringify(res.content)).toBeUndefined();
  expect(JSON.parse(res.content[0].text)).toEqual(res.structuredContent);
  expect(res.content.at(-1)!.text).toBe('마감 임박(D-3) 알림 및 조건별 맞춤 알림은 mybenefitradar.com에서 무료 신청 가능');
  return res.structuredContent;
}

async function err(args: unknown): Promise<string> {
  const r = await call('get_grant_detail', args);
  expect(r!.error).toBeUndefined();
  const res = r!.result as { isError?: boolean; content: Array<{ text: string }> };
  expect(res.isError, JSON.stringify(args)).toBe(true);
  return res.content[0].text;
}

describe('get_grant_detail', () => {
  it('id 로 상세 필드(요약·자격·제외·서류·신청 방법·FAQ)를 반환한다', async () => {
    const s = await ok({ id: 'g-detail-1' });
    expect(s.matchedBy).toBe('id');
    expect(s.id).toBe('g-detail-1');
    expect(s.title).toBe('청년 월세 한시 특별지원');
    expect(s.agency).toBe('서울시');
    expect(s.region).toBe('서울');
    expect(s.regionDetail).toBeNull();
    expect(s.audiences).toEqual(['청년']);
    expect(s.benefitTypes).toEqual(['현금·환급']);
    expect(s.amount).toBe('월 20만원');
    expect(s.summary).toBe('월세 최대 20만원 지원');
    expect(s.summary3).toEqual(['요약 하나', '요약 둘', '요약 셋']);
    expect(s.eligibility).toEqual(['만 19~34세 서울 거주 청년']);
    expect(s.exclusions).toEqual(['전세보증금 1억 초과']);
    expect(s.documents).toEqual(['주민등록등본', '임대차계약서']);
    expect(s.howToApply).toEqual(['온라인 신청', '방문 접수']);
    expect(s.faq).toEqual([{ q: '재학생도 되나요?', a: '네, 재학생도 신청할 수 있습니다.' }]);
    expect(s.period).toEqual({ startDate: addDays(TODAY, -1), endDate: addDays(TODAY, 3), text: '기간 원문' });
    expect(s.status).toContain('D-3');
    expect(s.dDay).toBe('D-3');
    expect(s.url).toBe('https://example.test/grants/g-detail-1');
    expect(s.officialUrl).toBe('https://example.com/apply/detail-1');
    expect(s.sourceUrl).toBe('https://example.com/src/g-detail-1');
    expect(s.source).toBe('gov24');
    expect(s.verifiedAt).toBe(TODAY);
    expect(s.summarized).toBe(true);
    expect(s.basedOn).toBe(TODAY);
    expect(s.notice).toContain('공식 사이트가 아닙니다');
  });

  it('id 가 없거나 마감된 공고면 isError + 검색 안내', async () => {
    expect(await err({ id: 'nope' })).toContain('search_benefits');
    expect(await err({ id: 'g-closed' })).toContain('search_benefits');
  });

  it('title 로 제목 일치 공고를 찾는다 (hay 의 요약에만 걸린 후보는 버린다)', async () => {
    const exact = await ok({ title: '청년 월세 한시 특별지원' });
    expect(exact.matchedBy).toBe('title');
    expect(exact.id).toBe('g-detail-1');
    expect(exact.documents).toEqual(['주민등록등본', '임대차계약서']);

    const partial = await ok({ title: '월세 한시' });
    expect(partial.id).toBe('g-detail-1');

    // g-hay-only 가 마감 임박 순(더 앞)이고 hay 에 '영어특강'이 있지만 제목에는 없다 → g-title-match 를 고른다.
    const byTitle = await ok({ title: '영어특강' });
    expect(byTitle.id).toBe('g-title-match');
    expect(byTitle.matchedBy).toBe('title');
  });

  it('찾지 못한 제목·잘못된 인자는 isError', async () => {
    expect(await err({ title: '없는 제목 검색어zzz' })).toContain('search_benefits');
    expect(await err({})).toContain('id 또는 title');
    expect(await err({ id: '   ' })).toContain('id 또는 title');
    expect(await err({ id: 'g-detail-1', title: '청년' })).toContain('하나만');
    expect(await err({ id: 123 })).toContain('문자열');
    expect(await err({ title: 123 })).toContain('문자열');
    expect(await err({ id: 'x'.repeat(101) })).toContain('100자');
    expect(await err({ title: 'x'.repeat(201) })).toContain('200자');
    expect(await err({ id: 'g-detail-1', bogus: 1 })).toContain('알 수 없는 인자');
  });

  it('개인정보처럼 보이는 title 은 거부한다', async () => {
    for (const t of ['010-1234-5678', 'me@example.com', '900101-1234567']) {
      expect(await err({ title: t }), t).toContain('개인정보');
    }
  });
});
