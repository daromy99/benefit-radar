// 중소벤처기업부 기업마당(Bizinfo) 지원사업 정보 API.
// 엔드포인트: https://www.bizinfo.go.kr/uss/rss/bizinfoApi.do?crtfcKey=KEY&dataType=json&searchCnt=...
// 응답(공개 명세 기준): { jsonArray: [ { pblancId, pblancNm, jrsdInsttNm, excInsttNm, bsnsSumryCn, reqstBeginEndDe,
//   pblancUrl, reqstMthPapersCn, trgetNm, pldirSportRealmLclasCodeNm, hashtags, creatPnttm, ... } ] }
// 키: BIZINFO_KEY (기업마당 별도 발급 crtfcKey). 필드명이 다르면 BizinfoRow/toDraft 만 수정.
import { mapAudiences, mapBenefitTypes, mapRegions, parsePeriod, stripHtml } from '../lib/normalize';
import { fetchJson, type GrantDraft, type SourceAdapter } from './types';

const BASE = 'https://www.bizinfo.go.kr/uss/rss/bizinfoApi.do';
// 기업마당 지원사업 API 공식 파라미터: pageUnit(한 페이지 데이터 개수) · pageIndex(페이지 번호).
// searchCnt 는 조회 건수 상한이라 500으로 넘기면 전체 중 500건만 온다 — 페이지네이션은 pageUnit/pageIndex 로 한다.
const PAGE_UNIT = 500;
const MAX_PAGES = 20; // 방어: 최대 10,000건 (2026년 말 1,000여 건 수준)

/** 페이지 응답에서 전체 건수(totCnt)를 읽는다. 없으면 null. */
export function bizinfoTotal(rows: BizinfoRow[]): number | null {
  const raw = rows[0]?.totCnt;
  const n = typeof raw === 'number' ? raw : Number(String(raw ?? '').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

export interface BizinfoRow {
  pblancId: string;
  pblancNm: string;
  jrsdInsttNm?: string; // 소관기관
  excInsttNm?: string; // 수행기관
  bsnsSumryCn?: string; // 사업개요 (HTML)
  reqstBeginEndDe?: string; // "20250101 ~ 20250131" 또는 "상시" 등
  pblancUrl?: string; // 상세 URL (상대경로일 수 있음)
  reqstMthPapersCn?: string; // 신청방법·제출서류
  trgetNm?: string; // 지원대상
  pldirSportRealmLclasCodeNm?: string; // 지원분야 (금융/기술/인력/수출/내수/창업/경영/기타)
  hashtags?: string;
  totCnt?: string | number; // 전체 건수 (문자열 응답)
}

/** 소관·수행기관 이름이 지자체(시·도로 시작)면 그 지역, 아니면 해시태그의 첫 지역, 없으면 전국. */
export function bizinfoRegions(raw: Pick<BizinfoRow, 'jrsdInsttNm' | 'excInsttNm' | 'hashtags'>) {
  for (const name of [raw.jrsdInsttNm, raw.excInsttNm]) {
    const r = mapRegions(name ?? '').regions;
    if (r[0] !== '전국') return r;
  }
  const tag = `${raw.hashtags ?? ''}`.split(',').find((h) => mapRegions(h).regions[0] !== '전국');
  return mapRegions(tag ?? '전국').regions;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function absolute(url: string | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('http')) return url;
  return `https://www.bizinfo.go.kr${url.startsWith('/') ? '' : '/'}${url}`;
}

export const bizinfoAdapter: SourceAdapter<BizinfoRow> = {
  id: 'bizinfo',
  sources: ['bizinfo'],

  gate(env) {
    return env.BIZINFO_KEY ? { enabled: true } : { enabled: false, reason: 'BIZINFO_KEY 없음' };
  },

  async fetchList(ctx) {
    const items: BizinfoRow[] = [];
    const seen = new Set<string>();
    let apiCalls = 0;
    let total: number | null = null;
    let complete = false;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const qs = new URLSearchParams({
        crtfcKey: ctx.env.BIZINFO_KEY ?? '',
        dataType: 'json',
        pageUnit: String(PAGE_UNIT),
        pageIndex: String(page),
      });
      const res = await fetchJson<{ jsonArray?: BizinfoRow[] }>(`${BASE}?${qs}`);
      apiCalls++;
      const rows = res.jsonArray ?? [];
      if (total === null) total = bizinfoTotal(rows);
      let added = 0;
      for (const row of rows) {
        const id = row.pblancId ?? '';
        if (id && seen.has(id)) continue;
        if (id) seen.add(id);
        items.push(row);
        added++;
      }
      if (added === 0 && rows.length > 0) break; // 같은 목록이 반복되면 더 받을 수 없다(상한 도달로 처리)
      if (total !== null) {
        if (items.length >= total) {
          complete = true;
          break;
        }
        if (!rows.length) break; // 전체 건수에 못 미쳤는데 빈 페이지 → 잘린 수집
      } else if (!rows.length || rows.length < PAGE_UNIT) {
        // 전체 건수를 모를 때는 요청한 페이지 크기보다 적게 오면 마지막 페이지로 본다.
        complete = true;
        break;
      }
    }
    // 상한(MAX_PAGES)까지 꽉 차게 받았고 전체 건수에도 못 미치면 잘린 수집이다.
    const truncated = !complete;
    return { items, apiCalls, truncated };
  },

  toDraft(raw, ctx): GrantDraft | null {
    if (!raw.pblancId || !raw.pblancNm) return null;
    const summary = stripHtml(raw.bsnsSumryCn ?? '');
    const target = stripHtml(raw.trgetNm ?? '');
    const detailUrl = absolute(raw.pblancUrl);
    // 기업마당은 사업장·대상이 중소기업·소상공인·창업 중심. 대상 키워드가 없으면 business 로 본다.
    const audiences = mapAudiences(`${target} ${raw.hashtags ?? ''} ${raw.pblancNm}`);
    return {
      source: 'bizinfo',
      sourceId: raw.pblancId,
      sourceUrl: detailUrl,
      applyUrl: detailUrl,
      title: raw.pblancNm.trim(),
      agency: (raw.jrsdInsttNm || raw.excInsttNm || '소관기관 확인 필요').trim(),
      audiences: audiences.length ? audiences : ['business'],
      // 소관기관이 지자체면 그 지역을 우선, 중앙부처 등이면 해시태그의 지역으로 판정
      regions: bizinfoRegions(raw),
      regionDetail: null,
      benefitTypes: mapBenefitTypes(`${raw.pldirSportRealmLclasCodeNm ?? ''} ${raw.pblancNm}`),
      benefit: { headline: clip(summary.split('\n')[0] || raw.pblancNm, 140), amountText: null },
      period: parsePeriod(raw.reqstBeginEndDe, ctx.today),
      sections: {
        target,
        support: summary,
        exclusions: '',
        documents: '',
        howTo: stripHtml(raw.reqstMthPapersCn ?? ''),
      },
      isSample: false,
    };
  },
};
