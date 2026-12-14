// 사이트 전역 설정. 서버(빌드) 코드에서만 환경변수를 읽는다.
function env(name: string): string | undefined {
  const fromVite = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[name];
  const fromProc = typeof process !== 'undefined' ? process.env[name] : undefined;
  const v = fromProc ?? fromVite;
  return v && v.length > 0 ? v : undefined;
}

export const SITE_NAME = '혜택레이더';
export const SITE_TAGLINE = '정부 지원금·숨은 환급금·생활혜택, 메일로 받고 내 AI로 자동 정리';
export const SITE_DESCRIPTION =
  '정부·지자체 지원사업과 숨은 환급금, 카드포인트·건강검진·공과금 감면 같은 생활혜택을 한곳에 모았습니다. 내 조건에 맞는 새 소식만 아침 메일로 받고, 내 AI에 한 번만 시켜두면 신청할 것만 추려 줍니다.';
export const SITE_URL = (env('PUBLIC_SITE_URL') ?? 'https://benefit-radar.example.com').replace(/\/$/, '');
export const IS_PRODUCTION = env('SITE_ENV') === 'production';
export const ADSENSE_CLIENT = env('PUBLIC_ADSENSE_CLIENT') ?? null;
export const ADSENSE_SLOT_DETAIL = env('PUBLIC_ADSENSE_SLOT_DETAIL') ?? null;
export const ADSENSE_SLOT_LIST = env('PUBLIC_ADSENSE_SLOT_LIST') ?? null;
// Cloudflare Web Analytics 토큰. 페이지 소스에 그대로 노출되는 공개값이다(비밀값 아님).
// 사이트를 옮기거나 토큰을 교체할 때만 PUBLIC_CF_ANALYTICS_TOKEN 로 덮어쓴다.
export const CF_ANALYTICS_TOKEN = env('PUBLIC_CF_ANALYTICS_TOKEN') ?? '91a566e1c9414221ae8de7d3f495e595';
export const CONTACT_EMAIL = env('PUBLIC_CONTACT_EMAIL') ?? 'contact@example.com';
export const OPERATOR_NAME = '도도 주식회사';
export const OPERATOR_NAME_EN = 'DODO INC';
export const NOT_OFFICIAL_NOTICE = '본 사이트는 정부·공공기관의 공식 사이트가 아닙니다';

export function absoluteUrl(path: string): string {
  return `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

export const NAV_LINKS = [
  { href: '/', label: '지원금 찾기', short: '지원금' },
  { href: '/refunds', label: '숨은 환급금', short: '환급금' },
  { href: '/guides', label: '생활·환급 가이드', short: '생활가이드' },
  { href: '/regions', label: '지역·대상별 찾기', short: '지역·대상' },
  { href: '/saved', label: '관심 공고', short: '관심' },
  { href: '/about', label: '사이트 소개', short: '소개' },
] as const;
