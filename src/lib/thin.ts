// 얇은 공고 페이지 판정 (순수 함수). astro.config.mjs(사이트맵)와 공고 상세(noindex)가 같은 기준을 쓴다.
// 자격·서류·요약 글자 수 합계가 기준 미만이면 독자에게 줄 고유 내용이 부족한 페이지로 본다.
export const THIN_GRANT_MIN_CHARS = 200;

interface ThinLike {
  summary3?: string[];
  eligibility?: string[];
  documents?: string[];
}

export function grantContentLength(g: ThinLike): number {
  return [...(g.eligibility ?? []), ...(g.documents ?? []), ...(g.summary3 ?? [])].join('').replace(/\s+/g, '').length;
}

export function isThinGrant(g: ThinLike): boolean {
  return grantContentLength(g) < THIN_GRANT_MIN_CHARS;
}
