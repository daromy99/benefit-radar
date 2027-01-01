// 안내 문자 붙여넣기 진단. 정규식만 쓰고 브라우저 밖으로 아무것도 보내지 않는다.
//
// 원칙
//  1. 개인정보를 가린 글자에서만 값을 찾는다. 원문은 어디에도 저장하지 않는다.
//  2. 여기서는 ‘후보’ 만 만든다. 여러 개이거나 추정이 섞이면 이용자가 고르기 전까지 확정하지 않는다.
import { addDays, diffDays, isValidYmd } from '../date';
import { LIMITS, isItemDate } from './validate';
import { LEAK_KINDS, type LeakKind } from './types';

export const MAX_SMS = 2000;

// ---------- 개인정보 가리기 ----------

/** 전각 숫자와 여러 모양의 하이픈을 맞춘다. 가리기 규칙을 우회하지 못하게 먼저 한다. */
function normalize(text: string): string {
  return text
    .replace(/[０-９．，－／：]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/[\u00a0\u2000-\u200a\u3000]/g, ' ')
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '');
}

const stars = (s: string) => '*'.repeat(Math.min(8, Math.max(4, s.length)));

const RESIDENT = /(?<!\d)\d{6} ?- ?[1-8]\d{6}(?!\d)/g;
/** 휴대전화·지역번호·070·050·080. 대표번호(1588-0000 등)는 개인정보가 아니라서 그대로 둔다. */
const PHONE = /(?<!\d)(\+82[-. )]*\d{1,2}|0(?:1[016789]|2|[3-6][1-5]|70|80|50\d?))[-. )]*\d{3,4}[-. ]*\d{4}(?!\d)/g;
/** ‘계약번호: 12-345’ 처럼 이름표가 붙은 번호. 띄어 쓴 숫자도 잇되 뒤따르는 날짜·금액은 먹지 않는다. */
const LABELED =
  /((?:계약|가입|고객|회원|계좌|카드|청구|납부자?|관리|주문|접수|증권|서비스|주민(?:등록)?|외국인(?:등록)?|사업자(?:등록)?) ?(?:관리 ?)?(?:번호|넘버|No\.?|ID|아이디)(?:는|은|가|이)? ?[:=]? ?[([<]? ?)((?=[A-Za-z*-]*\d)[A-Za-z0-9*][A-Za-z0-9*-]{2,}(?![A-Za-z0-9*-]|[년월원])(?: \d{2,}(?!\d|[,.\-/]\d| ?(?:년|월|일|원|개|만)))*)/gi;
const CARD = /(?<!\d)\d{4}(?:[ -]\d{4}){3}(?!\d)/g;
/** 이름표가 없어도 9자리 이상 이어진 번호는 계좌·계약번호로 보고 가린다. */
const LONG = /(?<![\d*])\d[\d-]{7,}\d(?!\d|,\d|원)/g;
const DATE_LIKE = /(?<!\d)20\d{2}-\d{1,2}-\d{1,2}(?!\d)|^20\d{6}(?:-20\d{6})?$/;

export function maskPersonal(text: string): string {
  return normalize(text)
    .replace(RESIDENT, '******-*******')
    .replace(PHONE, (_m, prefix: string) => `${prefix}-****-****`)
    .replace(LABELED, (_m, label: string, value: string) => label + stars(value))
    .replace(CARD, '****-****-****-****')
    .replace(LONG, (m) => (m.replaceAll('-', '').length < 9 || DATE_LIKE.test(m) ? m : stars(m)));
}

// ---------- 후보 찾기 ----------

/** 날짜 앞뒤 말로 짐작한 뜻. end: 마지막 날, start: 새 요금·결제가 시작되는 날 */
export type DateRole = 'end' | 'start' | null;

export interface DateCandidate {
  ymd: string;
  role: DateRole;
  /** 문자에 네 자리 연도가 없어 추정했는지 */
  yearGuessed: boolean;
  context: string;
}

export interface AmountCandidate {
  value: number;
  monthly: boolean;
  context: string;
}

export interface SmsAnalysis {
  /** 개인정보를 가린 본문. 화면에는 이것만 보여 준다. */
  masked: string;
  dates: DateCandidate[];
  amounts: AmountCandidate[];
  /** 본문에 단서가 있는 종류 */
  kinds: LeakKind[];
  /** 단서가 분명하고 하나뿐일 때만. 아니면 null */
  sureKind: LeakKind | null;
  keywords: string[];
  /** 서비스명 입력칸에 미리 넣을 말 (없으면 빈 문자열) */
  name: string;
}

const pad = (n: number | string) => String(n).padStart(2, '0');

/** 후보 앞뒤의 말. 옆 날짜·금액이 중간에 잘려 다른 값처럼 보이지 않게 띄어쓰기에서 끊는다. */
function snippet(text: string, start: number, end: number): string {
  let from = Math.max(0, start - 14);
  let to = Math.min(text.length, end + 14);
  while (from > 0 && from < start && !/\s/.test(text[from - 1]!)) from += 1;
  while (to < text.length && to > end && !/\s/.test(text[to]!)) to -= 1;
  const body = text.slice(from, to).replace(/\s+/g, ' ').trim();
  return `${from > 0 ? '…' : ''}${body}${to < text.length ? '…' : ''}`;
}

const AFTER_END = /^[ .]*(?:\([^)\n]{1,4}\))? ?(?:에|자로|부로)? ?(?:까지|종료|만료|끝)/;
const AFTER_START = /^[ .]*(?:\([^)\n]{1,4}\))? ?(?:에|자로|부로)? ?(?:부터|이후|첫 ?결제|자동 ?결제|결제|청구|적용)/;
const BEFORE_END = /(?:종료 ?(?:예정)?일?|만료 ?(?:예정)?일?|~) ?(?:은|는)? ?[:=]? ?$/;
const BEFORE_START = /(?:결제 ?(?:예정)?일?|적용 ?(?:시작)?일?|시작일) ?(?:은|는)? ?[:=]? ?$/;

