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
  /(사업비|총예산|예산액|매출|매출액|공사금액|소득|재산|자산|대출|융자|보증|투자|분양|매매|상금|평균|연봉|월급|자금)/;

/** 보증금·임대료·월세 자체가 주거 지원 맥락이다. '보증' 큐에 걸리지 않게 검사 전에 뺀다 (금융 보증·매매·분양가는 NON_BENEFIT_CUE 가 계속 제외). */
const RENT_WORD_G = /(임대보증금|(?<!재단|신용|특례)보증금(?!액)|임대료|월세|입주비)/g;

/** 이용자가 내는 돈(비용 전가) 표현. 그 표현 곁의 금액·비율만 후보에서 빼고, 문장의 다른 지원 금액은 살린다. */
const COST_SHIFT = '(?:본인\\s*부담|자기\\s*부담|자부담|예치금|수강료)(?:금)?';
const COST_BEFORE_RE = new RegExp(COST_SHIFT + '([^\\d]{0,6})$');
/** 표현과 금액 사이에 조사(을·를·에)가 끼면 '본인부담금을 최대 60만원 지원'처럼 부담금 자체가 지원 대상이다. */
function isCostBefore(before: string): boolean {
  const m = COST_BEFORE_RE.exec(before);
  return !!m && !/[을를에]/.test(m[1]);
}
/** 부담금 곁의 금액이라도 바로 뒤(같은 절)에 수혜 동사가 오면 부담금 자체가 지원 대상이다. */
const BENEFIT_VERB_NEAR = /^[^,;.며고]{0,24}?(지원|지급|보조|면제|감면)/;
const COST_AFTER = new RegExp('^[\\s을를은는이가]{0,3}' + COST_SHIFT);

/** 보증금·임대료 같은 비용성 금액이 '혜택'이려면 금액 바로 뒤에 지원·환급·보전이 붙어야 한다. */
const SUPPORT_DIRECT = /^\s*(?:이내|한도|상당)?\s*(?:을|를|은|는|의|까지)?\s*(?:전액\s*|최대\s*)?(지원|환급|보전|보조|지급)/;
const SUPPORT_WORD = /(지원|환급|보전|지급|보조)/;

/** '최대 N%' 비율 지원에서 제외할 이자·금리 맥락. */
const RATE_CUE = /(이자율|금리)/;
const PERCENT_RE = /최대\s*(\d{1,3}(?:\.\d+)?)\s*%/;

/** 금액 바로 앞에 붙는 수량·주기 한정어 (예: '월 110만원', '최대 300만원', '인당 50만원'). */
const AMOUNT_QUALIFIER =
  /(임대보증금|보증금|임대료|월세|입주비|최대|매월|월|연|1인당|인당|가구당|세대당|기업당|업체당|1개사|개사|사업장당|점포당|명당|건당|대당|회당|1회|년간|월간|분기|차수|가구별|세대별|기업별|업체별|인별|개소당|호당)\s*$/;

/** 금액 바로 뒤가 기준선(이하·미만)이면 수혜액이 아니라 자격 요건이다. */
const THRESHOLD_SUFFIX = /^\s*(미만|이하|초과|이상)/;

/** 금액 바로 뒤 '한도'(상한). '한도액'·'대출 한도' 같은 금융 맥락은 NON_BENEFIT_CUE 와 (?!액) 로 제외. */
const LIMIT_SUFFIX = /^\s*한도(?!액)/;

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
  title?: string | null;
  headline?: string | null;
  summary3?: string[];
  benefitTypes?: BenefitType[];
}

/** 금액이 없을 때 그대로 보여 줄 비금액 혜택 표현. 앞에서부터 먼저 맞는 것을 쓴다. */
const LABEL_RULES: Array<{ re: RegExp; label?: string }> = [
  { re: /(?:거주|주거)\s*공간\s*(?:을\s*)?(?:제공|지원)/, label: '주거 공간 제공' },
  { re: /(?:무상|무료)\s*(?:대여|제공|지원|이용권|이용)|전액\s*(?:지원|무료)|이용권|바우처/ },
  { re: /입주\s*공간|사무\s*공간/, label: '입주 공간 제공' },
  { re: /공공\s*임대|주거비/, label: '주거 지원' },
  { re: /전시회|박람회/, label: '전시회 참가 지원' },
  { re: /학습비|교육비/, label: '교육비 지원' },
  { re: /교육|아카데미|컨설팅/, label: '교육·컨설팅 제공' },
  { re: /인턴십|일자리/, label: '일자리 지원' },
  { re: /정착\s*지원/, label: '정착 지원' },
  { re: /냉난방|시설/, label: '시설·장비 지원' },
  { re: /시술비|의료비/, label: '의료비 지원' },
  { re: /수출\s*보험료|보험료\s*지원/, label: '보험료 지원' },
  { re: /법률\s*상담|법률\s*지원/, label: '법률상담 지원' },
  { re: /판로|마케팅|홍보\s*지원|패션위크/, label: '판로·홍보 지원' },
  { re: /마이데이터|데이터\s*활용|디지털\s*전환/, label: '디지털 지원' },
  { re: /착한가격|골목형\s*상점가|상점가|전통시장/, label: '상점가 지원' },
  { re: /의료기기|기기\s*구입|장비\s*구입/, label: '장비 지원' },
  { re: /창업\s*자금|사업화\s*자금|창업\s*지원금/, label: '창업 자금 지원' },
  { re: /창업/, label: '창업 지원' },
  { re: /지원/, label: '지원 사업' },
];

