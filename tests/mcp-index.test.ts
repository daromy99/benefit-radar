import { describe, expect, it } from 'vitest';
import { REGIONS } from '../src/lib/constants';
import { sortGrants } from '../src/lib/filter';
import { isListed, toIndexItem } from '../src/lib/grant-index';
import { getStatus } from '../src/lib/status';
import { BUCKET_SIZE, buildMcpIndex, fnv1a, idIndexPath } from '../src/lib/mcp/build-index';
import { REGION_CODES } from '../src/lib/mcp/regions';
import { parseLine } from '../src/lib/mcp/search';
import type { Detail, Meta, RefundDoc } from '../src/lib/mcp/types';
import { buildFixture, makeGrant, syntheticGrants, TODAY } from './mcp-helpers';

const ALLOWED_KEYS = [
  'id', 'title', 'agency', 'regions', 'regionDetail', 'audiences', 'benefitTypes', 'amountText', 'headline',
  'period', 'officialUrl', 'sourceUrl', 'source', 'summarized', 'verifiedAt',
  'summary3', 'eligibility', 'exclusions', 'documents', 'howToApply', 'faq',
].sort();

const grants = syntheticGrants(150);
const fx = buildFixture(grants);
const expectedCorpus = sortGrants(
  grants.filter((g) => isListed(g) && getStatus(toIndexItem(g).period, TODAY) !== 'closed').map(toIndexItem),
  TODAY,
);

function allDetails(): Detail[] {
  const out: Detail[] = [];
  for (const [path, content] of fx.files) if (path.startsWith('d/')) out.push(...(JSON.parse(content) as Detail[]));
  return out;
}