function roleOf(text: string, start: number, end: number): DateRole {
  const after = text.slice(end, end + 16);
  if (AFTER_END.test(after)) return 'end';
  if (AFTER_START.test(after)) return 'start';
  const before = text.slice(Math.max(0, start - 12), start);
  if (BEFORE_END.test(before)) return 'end';
  if (BEFORE_START.test(before)) return 'start';
  return null;
}

/** 연도 없는 날짜: 오늘 이후 가장 가까운 날. 최근 30일 안에 지난 날도 함께 후보로 둔다. */
function guessYears(month: number, day: number, today: string): string[] {
  const year = Number(today.slice(0, 4));
  const all = [];
  // 2월 29일 때문에 8년까지 본다.
  for (let y = year - 1; y <= year + 8; y += 1) {
    const ymd = `${y}-${pad(month)}-${pad(day)}`;
    if (isValidYmd(ymd)) all.push(ymd);
  }
  const next = all.find((d) => d >= today);
  const recent = all.filter((d) => d < today && diffDays(d, today) <= 30);
  return [...(next ? [next] : []), ...recent];
}

const FULL_DATE = /(?<!\d)(20\d{2}) ?(?:년|[.\-/]) ?(\d{1,2}) ?(?:월|[.\-/]) ?(\d{1,2})(?!\d)(?: ?일)?/g;
const COMPACT_DATE = /(?<![\d*-])(20\d{2})(\d{2})(\d{2})(?![\d*]|,\d| ?원)/g;
const SHORT_YEAR = /(?<![\d.\-/])['’]?(\d{2})(?: ?년 ?|[.\-/])(\d{1,2})(?: ?월 ?|[.\-/])(\d{1,2})(?!\d|[.\-/]\d)(?: ?일)?/g;
const MONTH_DAY = /(?<!\d)(\d{1,2}) ?월 ?(\d{1,2}) ?일/g;
const SLASH_DAY = /(?<![\d/.])(\d{1,2})\/(\d{1,2})(?![\d/.%])/g;

function findDates(text: string, today: string): DateCandidate[] {
  const found: Array<DateCandidate & { at: number }> = [];
  let rest = text;
  const scan = (pattern: RegExp, yearGuessed: boolean, read: (m: string[]) => string[]) => {
    // 한 번 읽은 자리는 (틀린 날짜여도) 비워서 다른 규칙이 일부만 다시 읽지 않게 한다.
    rest = rest.replace(pattern, (...args) => {
      const groups = args as string[];
      const at = args.findLast((a) => typeof a === 'number') as number;
      const end = at + groups[0]!.length;
      for (const ymd of read(groups)) {
        if (!isItemDate(ymd)) continue;
        found.push({ ymd, yearGuessed, role: roleOf(text, at, end), context: snippet(text, at, end), at });
      }
      return ' '.repeat(groups[0]!.length);
    });
  };
  scan(FULL_DATE, false, ([, y, m, d]) => [`${y}-${pad(m!)}-${pad(d!)}`]);
  scan(COMPACT_DATE, false, ([, y, m, d]) => [`${y}-${m}-${d}`]);
  scan(SHORT_YEAR, true, ([, y, m, d]) => [`20${y}-${pad(m!)}-${pad(d!)}`]);
  scan(MONTH_DAY, true, ([, m, d]) => guessYears(Number(m), Number(d), today));
  scan(SLASH_DAY, true, ([, m, d]) => guessYears(Number(m), Number(d), today));

  const out = new Map<string, DateCandidate>();
  for (const { at: _at, ...c } of found.sort((a, b) => a.at - b.at)) {
    const prev = out.get(c.ymd);
    // 같은 날짜가 여러 번 나오면 연도와 뜻이 더 분명한 쪽을 남긴다.
    if (!prev || (prev.yearGuessed && !c.yearGuessed) || (!prev.role && c.role && prev.yearGuessed === c.yearGuessed)) out.set(c.ymd, c);
  }
  return [...out.values()];
}

const MONEY =
  /(?<![\d,.])(?:(\d{1,4}) ?만(?: ?(\d) ?천)?(?: ?(\d,\d{3}|\d{1,4}))? ?원|(\d{1,3}(?:,\d{3})+|\d+) ?원|₩ ?(\d{1,3}(?:,\d{3})+|\d+)(?!,?\d))/g;

function findAmounts(text: string): AmountCandidate[] {
  const out = new Map<number, AmountCandidate>();
  for (const m of text.matchAll(MONEY)) {
    const num = (s: string | undefined) => Number((s ?? '0').replaceAll(',', ''));
    const value = m[1] ? num(m[1]) * 10_000 + num(m[2]) * 1000 + num(m[3]) : num(m[4] ?? m[5]);
    if (!Number.isSafeInteger(value) || value > LIMITS.fee) continue;
    const end = m.index + m[0].length;
    const monthly = /(?:^|[^\d ] ?|\s)월 ?$/.test(text.slice(Math.max(0, m.index - 6), m.index)) || /^ ?\/ ?월/.test(text.slice(end, end + 4));
    const prev = out.get(value);
    if (!prev || (!prev.monthly && monthly)) out.set(value, { value, monthly, context: snippet(text, m.index, end) });
  }
  return [...out.values()];
}

const STRONG: Record<LeakKind, RegExp> = {
  mobile: /알뜰폰|알뜰 ?요금제|유심|eSIM|번호이동|모바일|휴대폰/gi,
  internet: /인터넷|IPTV|와이파이|브로드밴드/gi,
  ott: /OTT|무료 ?체험|구독|멤버십|스트리밍/gi,
  rental: /렌[탈털]|정수기|비데|공기청정기|안마의자/gi,
};
/** 이것만으로는 종류를 정할 수 없는 말. 후보로만 쓴다. */
const WEAK: Record<LeakKind, RegExp> = {
  mobile: /요금제|할인 ?종료|약정/g,
  internet: /약정/g,
  ott: /자동 ?결제|정기 ?결제/g,
  rental: /의무 ?사용 ?기간|소유권/g,
};
const TOPIC = /할인 ?종료|약정|자동 ?결제|정상 ?요금|위약금/g;

function findKinds(text: string): Pick<SmsAnalysis, 'kinds' | 'sureKind' | 'keywords'> {
  const match = (re: RegExp) => text.match(re) ?? [];
  const strong = LEAK_KINDS.filter((k) => match(STRONG[k]).length > 0);
  const kinds = strong.length > 0 ? strong : LEAK_KINDS.filter((k) => match(WEAK[k]).length > 0);
  const words = [...LEAK_KINDS.flatMap((k) => match(STRONG[k])), ...kinds.flatMap((k) => match(WEAK[k])), ...match(TOPIC)];
  return { kinds, sureKind: strong.length === 1 ? strong[0]! : null, keywords: [...new Set(words.map((w) => w.replace(/\s+/g, ' ')))] };
}

/** ‘[OO모바일]’ 처럼 보낸 곳을 적은 대괄호. 꺾쇠가 든 글자는 이름으로 쓰지 않는다. */
function findName(text: string): string {
  for (const m of text.matchAll(/\[([^[\]<>*\n]{2,20})\]/g)) {
    const name = m[1]!.trim();
    if (name.length >= 2 && !/발신|광고|안내|알림/.test(name)) return name;
  }
  return '';
}

export function analyzeSms(raw: string, today: string): SmsAnalysis {
  const masked = maskPersonal(raw.slice(0, MAX_SMS)).trim();
  return { masked, dates: findDates(masked, today), amounts: findAmounts(masked), ...findKinds(masked), name: findName(masked) };
}

// ---------- 화면에 보여 줄 선택지 ----------

export interface DateChoice {
  ymd: string;
  note: string;
}

/**
 * 알뜰폰·OTT 는 ‘마지막 날’ 이 아니라 그다음 날(정상 요금 적용·첫 결제)을 적는다.
 * 어느 쪽인지 문자만으로는 확정할 수 없으므로 두 날짜를 모두 선택지로 낸다.
 */
export function dateChoices(dates: readonly DateCandidate[], kind: LeakKind | null): DateChoice[] {
  const out = new Map<string, DateChoice>();
  for (const d of dates) {
    const note = d.yearGuessed ? `연도 추정 · ${d.context}` : d.context;
    out.set(d.ymd, { ymd: d.ymd, note });
  }
  if (kind === 'mobile' || kind === 'ott') {
    for (const d of dates) {
      const next = addDays(d.ymd, 1);
      if (d.role === 'end' && !out.has(next)) out.set(next, { ymd: next, note: '문자에 적힌 종료일의 다음 날' });
    }
  }
  return [...out.values()];
}

/** 미리 골라 둘 수 있는 날짜. 선택지가 하나이고, 연도가 적혀 있고, 뜻이 분명할 때만. */
export function sureDate(dates: readonly DateCandidate[], kind: LeakKind | null): string | null {
  const only = dates[0];
  if (!kind || !only || only.yearGuessed || !only.role || dateChoices(dates, kind).length !== 1) return null;
  return only.ymd;
}

/** 1클릭 체험용 문자. 회사와 번호는 가상이고, 날짜는 늘 오늘 기준으로 만든다. */
export function sampleSms(today: string): string {
  const dotted = (days: number) => addDays(today, days).replaceAll('-', '.');
  return [
    '[Web발신]',
    '[예시모바일] 알뜰폰 요금 안내',
    '가입번호 8012345678 고객님, 프로모션 할인이 ' + `${dotted(20)} 종료되어 ${dotted(21)}부터 월 17,600원에서 월 39,600원으로 변경됩니다.`,
    '담당자 010-1234-5678 / 고객센터 1588-0000',
  ].join('\n');
}
