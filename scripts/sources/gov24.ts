// 행정안전부_대한민국 공공서비스(혜택) 정보 — 공공데이터포털(odcloud) "보조금24".
// 엔드포인트: https://api.odcloud.kr/api/gov24/v3/{serviceList|serviceDetail|supportConditions}
// 응답 형태(공개 명세 기준, 필드명은 한글): { page, perPage, totalCount, currentCount, matchCount, data: [...] }
// 키: DATA_GO_KR_KEY (Decoding 키). 필드명이 바뀌면 아래 Gov24Row 와 toDraft 만 고치면 된다.
import { mapAudiences, mapBenefitTypes, mapRegions, parsePeriod, stripHtml } from '../lib/normalize';
import { gov24DetailUrl, isGov24MainUrl } from '../../src/lib/source-link';
import { fetchJson, normalizeServiceKey, type GrantDraft, type SourceAdapter } from './types';

const BASE = 'https://api.odcloud.kr/api/gov24/v3';
const PER_PAGE = 500;
const MAX_PAGES = 40; // 방어: 호출 한도(엣지케이스 #15)

export interface Gov24Row {
  서비스ID: string;
  서비스명: string;
  서비스목적요약?: string;
  소관기관명?: string;
  소관기관유형?: string;
  지원내용?: string;
  지원대상?: string;
  지원유형?: string;
  신청기한?: string;
  신청방법?: string;
  상세조회URL?: string;
  사용자구분?: string;
  서비스분야?: string;
  선정기준?: string;
  접수기관?: string;
  온라인신청사이트URL?: string;
}

interface Gov24Page {
  data?: Gov24Row[];
  totalCount?: number;
  currentCount?: number;
}

function key(env: Record<string, string | undefined>): string {
  return normalizeServiceKey(env.DATA_GO_KR_KEY ?? '');
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export const gov24Adapter: SourceAdapter<Gov24Row> = {
  id: 'gov24',
  sources: ['gov24'],

  gate(env) {
    return env.DATA_GO_KR_KEY ? { enabled: true } : { enabled: false, reason: 'DATA_GO_KR_KEY 없음' };
  },

  async fetchList(ctx) {
    const serviceKey = key(ctx.env);
    const items: Gov24Row[] = [];
    let apiCalls = 0;
    for (let page = 1; page <= MAX_PAGES; page++) {
      const qs = new URLSearchParams({ page: String(page), perPage: String(PER_PAGE), returnType: 'JSON', serviceKey });
      const res = await fetchJson<Gov24Page>(`${BASE}/serviceList?${qs}`);
      apiCalls++;
      const rows = res.data ?? [];
      items.push(...rows);
      if (!rows.length || (res.totalCount !== undefined && items.length >= res.totalCount)) break;
    }
    return { items, apiCalls };
  },

  toDraft(raw, ctx): GrantDraft | null {
    if (!raw.서비스ID || !raw.서비스명) return null;
    const agency = raw.소관기관명?.trim() || '소관기관 확인 필요';
    // 시·도 교육청은 소관기관유형이 지자체가 아니어도 지역 사업이다 (예: 서울특별시교육청 → 서울)
    const local =
      (/지방|지자체|시|군|구/.test(raw.소관기관유형 ?? '') && !/중앙/.test(raw.소관기관유형 ?? '')) || /교육청$/.test(agency);
    const { regions, regionDetail } = local ? mapRegions(agency) : { regions: ['전국' as const], regionDetail: null };
    const support = stripHtml(raw.지원내용 ?? raw.서비스목적요약 ?? '');
    const target = stripHtml(raw.지원대상 ?? '');
    let benefitTypes = mapBenefitTypes(`${raw.지원유형 ?? ''} ${raw.서비스명}`);
    if (!benefitTypes.length) benefitTypes = mapBenefitTypes(support);
    return {
      source: 'gov24',
      sourceId: raw.서비스ID,
      sourceUrl: isGov24MainUrl(raw.상세조회URL) ? gov24DetailUrl(raw.서비스ID) : (raw.상세조회URL as string),
      applyUrl: raw.온라인신청사이트URL || null,
      title: raw.서비스명.trim(),
      agency,
      audiences: mapAudiences(`${target} ${raw.사용자구분 ?? ''} ${raw.서비스명}`),
      regions,
      regionDetail,
      benefitTypes,
      benefit: { headline: clip(support.split('\n')[0] || raw.서비스목적요약 || raw.서비스명, 140), amountText: null },
      period: parsePeriod(raw.신청기한, ctx.today),
      sections: {
        target,
        support,
        exclusions: '',
        documents: '',
        howTo: stripHtml(raw.신청방법 ?? ''),
      },
      isSample: false,
    };
  },

  /** AI 대상으로 뽑힌 항목만 serviceDetail 호출 (구비서류·신청방법·선정기준). */
  async fetchDetail(draft, ctx) {
    const qs = new URLSearchParams({
      page: '1',
      perPage: '1',
      returnType: 'JSON',
      'cond[서비스ID::EQ]': draft.sourceId,
      serviceKey: key(ctx.env),
    });
    const res = await fetchJson<{ data?: Array<Record<string, string | undefined>> }>(`${BASE}/serviceDetail?${qs}`);
    const row = res.data?.[0];
    if (!row) return { sections: {}, apiCalls: 1 };
    const criteria = stripHtml(row['선정기준'] ?? '');
    return {
      apiCalls: 1,
      sections: {
        documents: stripHtml(row['구비서류'] ?? ''),
        howTo: stripHtml(row['신청방법'] ?? '') || undefined,
        target: [draft.sections.target, criteria].filter(Boolean).join('\n'),
      },
    };
  },
};
