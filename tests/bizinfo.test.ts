import { afterEach, describe, expect, it, vi } from 'vitest';
import { bizinfoAdapter } from '../scripts/sources/bizinfo';

function row(i: number, total?: number) {
  return {
    pblancId: `PBLN_${String(i).padStart(8, '0')}`,
    pblancNm: `테스트 지원사업 ${i}`,
    jrsdInsttNm: '중소벤처기업부',
    reqstBeginEndDe: '2027. 1. 1. ~ 2027. 12. 31.',
    ...(total === undefined ? {} : { totCnt: String(total) }),
  };
}

/** pageUnit/pageIndex 를 지키는 가짜 기업마당 API. */
function stubPagedApi(total: number, opts: { repeatFirstPage?: boolean } = {}) {
  const calls: URL[] = [];
  vi.stubGlobal('fetch', async (input: unknown) => {
    const url = new URL(String(input));
    calls.push(url);
    const page = Number(url.searchParams.get('pageIndex'));
    const unit = Number(url.searchParams.get('pageUnit'));
    const start = opts.repeatFirstPage ? 0 : (page - 1) * unit;
    const count = Math.max(0, Math.min(unit, total - start));
    const rows = Array.from({ length: count }, (_, k) => row(start + k + 1, total));
    return new Response(JSON.stringify({ jsonArray: rows }), { status: 200 });
  });
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('기업마당 수집 (페이지네이션·상한 가드)', () => {
  it('searchCnt 상한 대신 pageUnit·pageIndex 로 전체 페이지를 모은다', async () => {
    const calls = stubPagedApi(1100);
    const res = await bizinfoAdapter.fetchList({ today: '2027-01-01', env: { BIZINFO_KEY: 'k' } });
    expect(res.items).toHaveLength(1100);
    expect(new Set(res.items.map((r) => r.pblancId)).size).toBe(1100);
    expect(res.apiCalls).toBe(3);
    expect(res.truncated).toBe(false);
    expect(calls[0].searchParams.get('pageUnit')).toBe('500');
    expect(calls[0].searchParams.get('pageIndex')).toBe('1');
    expect(calls[0].searchParams.has('searchCnt')).toBe(false);
    expect(calls.map((c) => c.searchParams.get('pageIndex'))).toEqual(['1', '2', '3']);
  });

  it('전체 건수가 처음 요청한 페이지 크기보다 적거나 같으면 한 번에 끝난다', async () => {
    const calls = stubPagedApi(320);
    const res = await bizinfoAdapter.fetchList({ today: '2027-01-01', env: { BIZINFO_KEY: 'k' } });
    expect(res.items).toHaveLength(320);
    expect(res.apiCalls).toBe(1);
    expect(calls).toHaveLength(1);
    expect(res.truncated).toBe(false);
  });

  it('페이지 상한에 꽉 차게 닿고 전체 건수에 못 미치면 truncated 로 알린다', async () => {
    stubPagedApi(12000); // 500건 × 20페이지 = 10,000건 < 12,000건
    const res = await bizinfoAdapter.fetchList({ today: '2027-01-01', env: { BIZINFO_KEY: 'k' } });
    expect(res.items).toHaveLength(10000);
    expect(res.apiCalls).toBe(20);
    expect(res.truncated).toBe(true);
  });

  it('같은 페이지가 반복돼 더 받을 수 없으면 중복을 버리고 truncated 로 알린다', async () => {
    stubPagedApi(1200, { repeatFirstPage: true });
    const res = await bizinfoAdapter.fetchList({ today: '2027-01-01', env: { BIZINFO_KEY: 'k' } });
    expect(res.items).toHaveLength(500);
    expect(res.apiCalls).toBe(2);
    expect(res.truncated).toBe(true);
  });
});
