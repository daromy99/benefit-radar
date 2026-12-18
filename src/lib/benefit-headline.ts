// 공고 상세 '지원 내용' 행에 표시할 benefit.headline 정리.
// 원문에서 소제목·기호만 긁혀 온 짧은 값(예: '○ 지원내용', '❍ 지원기준(대상)', '>')은
// 깨진 행으로 보고 숨긴 뒤 summary3 첫 문장으로 대체한다.

export const BROKEN_HEADLINE_MIN_CHARS = 20;

/** 원문 목록에 붙는 기호·글머리표. */
const LEADING_MARKS = /^[\s○❍◯ㅇ>▶▷◈■●□△▲※·•\-–—]+/;

/** '지원내용', '지원대상', '사업개요', '서비스명' 처럼 원문 소제목으로만 쓰이는 말. */
const HEADING_LABEL =
  /^(?:지원|사업|서비스|신청|지급|선정|이용|추진|운영)?(?:내용|대상|대상자|기준|자격|개요|목적|금액|내역|형태|규모|기간|방법|조건|혜택|명|요건|범위|한도|수준|품목|절차|일정|문의처?)$/;

function normalizeHeading(text: string): string {
  return text
    .replace(LEADING_MARKS, '')
    .replace(/^(?:\d+|[가-하])[.)]\s*/, '')
    .replace(/[(\[（][^)\]}）]*[)\]）]/g, '')
    .replace(/[\s:：·•\-–—,./]+/g, '')
    .trim();
}

/**
 * 깨진 '지원 내용' 값인지.
 * - 20자 미만이거나 비어 있음
 * - 기호·원문 소제목만 있음 (예: '○ 지원내용', '❍ 지원기준(대상)', '>')
 */
export function isBrokenBenefitHeadline(headline: string | null | undefined): boolean {
  const text = (headline ?? '').replace(/\s+/g, ' ').trim();
  if (text.length < BROKEN_HEADLINE_MIN_CHARS) return true;
  const heading = normalizeHeading(text);
  if (!heading) return true;
  return HEADING_LABEL.test(heading);
}

export interface BenefitHeadlineSource {
  benefit: { headline?: string | null };
  summary3?: readonly string[];
}

/**
 * 상세 페이지에 보여 줄 '지원 내용'.
 * 정상 headline 이면 그대로, 깨진 값이면 summary3 첫 문장으로 대체한다.
 * 대체할 문장도 없으면 '' (호출 쪽에서 행을 숨긴다).
 */
export function displayBenefitHeadline(g: BenefitHeadlineSource): string {
  const headline = (g.benefit.headline ?? '').replace(/\s+/g, ' ').trim();
  if (!isBrokenBenefitHeadline(headline)) return headline;
  const first = (g.summary3?.[0] ?? '').trim();
  if (first) return first;
  return (g.summary3 ?? []).map((s) => (s ?? '').trim()).find((s) => s.length > 0) ?? '';
}
