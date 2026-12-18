// 같은 출처(same-origin) 요청 판정 — 폼 POST·JSON API 의 CSRF 방어에 쓴다.
//
// 배경(2026-12-19 /admin 로그인 403 회귀):
//   관리자 페이지는 `Referrer-Policy: no-referrer` 로 응답했는데, Chromium(및 Fetch 명세)은
//   no-referrer 문서에서 폼을 POST 하면 `Origin` 헤더를 `null` 로 보낸다.
//   기존 검사(`origin !== new URL(request.url).origin`)는 이 정상적인 같은 출처 제출을
//   `403 잘못된 요청 출처입니다.` 로 막았다(curl 처럼 Referrer-Policy 영향을 받지 않는 클라이언트는 통과).
// → 여기서는 호스트 기준 허용 목록(요청 호스트·siteUrl·www 변형·로컬 개발)으로 출처를 비교하고,
//   `Origin: null` 은 브라우저가 함께 붙이는 `Sec-Fetch-Site: same-origin` 일 때만 통과시킨다.

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1']);

/** 호스트 이름 정규화 — 소문자, 마지막 점 제거, IPv6 대괄호 제거. */
function normalizeHostname(hostname: string): string {
  return hostname
    .trim()
    .toLowerCase()
    .replace(/\.$/, '')
    .replace(/^\[|\]$/g, '');
}

/** URL 문자열(http/https)에서 호스트 이름만 뽑는다. 실패하면 null. */
export function hostnameOfOrigin(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const u = new URL(value);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return normalizeHostname(u.hostname);
  } catch {
    return null;
  }
}

/** Host / X-Forwarded-Host 헤더 값(포트·콤마 목록 포함 가능)에서 호스트 이름을 뽑는다. */
function hostnameOfHostHeader(value: string | null | undefined): string | null {
  const first = (value ?? '').split(',')[0]?.trim();
  if (!first) return null;
  try {
    return normalizeHostname(new URL(`http://${first}`).hostname);
  } catch {
    return null;
  }
}

/**
 * 이 요청에서 "같은 사이트"로 볼 수 있는 호스트 이름 집합.
 * 요청 URL 호스트 + Host / X-Forwarded-Host 헤더 + siteUrl(및 www 변형) + 로컬 개발 호스트.
 * (TLS 종단 프록시 뒤에서 request.url 이 http 여도 Host 헤더의 공개 호스트를 함께 본다)
 */
export function allowedOriginHostnames(request: Request, siteUrl?: string | null): Set<string> {
  const hosts = new Set<string>();
  const add = (h: string | null) => {
    if (h) hosts.add(h);
  };
  try {
    add(normalizeHostname(new URL(request.url).hostname));
  } catch {
    /* 잘못된 URL 은 무시 */
  }
  add(hostnameOfHostHeader(request.headers.get('host')));
  add(hostnameOfHostHeader(request.headers.get('x-forwarded-host')));
  const siteHost = hostnameOfOrigin(siteUrl);
  if (siteHost) {
    add(siteHost);
    // www 변형은 서로 같은 사이트로 취급한다 (www.mybenefitradar.com ↔ mybenefitradar.com).
    add(siteHost.startsWith('www.') ? siteHost.slice(4) : `www.${siteHost}`);
  }
  // 로컬 개발: 포트만 다른 오리진(예: Vite 4321 ↔ Worker 8787)도 같은 출처로 본다.
  for (const h of [...hosts]) {
    if (LOCAL_HOSTNAMES.has(h)) for (const local of LOCAL_HOSTNAMES) hosts.add(local);
  }
  return hosts;
}

export interface SameOriginOptions {
  /** 서비스 대표 URL — 이 호스트와 www 변형을 허용 목록에 더한다. */
  siteUrl?: string | null;
  /** `Origin` 헤더가 아예 없는 비브라우저 요청(curl 등)을 허용할지 (기본 false). */
  allowMissingOrigin?: boolean;
}

/**
 * 요청이 같은 출처에서 왔다고 볼 수 있는지 판정한다.
 * - `Sec-Fetch-Site: cross-site | same-site` 는 즉시 거부 (하위 도메인도 같은 출처가 아니다)
 * - `Origin: null` — Referrer-Policy: no-referrer 문서에서 브라우저가 폼 POST 에 붙여 보낸다.
 *   이때는 `Sec-Fetch-Site: same-origin` 이 있을 때만 통과시킨다.
 * - 그 밖의 Origin 은 http/https 오리진의 호스트가 허용 목록에 있어야 한다
 *   (스킴 차이 http↔https 는 호스트가 같으면 허용 — TLS 종단 프록시·로컬 개발 환경).
 */
export function isSameOriginRequest(request: Request, opts: SameOriginOptions = {}): boolean {
  const { siteUrl = null, allowMissingOrigin = false } = opts;
  const fetchSite = (request.headers.get('sec-fetch-site') ?? '').trim().toLowerCase();
  if (fetchSite === 'cross-site' || fetchSite === 'same-site') return false;

  const origin = request.headers.get('origin');
  if (origin === null) return allowMissingOrigin;
  const trimmed = origin.trim();
  if (trimmed === '' || trimmed.toLowerCase() === 'null') return fetchSite === 'same-origin';

  const host = hostnameOfOrigin(trimmed);
  return host !== null && allowedOriginHostnames(request, siteUrl).has(host);
}
