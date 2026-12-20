import type { Audience, BenefitType, PeriodKind, Region, Source } from '../constants';

export interface Meta {
  version: string;
  builtAt: string;
  siteUrl: string;
  isSample: boolean;
  total: number;
  bucketSize: number;
  buckets: number;
  regionCodes: Record<string, string>;
  dict: { regions: readonly string[]; audiences: readonly string[]; types: readonly string[] };
  refundSlugs: string[];
}

/**
 * d/{n}.json 의 한 항목 (허용 키 목록 = 개인정보·내부 필드 비노출 보장).
 * 상세 필드(summary3·eligibility·exclusions·documents·howToApply·faq)는 공개 공고 페이지
 * (`/grants/{id}`)에 이미 표시되는 AI 가공 서술이며 get_grant_detail 응답에 쓰인다.
 */
export interface Detail {
  id: string;
  title: string;
  agency: string;
  regions: Region[];
  regionDetail: string | null;
  audiences: Audience[];
  benefitTypes: BenefitType[];
  amountText: string | null;
  headline: string;
  period: {
    kind: PeriodKind;
    startDate: string | null;
    endDate: string | null;
    noApply?: true;
    rawText: string;
  };
  officialUrl: string;
  sourceUrl: string;
  source: Source;
  summarized: boolean;
  verifiedAt: string;
  /** 핵심 요약 3줄 */
  summary3: string[];
  /** 신청 자격 */
  eligibility: string[];
  /** 지원 제외 대상 */
  exclusions: string[];
  /** 준비 서류 */
  documents: string[];
  /** 신청 방법 */
  howToApply: string[];
  /** 자주 묻는 질문 */
  faq: Array<{ q: string; a: string }>;
}

export interface RefundDoc {
  slug: string;
  title: string;
  summary: string;
  agency: string;
  officialName: string;
  officialUrl: string;
  howTo: string[];
  eligibility: string;
  cautions: string;
  updatedAt: string;
  body: string;
}

/** JSON-RPC 프로토콜 오류 (tools/call 의 isError 결과와 구분). */
export class RpcError extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
  }
}
