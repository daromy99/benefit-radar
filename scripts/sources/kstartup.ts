// 창업진흥원_K-Startup 조회서비스 (공공데이터포털, 데이터셋 15125364) — 사업공고 정보.
// 엔드포인트: https://apis.data.go.kr/B552735/kisedKstartupService02/getAnnouncementInformation02
//   ※ 2026-11-25 포털 개편으로 v1(…Service01/getAnnouncementInformation01)은 키 등록이 끊겨 HTTP 403
//     (SERVICE_KEY_IS_NOT_REGISTERED_ERROR)이 떨어진다. 상세페이지에 실린 현행 스펙의 host/paths 가 v2 다.
// 응답(v2 명세): { currentCount, data: { item: [ { pbanc_sn, biz_pbanc_nm, pbanc_ctnt, supt_biz_clsfc, aply_trgt,
//   aply_trgt_ctnt, aply_excl_trgt_ctnt, pbanc_rcpt_bgng_dt(YYYYMMDD), pbanc_rcpt_end_dt, detl_pg_url,
//   biz_aply_url, supt_regin, pbanc_ntrp_nm, biz_gdnc_url ... } ] }, matchCount, page, perPage, totalCount }
//   v1 은 data 가 배열이었지만 v2 는 data.item 배열이다 → unwrapRows 로 둘 다 받는다.
// 키: DATA_GO_KR_KEY (Decoding 키). 필드명이 다르면 KStartupRow/toDraft 만 수정.
import { extractDates, mapAudiences, mapBenefitTypes, mapRegions, parsePeriod, stripHtml } from '../lib/normalize';
import { fetchJson, normalizeServiceKey, type GrantDraft, type SourceAdapter } from './types';

const BASE = 'https://apis.data.go.kr/B552735/kisedKstartupService02/getAnnouncementInformation02';
const PER_PAGE = 200;
const MAX_PAGES = 30;

export interface KStartupRow {
  pbanc_sn: number | string;
  biz_pbanc_nm?: string;
  intg_pbanc_biz_nm?: string;
  pbanc_ctnt?: string;
  supt_biz_clsfc?: string; // 지원 사업 분류 (사업화/융자/R&D/멘토링 ...)
  aply_trgt?: string; // 신청 대상 (예비창업자/초기창업자 ...)
  aply_trgt_ctnt?: string;
  aply_excl_trgt_ctnt?: string;
  pbanc_rcpt_bgng_dt?: string;
  pbanc_rcpt_end_dt?: string;
  detl_pg_url?: string;
  biz_aply_url?: string;
  supt_regin?: string;
  pbanc_ntrp_nm?: string; // 주관기관
  biz_prch_dprt_nm?: string;
  prch_cnpl_no?: string;
}

/** 한 페이지 응답. v2 명세는 data 가 { item: [...] } 객체, v1 은 배열이었다. */
export interface KStartupPage {
  currentCount?: number;
  data?: KStartupRow[] | { item?: KStartupRow[] };
  matchCount?: number;
  page?: number;
  perPage?: number;
  totalCount?: number;
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** v2 는 data.item, v1 은 data 배열이었다. 두 형태를 모두 받아 목록만 돌려준다. */
export function unwrapRows(page: { data?: KStartupRow[] | { item?: KStartupRow[] } }): KStartupRow[] {
  const data = page?.data;
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.item)) return data.item;
  return [];
}

export const kstartupAdapter: SourceAdapter<KStartupRow> = {
  id: 'kstartup',
  sources: ['kstartup'],

  gate(env) {
    return env.DATA_GO_KR_KEY ? { enabled: true } : { enabled: false, reason: 'DATA_GO_KR_KEY 없음' };
  },

  async fetchList(ctx) {
    const serviceKey = normalizeServiceKey(ctx.env.DATA_GO_KR_KEY ?? '');
    const items: KStartupRow[] = [];
    let apiCalls = 0;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const qs = new URLSearchParams({ serviceKey, page: String(page), perPage: String(PER_PAGE), returnType: 'json' });
      const res = await fetchJson<KStartupPage>(`${BASE}?${qs}`);
      apiCalls++;
      const rows = unwrapRows(res);
      items.push(...rows);
      if (!rows.length || (res.totalCount !== undefined && items.length >= res.totalCount)) break;
    }
    return { items, apiCalls };
  },

  toDraft(raw, ctx): GrantDraft | null {
    const title = (raw.biz_pbanc_nm || raw.intg_pbanc_biz_nm || '').trim();
    if (!raw.pbanc_sn || !title) return null;
    const content = stripHtml(raw.pbanc_ctnt ?? '');
    const target = [raw.aply_trgt, stripHtml(raw.aply_trgt_ctnt ?? '')].filter(Boolean).join('\n');

    // 접수 기간: YYYYMMDD 두 필드 → "시작 ~ 종료" 텍스트로 합쳐 같은 파서를 통과시킨다.
    const [start] = extractDates(raw.pbanc_rcpt_bgng_dt ?? '');
    const [end] = extractDates(raw.pbanc_rcpt_end_dt ?? '');
    const rawPeriod = start && end ? `${start} ~ ${end}` : start ? `${start} 부터` : end ? `${end} 까지` : '';
    const period = parsePeriod(rawPeriod, ctx.today);

    const audiences = mapAudiences(`${target} ${title}`);
    const sourceUrl = raw.detl_pg_url || 'https://www.k-startup.go.kr/';
    return {
      source: 'kstartup',
      sourceId: String(raw.pbanc_sn),
      sourceUrl,
      applyUrl: raw.biz_aply_url || null,
      title,
      agency: (raw.pbanc_ntrp_nm || raw.biz_prch_dprt_nm || '창업진흥원').trim(),
      audiences: audiences.length ? audiences : ['founder'],
      regions: mapRegions(raw.supt_regin || '전국').regions,
      regionDetail: null,
      benefitTypes: mapBenefitTypes(`${raw.supt_biz_clsfc ?? ''}`).length
        ? mapBenefitTypes(`${raw.supt_biz_clsfc ?? ''}`)
        : ['startup'],
      benefit: { headline: clip(content.split('\n')[0] || title, 140), amountText: null },
      period: { ...period, rawText: period.rawText || '공고문 참조' },
      sections: {
        target,
        support: content,
        exclusions: stripHtml(raw.aply_excl_trgt_ctnt ?? ''),
        documents: '',
        howTo: raw.biz_aply_url ? '온라인 신청 페이지에서 접수' : '',
      },
      isSample: false,
    };
  },
};
