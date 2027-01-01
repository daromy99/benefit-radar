// zod 에 의존하지 않는 공용 상수·타입 (워커/클라이언트에서도 import 가능).
export const AUDIENCES = ['worker', 'business', 'founder', 'parent', 'youth', 'senior'] as const;
export const REGIONS = [
  '전국', '서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종',
  '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주',
] as const;
export const BENEFIT_TYPES = ['cash', 'voucher', 'loan', 'housing', 'startup'] as const;
export const SOURCES = ['gov24', 'bizinfo', 'kstartup', 'sample'] as const;
export const PERIOD_KINDS = ['fixed', 'always', 'budget', 'unknown', 'closed'] as const;

export type Audience = (typeof AUDIENCES)[number];
export type Region = (typeof REGIONS)[number];
export type BenefitType = (typeof BENEFIT_TYPES)[number];
export type Source = (typeof SOURCES)[number];
export type PeriodKind = (typeof PERIOD_KINDS)[number];
