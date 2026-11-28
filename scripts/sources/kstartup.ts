// 창업진흥원_K-Startup 조회서비스 (공공데이터포털) — 사업공고 정보.
// 엔드포인트: https://apis.data.go.kr/B552735/kisedKstartupService01/getAnnouncementInformation01
// 응답(공개 명세 기준): { currentCount, data: [ { pbanc_sn, biz_pbanc_nm, pbanc_ctnt, supt_biz_clsfc, aply_trgt,
//   aply_trgt_ctnt, aply_excl_trgt_ctnt, pbanc_rcpt_bgng_dt(YYYYMMDD), pbanc_rcpt_end_dt, detl_pg_url,
//   biz_aply_url, supt_regin, pbanc_ntrp_nm, biz_gdnc_url ... } ], matchCount, page, perPage, totalCount }
// 키: DATA_GO_KR_KEY (Decoding 키). 필드명이 다르면 KStartupRow/toDraft 만 수정.
import { extractDates, mapAudiences, mapBenefitTypes, mapRegions, parsePeriod, stripHtml } from '../lib/normalize';
import { fetchJson, normalizeServiceKey, type GrantDraft, type SourceAdapter } from './types';

const BASE = 'https://apis.data.go.kr/B552735/kisedKstartupService01/getAnnouncementInformation01';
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

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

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
      const res = await fetchJson<{ data?: KStartupRow[]; totalCount?: number }>(`${BASE}?${qs}`);
      apiCalls++;
      const rows = res.data ?? [];
      items.push(...rows);
      if (!rows.length || (res.totalCount !== undefined && items.length >= res.totalCount)) break;
    }
    return { items, apiCalls };
  },

  toDraft(raw): GrantDraft | null {
    const title = (raw.biz_pbanc_nm || raw.intg_pbanc_biz_nm || '').trim();
    if (!raw.pbanc_sn || !title) return null;
    const content = stripHtml(raw.pbanc_ctnt ?? '');
    const target = [raw.aply_trgt, stripHtml(raw.aply_trgt_ctnt ?? '')].filter(Boolean).join('\n');

    // 접수 기간: YYYYMMDD 두 필드 → "시작 ~ 종료" 텍스트로 합쳐 같은 파서를 통과시킨다.
    const [start] = extractDates(raw.pbanc_rcpt_bgng_dt ?? '');
    const [end] = extractDates(raw.pbanc_rcpt_end_dt ?? '');
    const rawPeriod = start && end ? `${start} ~ ${end}` : start ? `${start} 부터` : end ? `${end} 까지` : '';
    const period = parsePeriod(rawPeriod);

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
