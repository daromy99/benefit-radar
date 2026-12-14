// 공식 원문 링크 보정 (순수 함수).
// 정부24 공고의 sourceUrl 이 통합 메인(https://www.gov.kr/portal/main)으로 저장된 경우가 많아,
// 그 경우 서비스 ID 기반 상세 URL 로 복구한다. content JSON 은 다시 쓰지 않고 표시 시점에만 보정한다.
export interface SourceLinkLike {
  source: string;
  sourceId: string;
  sourceUrl?: string | null;
  applyUrl?: string | null;
}

/** https://www.gov.kr/portal/main (끝 슬래시·쿼리·해시 변형 포함) */
const GOV24_MAIN = /^https?:\/\/(?:www\.)?gov\.kr\/portal\/main\/?(?:[?#].*)?$/i;

export function gov24DetailUrl(sourceId: string): string {
  return `https://www.gov.kr/portal/rcvfvrSvc/dtlEx/${encodeURIComponent(sourceId)}`;
}

/** 수집기 폴백용: 상세조회URL 이 비었거나 portal main 이면 true. */
export function isGov24MainUrl(url: string | null | undefined): boolean {
  const u = (url ?? '').trim();
  return u === '' || GOV24_MAIN.test(u);
}

/** 공식 원문(상세) URL. applyUrl 은 건드리지 않는다 (CTA 에서 호출 쪽이 applyUrl 을 우선한다). */
export function officialSourceUrl(g: SourceLinkLike): string {
  if (g.source === 'gov24' && isGov24MainUrl(g.sourceUrl)) return gov24DetailUrl(g.sourceId);
  return g.sourceUrl ?? '';
}