/** 규칙에 안 걸릴 때 benefitTypes 로 정하는 기본 문구 (앞에서부터 먼저 맞는 것). */
const TYPE_DEFAULT_LABELS: Array<[BenefitType, string]> = [
  ['housing', '주거 지원'],
  ['voucher', '교육·바우처 지원'],
  ['startup', '창업 지원'],
  ['cash', '현금·환급 지원'],
];

/** 금액이 없어도 혜택임을 알 수 있는 표현을 찾는다 (예: '무상 대여'). 없으면 null. */
export function extractBenefitLabel(g: AmountLike): string | null {
  const text = [g.title ?? '', g.headline ?? '', ...(g.summary3 ?? [])].join(' ').replace(/\s+/g, ' ');
  for (const rule of LABEL_RULES) {
    const m = rule.re.exec(text);
    if (m) return rule.label ?? m[0].replace(/\s+/g, ' ');
  }
  const types = g.benefitTypes ?? [];
  for (const [type, label] of TYPE_DEFAULT_LABELS) if (types.includes(type)) return label;
  return null;
}

export interface BenefitParts {
  /** 실제 수혜 금액 (예: '최대 연 10만원'). */
  amount: string | null;
  /** 금액이 없을 때의 비금액 혜택 라벨 (예: '무상 대여'). */
  label: string | null;
  /** 혜택에서 뺀 이용자 부담 금액 (예: '보증금 50만원 · 월 1만원'). 입주 비용 맥락이 없으면 null. */
  cost: string | null;
}

/**
 * 혜택 표기용 파생값을 한 번에 계산한다 (공고당 1회 — grant-index 의 캐시에서 호출).
 * - amount: 수혜 금액. 보증금·임대료·월세·입주비는 지원·환급·보전이 붙지 않으면 혜택에서 제외한다.
 * - cost: 제외한 비용성 금액 보존 ('입주 부담' 줄).
 * - label: 금액이 없을 때 쓰는 '무상 대여' 같은 표현.
 */
export function extractBenefit(g: AmountLike): BenefitParts {
  const { amount, cost } = scan(g, true);
  return { amount, label: extractBenefitLabel(g), cost };
}

/**
 * 요약문에서 '명백한 수혜 금액'을 뽑아 카드 표기용 문자열로 만든다.
 * - 지원·지급 문장에 붙은 금액만, 사업비·예산·매출·대출·보증 문장은 제외
 * - '이하·미만' 같은 기준선 금액 제외, 30억원 초과 제외
 * - 금액 앞의 '월/최대/인당' 같은 한정어는 함께 살린다
 * 못 찾으면 null (카드에서는 '금액은 공고에서 확인'으로 안내).
 * (보증금·임대료를 비용으로 가르는 새 규칙은 extractBenefit 에서만 적용한다.)
 */
export function extractBenefitAmount(g: AmountLike): string | null {
  return scan(g, false).amount;
}

