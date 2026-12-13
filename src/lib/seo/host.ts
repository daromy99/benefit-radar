// 호스트 기준 색인 가드 (순수 함수 — 테스트에서 그대로 검사한다).
//
// 배경: Workers Static Assets 는 같은 dist 를 커스텀 도메인과 `<worker>.<account>.workers.dev`
// 양쪽에서 서빙한다. 정적 HTML 의 <meta name="robots"> 는 빌드 값이라 호스트별로 달라질 수 없으므로,
// 본도메인이 아닌 호스트(workers.dev·프리뷰)는 응답 헤더 `X-Robots-Tag` 로 색인을 막는다.
// (정적 페이지는 `public/_headers` 의 호스트 규칙이, Worker 가 처리하는 /api·/mcp·/admin 은 이 함수가 맡는다)
import { DEFAULT_SITE_URL } from '../subscribe/mail';

/** 색인 금지 응답에 붙이는 값. nofollow 까지 걸어 링크를 따라 색인을 넓히지 못하게 한다. */
export const NOINDEX_TAG = 'noindex, nofollow';

/** URL 문자열에서 호스트만 뽑는다 (실패하면 빈 문자열). */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** 요청 Host 헤더 값 정규화 — 소문자, 포트·마지막 점 제거. */
function normalizeHost(hostname: string): string {
  return hostname
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, '')
    .replace(/\.$/, '');
}

/**
 * 이 호스트로 서빙되는 페이지를 검색엔진에 노출해도 되는가.
 * 본도메인(SITE_URL 의 호스트)과 `www.` 변형만 true. workers.dev·프리뷰·로컬은 false.
 */
export function isIndexableHost(hostname: string, siteUrl: string = DEFAULT_SITE_URL): boolean {
  const canonical = hostOf(siteUrl);
  const host = normalizeHost(hostname);
  if (!canonical || !host) return false;
  return host === canonical || host === `www.${canonical}`;
}

/** 본문을 그대로 둔 채 응답 헤더만 바꿔 새 Response 를 만든다 (204·304 는 본문이 없어야 한다). */
function withHeaders(response: Response, headers: Headers): Response {
  const nullBody = response.status === 204 || response.status === 304;
  return new Response(nullBody ? null : response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/**
 * 본도메인이 아닌 호스트로 들어온 응답에 `X-Robots-Tag: noindex, nofollow` 를 붙인다.
 * 본도메인 응답은 헤더를 건드리지 않고 그대로 돌려준다.
 */
export function withHostNoindex(response: Response, hostname: string, siteUrl?: string): Response {
  if (!normalizeHost(hostname)) return response;
  if (isIndexableHost(hostname, siteUrl)) return response;
  const headers = new Headers(response.headers);
  headers.set('x-robots-tag', NOINDEX_TAG);
  return withHeaders(response, headers);
}
