// 스크립트(scripts/)와 콘텐츠 컬렉션(src/content.config.ts)이 공유하는 단일 zod 스키마.
import { z } from 'astro/zod';

export { AUDIENCES, REGIONS, BENEFIT_TYPES, SOURCES, PERIOD_KINDS } from './constants';
export type { Audience, Region, BenefitType, Source, PeriodKind } from './constants';
import { AUDIENCES, REGIONS, BENEFIT_TYPES, SOURCES, PERIOD_KINDS } from './constants';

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

export const GUIDE_CATEGORIES = ['출산·육아', '청년', '1인가구', '소상공인·자영업', '근로·고용', '가족·다자녀', '세금·환급', '어르신·돌봄', '복지·주거'] as const;
export type GuideCategory = (typeof GUIDE_CATEGORIES)[number];

/** 지원금 가이드(/guides) 프런트매터. 본문(Markdown)은 함정·체크리스트·적용 예시를 담는다. */
export const GuideSchema = z.object({
  title: z.string().min(5),
  description: z.string().min(40).max(170),
  category: z.enum(GUIDE_CATEGORIES),
  publishedAt: ymd,
  updatedAt: ymd,
  order: z.number().int(),
  /** ① 한눈에 보는 핵심 요약 (불릿 3~5개) */
  keyPoints: z.array(z.string().min(5)).min(3).max(5),
  /** ⑤ 자주 묻는 질문 — 정확히 3개 (FAQPage JSON-LD 로도 쓰인다) */
  faq: z.array(z.object({ q: z.string().min(5), a: z.string().min(20) })).length(3),
  /** 관련 내부 링크 (/refunds/..., /guides/..., / 등 사이트 내부 경로만) */
  related: z.array(z.object({ label: z.string().min(2), href: z.string().regex(/^\//, '내부 경로(/로 시작)여야 합니다') })).max(6).default([]),
  /** 이 키워드가 제목에 들어간 접수 가능 공고를 글 하단에 자동 연결한다 */
  grantKeywords: z.array(z.string().min(1)).max(8).default([]),
});
export type Guide = z.infer<typeof GuideSchema>;
