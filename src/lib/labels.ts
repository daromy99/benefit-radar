import type { Audience, BenefitType, Source } from './schema';

export const AUDIENCE_LABELS: Record<Audience, string> = {
  worker: '직장인',
  business: '소상공인·사업자',
  founder: '예비창업자',
  parent: '육아·학부모',
  youth: '청년',
  senior: '시니어',
};

export const BENEFIT_LABELS: Record<BenefitType, string> = {
  cash: '현금·환급',
  voucher: '바우처·교육',
  loan: '금융·대출',
  housing: '주거',
  startup: '창업·사업화',
};

/** 지역 칩. '기타'는 서울·경기·인천·전국 외 시·도. */
export const REGION_CHIPS = ['전국', '서울', '경기', '인천', '기타'] as const;
export type RegionChip = (typeof REGION_CHIPS)[number];
export const REGION_CHIP_LABELS: Record<RegionChip, string> = {
  전국: '전국',
  서울: '서울',
  경기: '경기',
  인천: '인천',
  기타: '기타 시·도',
};

export const STATUS_CHIPS = ['open', 'closing'] as const;
export type StatusChip = (typeof STATUS_CHIPS)[number];
export const STATUS_CHIP_LABELS: Record<StatusChip, string> = {
  open: '신청 가능만 보기',
  closing: '마감 임박(D-7)',
};

/** 공공누리 출처 표시 (엣지케이스 #23). */
export const SOURCE_ATTRIBUTION: Record<Source, string> = {
  gov24: '행정안전부 공공서비스 정보(공공데이터포털)',
  bizinfo: '중소벤처기업부 기업마당(bizinfo.go.kr)',
  kstartup: '창업진흥원 K-Startup 조회서비스(공공데이터포털)',
  sample: '샘플 데이터 — 실제 공고가 아닙니다',
};

/** 카테고리(대상)별 OG 이미지. */
export function ogImageFor(audience: Audience | undefined): string {
  return audience ? `/og/${audience}.png` : '/og/default.png';
}
