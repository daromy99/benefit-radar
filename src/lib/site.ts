// 사이트 전역 설정. 서버(빌드) 코드에서만 환경변수를 읽는다.
function env(name: string): string | undefined {
  const fromVite = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.[name];
  const fromProc = typeof process !== 'undefined' ? process.env[name] : undefined;
  const v = fromProc ?? fromVite;
  return v && v.length > 0 ? v : undefined;
}

export const SITE_NAME = '새는돈 캘린더';
export const SITE_TAGLINE = '고정비 손실 진단 서비스';
export const SITE_DESCRIPTION =
  '지금 해지하면 손해일까, 기다리면 돈이 샐까? 통신·구독·렌탈의 해지와 유지 비용을 비교하고, 안내 문자에서 만료일을 찾아 종료 후 12개월간 예상 추가 부담을 계산합니다. 로그인 없이 내 브라우저 안에서만 처리합니다.';
export const SITE_URL = (env('PUBLIC_SITE_URL') ?? 'https://benefit-radar.example.com').replace(/\/$/, '');
export const IS_PRODUCTION = env('SITE_ENV') === 'production';
export const ADSENSE_CLIENT = env('PUBLIC_ADSENSE_CLIENT') ?? null;
// Cloudflare Web Analytics 토큰. 페이지 소스에 그대로 노출되는 공개값이다(비밀값 아님).
// 사이트를 옮기거나 토큰을 교체할 때만 PUBLIC_CF_ANALYTICS_TOKEN 로 덮어쓴다.
export const CF_ANALYTICS_TOKEN = env('PUBLIC_CF_ANALYTICS_TOKEN') ?? '91a566e1c9414221ae8de7d3f495e595';
export const CONTACT_EMAIL = env('PUBLIC_CONTACT_EMAIL') ?? 'contact@example.com';
export const OPERATOR_NAME = '도도 주식회사';
export const OPERATOR_NAME_EN = 'DODO INC';
export const ESTIMATE_NOTICE = '입력한 요금이 12개월 동안 그대로라고 가정한 예상치이며, 실제 청구액과 다를 수 있습니다.';
export const CALENDAR_NOTICE = '저장했다고 알림이 자동으로 오는 것은 아닙니다. 캘린더에 일정을 등록해야 합니다.';

export function absoluteUrl(path: string): string {
  return `${SITE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

export const NAV_LINKS = [
  { href: '/', label: '손실 진단' },
  { href: '/guides', label: '가이드' },
  { href: '/about', label: '소개' },
  { href: '/contact', label: '문의' },
] as const;