function scan(g: AmountLike, splitCost: boolean): { amount: string | null; cost: string | null } {
  // '금융·대출' 로만 분류된 공고는 한도액이 수혜액처럼 보이므로 보조 추출을 하지 않는다.
  const types = g.benefitTypes ?? [];
  if (types.length > 0 && types.every((t) => t === 'loan')) return { amount: null, cost: null };

  let amount: string | null = null;
  let cost: string | null = null;
  const sentences = [...splitSentences(g.headline ?? ''), ...(g.summary3 ?? []).flatMap(splitSentences)];
  for (const sentence of sentences) {
    if (amount !== null && (!splitCost || cost !== null)) break;
    if (NON_BENEFIT_CUE.test(sentence.replace(RENT_WORD_G, ' '))) continue;

    const { found, costs } = collectAmounts(sentence, splitCost);
    if (cost === null && costs.length > 0) cost = formatCost(costs);
    if (amount !== null || !BENEFIT_CUE.test(sentence)) continue;

    if (found.length > 0) {
      const texts = found.map((f) => (f.qualifier ? `${f.qualifier} ${f.text}` : f.text));
      // 서로 다른 주거 비용 항목(보증금 + 임대료·월세)일 때만 결합. 그 외 금액이 여럿이면 첫 금액만.
      if (found.length >= 2 && found[0].rent && found[1].rent && found[0].rent !== found[1].rent) {
        const joined = `${texts[0]} · ${texts[1]}`;
        if (joined.length <= 24) {
          amount = joined;
          continue;
        }
      }
      amount = texts[0];
      continue;
    }
    const pct = PERCENT_RE.exec(sentence);
    const pctBefore = pct ? sentence.slice(Math.max(0, pct.index - 12), pct.index) : '';
    if (
      pct &&
      !RATE_CUE.test(sentence) &&
      (!isCostBefore(pctBefore) || BENEFIT_VERB_NEAR.test(sentence.slice(pct.index + pct[0].length))) &&
      !COST_AFTER.test(sentence.slice(pct.index + pct[0].length)) &&
      !THRESHOLD_SUFFIX.test(sentence.slice(pct.index + pct[0].length))
    ) {
      const n = Number(pct[1]);
      if (n > 0 && n <= 100) amount = `최대 ${pct[1]}%`;
    }
  }
  return { amount, cost };
}

/** '보증금 50만원 · 월 1만원' — 앞의 두 항목만, 너무 길면 첫 항목만. */
function formatCost(costs: FoundAmount[]): string {
  const texts = costs.map((f) => (f.qualifier ? `${f.qualifier} ${f.text}` : f.text));
  if (texts.length >= 2) {
    const joined = `${texts[0]} · ${texts[1]}`;
    if (joined.length <= 28) return joined;
  }
  return texts[0];
}

interface FoundAmount {
  text: string;
  qualifier: string;
  /** 직전 주거 비용 항목: 보증금류 'deposit' / 임대료·월세 'rent' / 없음 ''. */
  rent: '' | 'deposit' | 'rent';
}

/**
 * 문장 안의 금액을 모은다. 기준선·초과 금액은 건너뛴다.
 * splitCost 이면 지원·환급·보전이 붙지 않은 보증금·임대료·월세·입주비 금액은 found 대신 costs 로 보낸다.
 */
function collectAmounts(sentence: string, splitCost: boolean): { found: FoundAmount[]; costs: FoundAmount[] } {
  const found: FoundAmount[] = [];
  const costs: FoundAmount[] = [];
  const re = new RegExp(AMOUNT_RE.source, 'g');
  let prevEnd = 0;
  for (let m = re.exec(sentence); m; m = re.exec(sentence)) {
    const end = m.index + m[0].length;
    const after = sentence.slice(end);
    // 기준선·초과 금액은 그 금액만 건너뛴다.
    const won = parseKrw(m[0]);
    const text = won === null || won > MAX_BENEFIT_WON || THRESHOLD_SUFFIX.test(after) ? '' : formatKrw(won);
    if (!text) {
      prevEnd = end;
      continue;
    }
    const before = sentence.slice(Math.max(prevEnd, m.index - 12), m.index);
    // '기업 당' 처럼 벌어진 한정어도 알아본다.
    let qualifier = AMOUNT_QUALIFIER.exec(before.replace(/\s+/g, ''))?.[1] ?? '';
    const rentMatch = [...before.matchAll(RENT_WORD_G)].pop();
    const rentWord = rentMatch?.[1];
    const rent = rentWord ? (rentWord.includes('보증금') ? 'deposit' : 'rent') : '';
    // '100만원 이내로 지원'·'10만원 한도' 는 상한 표현이므로 '최대'를 붙인다 (비용 항목은 제외).
    // ('월 10만원 이내' 처럼 한정어가 이미 있는 '이내' 는 기존 표기 '월 10만원' 을 유지한다.)
    if (!rent && qualifier !== '최대') {
      if (LIMIT_SUFFIX.test(after)) qualifier = qualifier ? `최대 ${qualifier}` : '최대';
      else if (!qualifier && /^\s*이내/.test(after)) qualifier = '최대';
    }
    prevEnd = end;
    // 자부담·수수료 같은 비용 전가 표현에 붙은 금액만 건너뛴다.
    if ((isCostBefore(before) || COST_AFTER.test(after)) && !BENEFIT_VERB_NEAR.test(after)) continue;
    const item: FoundAmount = { text, qualifier, rent };
    if (splitCost && rent) {
      const betweenWordAndAmount = before.slice((rentMatch?.index ?? 0) + (rentWord?.length ?? 0));
      const supported = SUPPORT_DIRECT.test(after) || SUPPORT_WORD.test(betweenWordAndAmount);
      if (!supported) {
        costs.push(item);
        continue;
      }
    }
    found.push(item);
  }
  return { found, costs };
}