describe('buildMcpIndex', () => {
  it('detail 객체는 허용 키만 가진다', () => {
    const g = makeGrant({
      id: 'p-1',
      applyUrl: 'https://example.com/apply',
      period: { kind: 'fixed', startDate: '2026-11-01', endDate: '2026-12-31', rawText: 'x'.repeat(200), noApply: true },
      benefit: { headline: 'h'.repeat(300), amountText: '10만원', amountMax: 100000 },
    });
    const f = buildMcpIndex({ grants: [g], refunds: [], today: TODAY, isSample: false, siteUrl: 'https://x.test' });
    const [d] = JSON.parse(f.get('d/0.json')!) as Detail[];
    expect(Object.keys(d).sort()).toEqual(ALLOWED_KEYS);
    expect(Object.keys(d.period).sort()).toEqual(['endDate', 'kind', 'noApply', 'rawText', 'startDate']);
    expect(d.headline).toHaveLength(120);
    expect(d.period.rawText).toHaveLength(80);
    expect(d.officialUrl).toBe('https://example.com/apply');
    for (const x of allDetails()) expect(Object.keys(x).sort()).toEqual(ALLOWED_KEYS);
  });

  it('rank 순서는 사이트 정렬(sortGrants)과 같다', () => {
    const ids = allDetails().map((d) => d.id);
    expect(ids).toEqual(expectedCorpus.map((i) => i.id));
    const ranks = fx.files.get('idx/all.txt')!.split('\n').map((l) => parseLine(l).rank);
    expect(ranks).toEqual(ids.map((_, i) => i));
    const meta = JSON.parse(fx.files.get('meta.json')!) as Meta;
    expect(meta.total).toBe(ids.length);
    expect(meta.buckets).toBe(Math.ceil(ids.length / BUCKET_SIZE));
    expect(meta.version).toBe(fnv1a(fx.files.get('idx/all.txt')!));
    expect(meta.version).toMatch(/^[0-9a-f]{8}$/);
    expect(meta.siteUrl).toBe('https://example.test');
  });

  it('마감·removed 공고는 제외된다', () => {
    const ids = new Set(allDetails().map((d) => d.id));
    for (const g of grants) {
      const closed = getStatus(toIndexItem(g).period, TODAY) === 'closed';
      if (g.lifecycle !== 'active' || closed) expect(ids.has(g.id)).toBe(false);
      else expect(ids.has(g.id)).toBe(true);
    }
    expect(grants.some((g) => g.lifecycle === 'removed')).toBe(true);
  });

  it('지역 파일은 해당 지역 공고만 담고, 모든 지역 파일이 존재한다', () => {
    const details = allDetails();
    for (const region of REGIONS) {
      const text = fx.files.get(`idx/r/${REGION_CODES[region]}.txt`);
      expect(text).toBeDefined();
      const ranks = text === '' ? [] : text!.split('\n').map((l) => parseLine(l).rank);
      const want = details.map((d, i) => (d.regions.includes(region) ? i : -1)).filter((i) => i >= 0);
      expect(ranks).toEqual(want);
    }
  });

  it('deadline 파일은 fixed+endDate 만 마감일 오름차순', () => {
    const details = allDetails();
    const recs = fx.files.get('idx/deadline.txt')!.split('\n').filter(Boolean).map(parseLine);
    expect(recs.length).toBeGreaterThan(0);
    expect(recs.length).toBe(details.filter((d) => d.period.kind === 'fixed' && d.period.endDate).length);
    for (let i = 1; i < recs.length; i++) {
      const [a, b] = [recs[i - 1], recs[i]];
      expect(a.end! < b.end! || (a.end === b.end && a.rank < b.rank)).toBe(true);
    }
  });

  it('refunds.json 은 verified 만, order 순', () => {
    const refunds = JSON.parse(fx.files.get('refunds.json')!) as RefundDoc[];
    expect(refunds.map((r) => r.slug)).toEqual(['a-refund', 'b-refund']);
    expect(refunds[1].body).toBe('본문 B');
    expect((JSON.parse(fx.files.get('meta.json')!) as Meta).refundSlugs).toEqual(['a-refund', 'b-refund']);
  });

  it('sample 플래그가 meta 에 전달된다', () => {
    expect((JSON.parse(buildFixture(grants, { isSample: true }).files.get('meta.json')!) as Meta).isSample).toBe(true);
    expect((JSON.parse(fx.files.get('meta.json')!) as Meta).isSample).toBe(false);
  });

  it('출력에 이메일 형태 문자열이나 환경값이 없다', () => {
    process.env.SECRET_TEST_VALUE = 'zz-secret-value-zz';
    const f = buildFixture(grants);
    for (const [, content] of f.files) {
      expect(content).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
      expect(content).not.toContain('zz-secret-value-zz');
    }
    delete process.env.SECRET_TEST_VALUE;
  });

  it('hay 에는 탭·개행이 없고 200자 이하이다', () => {
    const g = makeGrant({ id: 'w-1', title: '제목\t탭\n줄', benefit: { headline: '가'.repeat(400), amountText: null, amountMax: null } });
    const f = buildMcpIndex({ grants: [g], refunds: [], today: TODAY, isSample: false, siteUrl: 'https://x.test' });
    const line = f.get('idx/all.txt')!;
    expect(line.split('\t')).toHaveLength(2);
    expect(line.includes('\n')).toBe(false);
    expect(parseLine(line).hay.length).toBeLessThanOrEqual(200);
  });

  it('상세 필드(요약·자격·제외·서류·신청 방법·FAQ)를 그대로 담는다', () => {
    const g = makeGrant({
      id: 'detail-1',
      summary3: ['요약 하나', '요약 둘', '요약 셋'],
      eligibility: ['만 19~34세 청년'],
      exclusions: ['중위소득 150% 초과'],
      documents: ['주민등록등본', '신청서'],
      howToApply: ['온라인 신청', '방문 접수'],
      faq: [{ q: '질문', a: '답변' }],
    });
    const f = buildMcpIndex({ grants: [g], refunds: [], today: TODAY, isSample: false, siteUrl: 'https://x.test' });
    const [d] = JSON.parse(f.get('d/0.json')!) as Detail[];
    expect(d.summary3).toEqual(['요약 하나', '요약 둘', '요약 셋']);
    expect(d.eligibility).toEqual(['만 19~34세 청년']);
    expect(d.exclusions).toEqual(['중위소득 150% 초과']);
    expect(d.documents).toEqual(['주민등록등본', '신청서']);
    expect(d.howToApply).toEqual(['온라인 신청', '방문 접수']);
    expect(d.faq).toEqual([{ q: '질문', a: '답변' }]);
  });

  it('ID 색인 16개 파일이 모든 공고의 id→rank 를 담는다', () => {
    const details = allDetails();
    const idFiles = [...fx.files.keys()].filter((k) => k.startsWith('idx/id/')).sort();
    expect(idFiles).toEqual('0123456789abcdef'.split('').map((h) => `idx/id/${h}.txt`));
    details.forEach((d, rank) => {
      const text = fx.files.get(idIndexPath(d.id))!;
      const line = text.split('\n').find((l) => l.startsWith(`${d.id}\t`));
      expect(line, d.id).toBe(`${d.id}\t${rank.toString(36)}`);
    });
    const lines = idFiles.flatMap((p) => fx.files.get(p)!.split('\n').filter(Boolean));
    expect(lines).toHaveLength(details.length);
    expect(new Set(lines.map((l) => l.split('\t')[0])).size).toBe(details.length);
  });
});
