// 원천 텍스트 → 구조화 필드 정규화 (순수 함수).
import { todayKST, isValidYmd } from '../../src/lib/date';
import type { Audience, BenefitType, Period, Region } from '../../src/lib/schema';
import { isExplicitlyClosedText, isPastYearText } from '../../src/lib/status';

export function stripHtml(s: string): string {
  return s
    .replace(/\r\n?/g, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&amp;', '&')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

/** 줄바꿈·글머리표 기준으로 항목 분리. */
export function splitLines(text: string, limit = 12): string[] {
  return text
    .split(/\r?\n|[○●•▶▪■□◦]/)
    .map((s) => s.replace(/^[\s\-·*]+/, '').trim())
    .filter(Boolean)
    .slice(0, limit);
}

// ---------- 기간 ----------

const DATE_RE = /(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})|(?<!\d)(20\d{2})(\d{2})(\d{2})(?!\d)/g;

// 두 자리 연도(20YY 보정) 날짜 표기. 왼쪽부터 토큰 단위로 읽어 기존 4자리 연도 날짜·YYYYMMDD를
// 먼저 통째로 소비한다('2026. 11. 30. 23:59'의 '11. 30. 23' 같은 조각을 두 자리 연도로 오인 방지).
// - 아포스트로피로 연도임을 밝힌 형태: '26.7.1. / ’25. 12. 29. / '26년 7월 1일
// - 따옴표 없이 점으로 구분한 전체 날짜: 26.9.1. (20~39년만 허용해 조항·버전 번호와 구분)
const DATED_TOKEN_RE =
  /(?:20\d{2})\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}|(?<!\d)20\d{2}\d{2}\d{2}(?!\d)|['’‘ʼ]\s*(\d{2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})(?!\d)|['’‘ʼ]\s*(\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일|(?<![\d.'’‘ʼ])((?:2\d|3\d))\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})(?!\d)/g;

// '2026. 3. 3. ~ 4. 6.'처럼 종료일이 월.일만 쓴 기간은 시작일의 연도를 물려준다(연말을 넘으면 +1년).
const RANGE_END_RE =
  /(20\d{2})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\.?\s*(?:\([^)]{1,4}\))?\s*[~∼～]\s*(\d{1,2})\s*\.\s*(\d{1,2})(?!\d)/g;

/** 추출용 사본에서 두 자리 연도를 4자리(20YY)로 펼치고, 연도 없는 종료일에 시작 연도를 채운다. */
function expandShortYearDates(text: string): string {
  const expanded = text.replace(DATED_TOKEN_RE, (m, qy, qm, qd, ny, nm, nd, by, bm, bd) => {
    if (qy) return `20${qy}.${qm}.${qd}`;
    if (ny) return `20${ny}.${nm}.${nd}`;
    if (by) return `20${by}.${bm}.${bd}`;
    return m;
  });
  return expanded.replace(RANGE_END_RE, (_m, sy, sm, sd, em, ed) => {
    const rollsOver = Number(em) * 100 + Number(ed) < Number(sm) * 100 + Number(sd);
    return `${sy}.${sm}.${sd} ~ ${rollsOver ? Number(sy) + 1 : sy}.${em}.${ed}`;
  });
}

export function extractDates(text: string): string[] {
  const out: string[] = [];
  for (const m of expandShortYearDates(text).matchAll(DATE_RE)) {
    const [y, mo, d] = m[1] ? [m[1], m[2], m[3]] : [m[4], m[5], m[6]];
    const ymd = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
    if (isValidYmd(ymd)) out.push(ymd);
  }
  return out;
}

// "신청 불필요 / 자동 적용" 계열 표현 (공백 제거 후 비교). 실데이터 전수 점검으로 고른 패턴이며,
// '신청기간 없음'·'신청시기 없음'·'해당없음'·'모집 계획 없음'은 신청이 필요 없다는 뜻이 아니므로 넣지 않는다.
const NO_APPLY_PATTERNS: RegExp[] = [
  /신청(을|이)?(불필요|불요|필요없|없이|없음)/, // 신청불필요·신청불요·신청필요없음·신청없이·신청없음
  /신청절차(가|는)?(필요)?없/, // 신청절차가 없음·별도의 신청절차가 필요없음
  /(별도|개인)(의|이하는)?신청(이)?(필요)?(없|불필요|불요)/, // 별도신청없음·개인신청불필요
  /자동(으로|적으로)?(지급|가입|적용|제공|선정)/, // 자동지급·자동가입·자동적으로 제공
  /직권지급/,
];

/** 원문 기한 텍스트가 "별도 신청 불필요(자동 적용)"를 뜻하는지. */
export function isNoApplyText(text: string | null | undefined): boolean {
  const t = (text ?? '').replace(/\s+/g, '');
  return t !== '' && NO_APPLY_PATTERNS.some((re) => re.test(t));
}

/**
 * 엣지케이스 #1: 날짜가 아닌 기간 표현(상시/예산소진/별도 공지)을 보존.
 * - "접수 마감·마감완료"처럼 이미 마감된 문구는 예산소진·선착순·상시보다 먼저 판정해 kind 'closed' 로 둔다.
 * - 지난 연도(예: 2027년에 본 "2026년 선착순")만 적힌 문구도 마감으로 본다 (today 기준·KST 날짜).
 */
export function parsePeriod(text: string | null | undefined, today: string = todayKST()): Period {
  const rawText = (text ?? '').trim();
  const base = { startDate: null, endDate: null, rawText };
  if (!rawText) return { kind: 'unknown', ...base };

  const isNoApply = isNoApplyText(rawText);
  const noApply = isNoApply ? { noApply: true } : {};
  const closed = { kind: 'closed' as const, ...base, ...noApply };
  if (isExplicitlyClosedText(rawText)) return closed;
  const dates = extractDates(rawText);
  if (dates.length >= 2) {
    let [start, end] = [dates[0], dates[1]];
    if (end < start) [start, end] = [end, start];
    return { kind: 'fixed', startDate: start, endDate: end, rawText, ...noApply };
  }
  const pastYearOnly = isPastYearText(rawText, today);
  if (/예산\s*(범위|소진)|소진\s*시|선착순|자금\s*소진/.test(rawText)) {
    return pastYearOnly ? closed : { kind: 'budget', ...base, ...noApply };
  }
  // 신청이 필요 없는 혜택은 사실상 상시 적용 → 날짜가 없으면 '상시'로 묶고 원문은 그대로 보존
  if (/상시|연중|수시|365/.test(rawText) || (isNoApply && dates.length === 0)) {
    return pastYearOnly ? closed : { kind: 'always', ...base, ...noApply };
  }
  if (dates.length === 1) {
    const startOnly = /부터|시작|오픈/.test(rawText) && !/까지|마감/.test(rawText);
    return startOnly
      ? { kind: 'fixed', startDate: dates[0], endDate: null, rawText, ...noApply }
      : { kind: 'fixed', startDate: null, endDate: dates[0], rawText, ...noApply };
  }
  if (pastYearOnly) return closed;
  return { kind: 'unknown', ...base };
}

// ---------- 지역 ----------

const REGION_PREFIX: Array<[RegExp, Region]> = [
  [/^전국|^전\s?지역|^중앙/, '전국'],
  [/^서울/, '서울'],
  [/^부산/, '부산'],
  [/^대구/, '대구'],
  [/^인천/, '인천'],
  [/^광주/, '광주'],
  [/^대전/, '대전'],
  [/^울산/, '울산'],
  [/^세종/, '세종'],
  [/^경기/, '경기'],
  [/^강원/, '강원'],
  [/^충청?북|^충북/, '충북'],
  [/^충청?남|^충남/, '충남'],
  [/^전라?북|^전북/, '전북'],
  [/^전라?남|^전남/, '전남'],
  [/^경상?북|^경북/, '경북'],
  [/^경상?남|^경남/, '경남'],
  [/^제주/, '제주'],
];

/**
 * 전남광주통합특별시(옛 전라남도 + 광주광역시). 필터 지역은 기존 '전남'/'광주'를 유지하고 아래처럼 나눈다.
 * - 광주 자치구(동·서·남·북·광산구) → 광주
 * - 그 밖의 시·군 → 전남
 * - 시·군·구 정보가 없으면(통합시·교육청 전체 대상) → 전남 + 광주
 */
const GWANGJU_DISTRICT_RE = /(광산구|동구|서구|남구|북구)/;
function mergedJeonnamGwangju(first: string, second: string | undefined): Region[] | null {
  if (!/^(전남광주|광주전남)/.test(first)) return null;
  const rest = first.replace(/^(전남광주|광주전남)(통합)?(특별시)?/, '');
  if (GWANGJU_DISTRICT_RE.test(rest) || (second && /^(광산구|동구|서구|남구|북구)$/.test(second))) return ['광주'];
  if (second && /^[가-힣]+(시|군)$/.test(second)) return ['전남'];
  return ['전남', '광주'];
}

/** 각 구간의 첫 단어로 시·도를 판정 (경기 '광주시' 가 광주광역시로 오인되지 않도록). */
export function mapRegions(text: string | null | undefined): { regions: Region[]; regionDetail: string | null } {
  const t = (text ?? '').trim();
  if (!t) return { regions: ['전국'], regionDetail: null };
  const regions: Region[] = [];
  let detail: string | null = null;
  const segments = t.split(/[,;/·|]+/).map((s) => s.trim()).filter(Boolean);
  segments.forEach((seg, i) => {
    const [first, second] = seg.split(/\s+/);
    const merged = mergedJeonnamGwangju(first, second);
    if (merged) {
      for (const r of merged) if (!regions.includes(r)) regions.push(r);
      if (i === 0 && second && /^[가-힣]+(시|군|구)$/.test(second)) detail = second;
      return;
    }
    const hit = REGION_PREFIX.find(([re]) => re.test(first));
    if (hit && !regions.includes(hit[1])) regions.push(hit[1]);
    if (i === 0 && second && /^[가-힣]+(시|군|구)$/.test(second)) detail = second;
  });
  return { regions: regions.length ? regions : ['전국'], regionDetail: detail };
}

// ---------- 대상 / 유형 ----------

const AUDIENCE_RULES: Array<[RegExp, Audience]> = [
  [/직장인|근로자|재직|근로소득/, 'worker'],
  [/소상공인|자영업|사업자|중소기업/, 'business'],
  [/예비\s?창업/, 'founder'],
  [/영유아|양육|출산|육아|학부모|임산부|자녀/, 'parent'],
  [/청년/, 'youth'],
  [/어르신|노인|시니어|고령|노년/, 'senior'],
];

export function mapAudiences(text: string | null | undefined): Audience[] {
  const t = text ?? '';
  return AUDIENCE_RULES.filter(([re]) => re.test(t)).map(([, a]) => a);
}

/**
 * 주거(임대주택·입주자 모집 등) 판정. 맨 '임대'·'임차료'는 농기계/장비/상가 임대와 겹치므로 쓰지 않는다.
 * 창업 키워드가 명시되지 않으면 'startup' 으로 분류하지 않는 규칙에도 같은 정규식을 쓴다.
 */
const HOUSING_RE = /주택|주거|월세|전세|입주자\s?모집|기숙사|쉐어하우스|셰어하우스|행복주택|공공임대|국민임대|매입임대|전세임대|영구임대|집수리|빈집/;

// 순서가 BENEFIT_TYPES(cash, voucher, loan, housing, startup) 와 같아야 출력 순서가 일정하다.
const BENEFIT_RULES: Array<[RegExp, BenefitType]> = [
  [/현금|수당|지원금|환급|장려금|축하금|보조금|급여|주거비|월세|임차료/, 'cash'],
  [/바우처|교육|훈련|쿠폰|포인트|이용권|보육료/, 'voucher'],
  [/대출|융자|금융|보증|이차보전|자금/, 'loan'],
  [HOUSING_RE, 'housing'],
  // 맨 '보육'·'입주'는 어린이집 보육, 임대주택 입주자 모집과 겹치므로 기업 맥락일 때만 창업으로 본다.
  [/창업|사업화|스타트업|벤처|입주\s?기업|(?:기업|센터|공간|사무실|오피스)\s?입주/, 'startup'],
];

const EXPLICIT_STARTUP_RE = /창업|사업화|스타트업|벤처/;

export function mapBenefitTypes(text: string | null | undefined): BenefitType[] {
  const t = text ?? '';
  const housingOnly = HOUSING_RE.test(t) && !EXPLICIT_STARTUP_RE.test(t);
  return BENEFIT_RULES.filter(([re, b]) => re.test(t) && !(b === 'startup' && housingOnly)).map(([, b]) => b);
}

// ---------- 금액 ----------

const UNIT: Record<string, number> = { 억: 1e8, 천만: 1e7, 백만: 1e6, 만: 1e4, 천: 1e3 };
const MONEY_RE = /((?:\d[\d,]*(?:\.\d+)?\s*(?:억|천만|백만|만|천)?\s*)+)원/g;

/** "최대 1억 5천만원" → 150000000. 여러 금액이 있으면 최댓값. 없으면 null. */
export function parseAmount(text: string | null | undefined): number | null {
  if (!text) return null;
  let max: number | null = null;
  for (const m of text.matchAll(MONEY_RE)) {
    let sum = 0;
    for (const g of m[1].matchAll(/(\d[\d,]*(?:\.\d+)?)\s*(억|천만|백만|만|천)?/g)) {
      const n = Number(g[1].replaceAll(',', ''));
      if (Number.isNaN(n)) continue;
      sum += n * (g[2] ? UNIT[g[2]] : 1);
    }
    if (sum > 0 && (max === null || sum > max)) max = Math.round(sum);
  }
  return max;
}
