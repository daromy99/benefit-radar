// 카드 '혜택' 칸의 금액 표기 보조.
// 원천(bizinfo·gov24)의 benefit.amountText 는 대부분 비어 있어, 요약문에서 '명백한 수혜 금액'만 골라낸다.
// 사업비·예산·매출·대출한도 같은 숫자를 혜택 금액처럼 보여 주면 이용자가 오인하므로, 그런 문장은 통째로 버린다.
import type { BenefitType } from './schema';

/** 문장 후보: 마침표·'다/요' 뒤, 닫는 괄호 뒤, 세미콜론 뒤로 자른다. */
function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.다요])\s+|(?<=[)】])\s+|;\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 혜택 문장인지: 지원·지급 같은 수혜 동사가 같은 문장에 있어야 한다. */
const BENEFIT_CUE = /(지원|지급|수당|보조|바우처|장려금|감면|할인|캐시백|포인트|무상|지원금)/;

/** 수혜 금액이 아닌 숫자가 나오는 문장 (사업 규모·자격 기준·금융 한도). */
const NON_BENEFIT_CUE =
  /(사업비|총예산|예산액|매출|매출액|공사금액|소득|재산|자산|대출|융자|보증|투자|분양|상금|평균|임대료|보증금|연봉|월급|자금)/;

/** 금액 바로 앞에 붙는 수량·주기 한정어 (예: '월 110만원', '최대 300만원', '인당 50만원'). */
const AMOUNT_QUALIFIER =
  /(최대|매월|월|연|1인당|인당|가구당|세대당|기업당|업체당|1개사|개사|사업장당|점포당|명당|건당|대당|회당|1회|년간|월간|분기|차수|가구별|세대별|기업별|업체별|인별|개소당|호당)\s*$/;

/** 금액 바로 뒤가 기준선(이하·미만)이면 수혜액이 아니라 자격 요건이다. */
const THRESHOLD_SUFFIX = /^\s*(미만|이하|초과|이상)/;

const AMOUNT_RE = /(\d[\d,]*(?:\.\d+)?)\s*(억|천만|백만|만|천)?\s*원/;

const UNIT_WON: Record<string, number> = { 억: 1e8, 천만: 1e7, 백만: 1e6, 만: 1e4, 천: 1e3 };

/** 개인·기업이 받는 수혜액으로 보기 어려운 규모(30억원 초과)는 사업 예산으로 본다. */
const MAX_BENEFIT_WON = 3_000_000_000;

/** 1000000 → '100만원', 350000000 → '3.5억원', 3000 → '3,000원' */
export function formatKrw(won: number): string {
  if (!Number.isFinite(won) || won <= 0) return '';
  if (won >= 1e8) {
    const tenths = won / 1e7; // 0.1억 단위
    if (Number.isInteger(tenths)) return `${tenths / 10}억원`;
  }
  if (won >= 1e4 && won % 1e4 === 0) return `${(won / 1e4).toLocaleString('ko-KR')}만원`;
  return `${won.toLocaleString('ko-KR')}원`;
}

/** 금액 문자열('5천만원' 등)을 원 단위 숫자로. 해석할 수 없으면 null. */
export function parseKrw(text: string): number | null {
  const m = AMOUNT_RE.exec(text);
  if (!m) return null;
  const value = Number(m[1].replaceAll(',', ''));
  if (!Number.isFinite(value) || value <= 0) return null;
  return value * (UNIT_WON[m[2] ?? ''] ?? 1);
}

interface AmountLike {
  headline?: string | null;
  summary3?: string[];
  benefitTypes?: BenefitType[];
}

/**
 * 요약문에서 '명백한 수혜 금액'을 뽑아 카드 표기용 문자열로 만든다.
 * - 지원·지급 문장에 붙은 금액만, 사업비·예산·매출·대출·보증 문장은 제외
 * - '이하·미만' 같은 기준선 금액 제외, 30억원 초과 제외
 * - 금액 앞의 '월/최대/인당' 같은 한정어는 함께 살린다
 * 못 찾으면 null (카드에서는 '금액은 공고에서 확인'으로 안내).
 */
export function extractBenefitAmount(g: AmountLike): string | null {
  // '금융·대출' 로만 분류된 공고는 한도액이 수혜액처럼 보이므로 보조 추출을 하지 않는다.
  const types = g.benefitTypes ?? [];
  if (types.length > 0 && types.every((t) => t === 'loan')) return null;

  const sentences = [...splitSentences(g.headline ?? ''), ...(g.summary3 ?? []).flatMap(splitSentences)];
  for (const sentence of sentences) {
    if (!BENEFIT_CUE.test(sentence)) continue;
    if (NON_BENEFIT_CUE.test(sentence)) continue;
    const m = AMOUNT_RE.exec(sentence);
    if (!m) continue;
    const after = sentence.slice(m.index + m[0].length);
    if (THRESHOLD_SUFFIX.test(after)) continue;
    const won = parseKrw(m[0]);
    if (won === null || won > MAX_BENEFIT_WON) continue;
    const before = sentence.slice(Math.max(0, m.index - 12), m.index);
    // '기업 당' 처럼 벌어진 한정어도 알아본다.
    const qualifier = AMOUNT_QUALIFIER.exec(before.replace(/\s+/g, ''))?.[1] ?? '';
    const amount = formatKrw(won);
    if (!amount) continue;
    return qualifier ? `${qualifier} ${amount}` : amount;
  }
  return null;
}
