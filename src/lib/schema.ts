// 스크립트(scripts/)와 콘텐츠 컬렉션(src/content.config.ts)이 공유하는 단일 zod 스키마.
import { z } from 'astro/zod';

export const AUDIENCES = ['worker', 'business', 'founder', 'parent', 'youth', 'senior'] as const;
export const REGIONS = [
  '전국', '서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종',
  '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주',
] as const;
export const BENEFIT_TYPES = ['cash', 'voucher', 'loan', 'housing', 'startup'] as const;
export const SOURCES = ['gov24', 'bizinfo', 'kstartup', 'sample'] as const;
export const PERIOD_KINDS = ['fixed', 'always', 'budget', 'unknown'] as const;

export type Audience = (typeof AUDIENCES)[number];
export type Region = (typeof REGIONS)[number];
export type BenefitType = (typeof BENEFIT_TYPES)[number];
export type Source = (typeof SOURCES)[number];
export type PeriodKind = (typeof PERIOD_KINDS)[number];

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD 형식이어야 합니다');

export const PeriodSchema = z.object({
  kind: z.enum(PERIOD_KINDS),
  startDate: ymd.nullable(),
  endDate: ymd.nullable(),
  rawText: z.string(),
  /** 원문이 "신청 불필요/자동 적용"을 뜻할 때만 true 로 저장 (없으면 키 자체를 두지 않아 기존 해시 유지). */
  noApply: z.boolean().optional(),
});

export const GrantSchema = z.object({
  id: z.string().min(1), // `${source}-${sourceId}` = slug
  source: z.enum(SOURCES),
  sourceId: z.string().min(1),
  sourceUrl: z.url(),
  applyUrl: z.url().nullable(),
  title: z.string().min(1),
  agency: z.string().min(1),
  groupKey: z.string(),
  seriesKey: z.string().nullable(),
  audiences: z.array(z.enum(AUDIENCES)),
  regions: z.array(z.enum(REGIONS)).min(1),
  regionDetail: z.string().nullable(),
  benefitTypes: z.array(z.enum(BENEFIT_TYPES)),
  benefit: z.object({
    headline: z.string(),
    amountText: z.string().nullable(),
    amountMax: z.number().nullable(),
  }),
  period: PeriodSchema,
  // AI 가공 필드 (원천 데이터가 우선, AI는 서술만)
  summary3: z.array(z.string()).length(3),
  eligibility: z.array(z.string()),
  exclusions: z.array(z.string()),
  documents: z.array(z.string()),
  howToApply: z.array(z.string()),
  faq: z.array(z.object({ q: z.string(), a: z.string() })).max(5),
  ai: z.object({
    generated: z.boolean(),
    provider: z.string().nullable(),
    generatedAt: z.string().nullable(),
    grounded: z.boolean(),
  }),
  // 파이프라인 메타
  sourceHash: z.string(),
  enrichedHash: z.string().nullable(),
  firstSeenAt: ymd,
  lastSeenAt: ymd,
  missCount: z.number().int().min(0),
  verifiedAt: ymd,
  lifecycle: z.enum(['active', 'removed']),
  isSample: z.boolean(),
  indexable: z.boolean(),
});

export type Grant = z.infer<typeof GrantSchema>;
export type Period = z.infer<typeof PeriodSchema>;

/** AI 가공 결과 (모델이 채울 수 있는 필드만). */
export const AiOutputSchema = z.object({
  summary3: z.array(z.string().min(1)).length(3),
  eligibility: z.array(z.string()).max(12),
  exclusions: z.array(z.string()).max(12),
  documents: z.array(z.string()).max(20),
  howToApply: z.array(z.string()).max(12),
  faq: z.array(z.object({ q: z.string().min(1), a: z.string().min(1) })).max(5),
});
export type AiOutput = z.infer<typeof AiOutputSchema>;

export const RefundSchema = z.object({
  title: z.string(),
  summary: z.string(),
  agency: z.string(),
  officialUrl: z.url(),
  officialName: z.string(),
  howTo: z.array(z.string()),
  eligibility: z.string(),
  cautions: z.string(),
  reviewStatus: z.enum(['draft', 'verified']),
  updatedAt: z.string(),
  order: z.number(),
});
export type Refund = z.infer<typeof RefundSchema>;
