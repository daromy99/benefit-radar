// MCP 도구 정의와 실행. 모든 도구는 읽기 전용이며 공개 공고만 다룬다.
import { AUDIENCES, BENEFIT_TYPES, REGIONS } from '../constants';
import type { Audience, BenefitType, Region } from '../constants';
import { isValidYmd } from '../date';
import { AUDIENCE_LABELS, BENEFIT_LABELS, SOURCE_ATTRIBUTION } from '../labels';
import { normalizeText } from '../filter';
import { getStatusView } from '../status';
import { findGrantById, findGrantByTitle, listUrgentDeadlines, searchBenefits } from './search';
import type { RankedDetail } from './search';
import type { Store } from './store';
import { RpcError } from './types';
import type { Detail, Meta } from './types';

/** 이 서버가 제공하는 도구 이름 (호출 계측의 허용 목록으로도 쓰인다). */
export const TOOL_NAMES = ['search_benefits', 'get_grant_detail', 'get_refund_detail', 'list_urgent_deadlines'] as const;

export interface ToolContext {
  store: Store;
  today: string;
}

export interface ToolResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export const NOTICE =
  '본 사이트는 정부·공공기관의 공식 사이트가 아닙니다. 금액·기간·신청 URL은 공공 API 원문 기준이며, 신청 전 공식 링크에서 반드시 확인하세요.';

/** 도구 결과 하단에 항상 붙는 안내 1줄 (사람에게 마감 알림 구독을 알린다). */
export const ALERT_LINE = '마감 임박(D-3) 알림 및 조건별 맞춤 알림은 mybenefitradar.com에서 무료 신청 가능';

const PII_MESSAGE = '개인정보(주민등록번호·전화번호·이메일)는 입력하지 마세요. 이 서버는 공개된 공고만 검색합니다.';
const SAMPLE_WARNING = '샘플 데이터입니다. 실제 공고가 아니므로 신청에 활용하지 마세요.';

const ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

// ---------- 카테고리 해석 ----------

type CategoryHit = { kind: 'aud'; value: Audience } | { kind: 'type'; value: BenefitType };

const CATEGORY_LOOKUP: Map<string, CategoryHit> = (() => {
  const m = new Map<string, CategoryHit>();
  const add = (key: string, hit: CategoryHit) => m.set(normalizeText(key), hit);
  for (const a of AUDIENCES) {
    add(a, { kind: 'aud', value: a });
    add(AUDIENCE_LABELS[a], { kind: 'aud', value: a });
  }
  for (const t of BENEFIT_TYPES) {
    add(t, { kind: 'type', value: t });
    add(BENEFIT_LABELS[t], { kind: 'type', value: t });
  }
  const aud: Array<[string[], Audience]> = [
    [['청년'], 'youth'],
    [['소상공인', '사업자', '자영업', '자영업자'], 'business'],
    [['예비창업자'], 'founder'],
    [['육아', '학부모'], 'parent'],
    [['시니어', '노인'], 'senior'],
    [['직장인', '근로자'], 'worker'],
  ];
  for (const [keys, v] of aud) for (const k of keys) add(k, { kind: 'aud', value: v });
  const typ: Array<[string[], BenefitType]> = [
    [['현금', '환급'], 'cash'],
    [['바우처', '교육'], 'voucher'],
    [['대출', '금융'], 'loan'],
    [['주거'], 'housing'],
    [['창업', '사업화'], 'startup'],
  ];
  for (const [keys, v] of typ) for (const k of keys) add(k, { kind: 'type', value: v });
  return m;
})();

function resolveCategory(raw: string): CategoryHit | null {
  return CATEGORY_LOOKUP.get(normalizeText(raw)) ?? null;
}

// ---------- 개인정보 가드 ----------

const PII_PATTERNS = [
  /\d{6}\s*-?\s*[1-4]\d{6}/, // 주민등록번호
  /01[016789][-\s]?\d{3,4}[-\s]?\d{4}/, // 휴대전화
  /[^\s@]+@[^\s@]+\.[^\s@]+/, // 이메일
];

export function looksLikePii(text: string): boolean {
  return PII_PATTERNS.some((re) => re.test(text));
}

// ---------- 출력 ----------

function regionText(d: Pick<Detail, 'regions' | 'regionDetail'>): string {
  if (d.regions.includes('전국')) return '전국';
  const base = d.regions.join('·');
  return d.regionDetail ? `${base} ${d.regionDetail}` : base;
}

function grantItem(d: RankedDetail, today: string, siteUrl: string) {
  const view = getStatusView(d.period, today);
  return {
    id: d.id,
    title: d.title,
    agency: d.agency,
    region: regionText(d),
    audiences: d.audiences.map((a) => AUDIENCE_LABELS[a]),
    benefitTypes: d.benefitTypes.map((t) => BENEFIT_LABELS[t]),
    amount: d.amountText,
    summary: d.headline,
    period: { startDate: d.period.startDate, endDate: d.period.endDate, text: d.period.rawText },
    status: view.text,
    dDay: view.dDay,
    noApply: view.noApply,
    summarized: d.summarized,
    url: `${siteUrl}/grants/${d.id}`,
    officialUrl: d.officialUrl,
  };
}

/** get_grant_detail 응답: 목록 항목 + 공개 상세 서술(요약 3줄·자격·제외·서류·신청 방법·FAQ). */
function grantDetailItem(d: Detail, today: string, siteUrl: string) {
  const view = getStatusView(d.period, today);
  return {
    id: d.id,
    title: d.title,
    agency: d.agency,
    region: regionText(d),
    regionDetail: d.regionDetail,
    audiences: d.audiences.map((a) => AUDIENCE_LABELS[a]),
    benefitTypes: d.benefitTypes.map((t) => BENEFIT_LABELS[t]),
    amount: d.amountText,
    summary: d.headline,
    summary3: d.summary3,
    eligibility: d.eligibility,
    exclusions: d.exclusions,
    documents: d.documents,
    howToApply: d.howToApply,
    faq: d.faq,
    period: { startDate: d.period.startDate, endDate: d.period.endDate, text: d.period.rawText },
    status: view.text,
    dDay: view.dDay,
    noApply: view.noApply,
    summarized: d.summarized,
    verifiedAt: d.verifiedAt,
    url: `${siteUrl}/grants/${d.id}`,
    officialUrl: d.officialUrl,
    sourceUrl: d.sourceUrl,
    source: d.source,
  };
}

function wrap(meta: Meta, today: string, body: Record<string, unknown>): ToolResult {
  const structured: Record<string, unknown> = {
    ...body,
    basedOn: meta.builtAt,
    today,
    notice: NOTICE,
    attribution: {
      gov24: SOURCE_ATTRIBUTION.gov24,
      bizinfo: SOURCE_ATTRIBUTION.bizinfo,
      kstartup: SOURCE_ATTRIBUTION.kstartup,
    },
    ...(meta.isSample ? { sampleData: true, warning: SAMPLE_WARNING } : {}),
  };
  return {
    content: [
      { type: 'text', text: JSON.stringify(structured) },
      { type: 'text', text: ALERT_LINE },
    ],
    structuredContent: structured,
  };
}

function errorResult(message: string): ToolResult {
  return { content: [{ type: 'text', text: message }], isError: true };
}

// ---------- 스키마 ----------

const GRANT_ITEM_SCHEMA = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    title: { type: 'string' },
    agency: { type: 'string' },
    region: { type: 'string' },
    audiences: { type: 'array', items: { type: 'string' } },
    benefitTypes: { type: 'array', items: { type: 'string' } },
    amount: { type: ['string', 'null'], description: '공고 원문 그대로의 금액 표기 (계산·추정 아님)' },
    summary: { type: 'string' },
    period: {
      type: 'object',
      properties: {
        startDate: { type: ['string', 'null'] },
        endDate: { type: ['string', 'null'] },
        text: { type: 'string' },
      },
    },
    status: { type: 'string' },
    dDay: { type: ['string', 'null'] },
    noApply: { type: 'boolean' },
    summarized: { type: 'boolean' },
    url: { type: 'string' },
    officialUrl: { type: 'string' },
  },
  required: ['id', 'title', 'agency', 'region', 'status', 'url', 'officialUrl'],
} as const;

const COMMON_OUTPUT_PROPS = {
  basedOn: { type: 'string', description: '데이터 기준일 (YYYY-MM-DD)' },
  today: { type: 'string' },
  notice: { type: 'string' },
  attribution: { type: 'object' },
  sampleData: { type: 'boolean' },
  warning: { type: 'string' },
} as const;
const COMMON_REQUIRED = ['basedOn', 'today', 'notice', 'attribution'];

const GRANT_DETAIL_SCHEMA = {
  type: 'object',
  properties: {
    ...GRANT_ITEM_SCHEMA.properties,
    regionDetail: { type: ['string', 'null'] },
    summary3: { type: 'array', items: { type: 'string' }, description: '핵심 요약 3줄' },
    eligibility: { type: 'array', items: { type: 'string' }, description: '신청 자격' },
    exclusions: { type: 'array', items: { type: 'string' }, description: '지원 제외 대상' },
    documents: { type: 'array', items: { type: 'string' }, description: '준비 서류' },
    howToApply: { type: 'array', items: { type: 'string' }, description: '신청 방법' },
    faq: {
      type: 'array',
      items: { type: 'object', properties: { q: { type: 'string' }, a: { type: 'string' } }, required: ['q', 'a'] },
      description: '자주 묻는 질문',
    },
    verifiedAt: { type: 'string' },
    sourceUrl: { type: 'string' },
    source: { type: 'string' },
  },
  required: [
    ...GRANT_ITEM_SCHEMA.required,
    'summary3',
    'eligibility',
    'exclusions',
    'documents',
    'howToApply',
    'faq',
    'verifiedAt',
    'source',
    'sourceUrl',
  ],
} as const;

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  annotations: typeof ANNOTATIONS;
}

export function listTools(meta?: Meta): ToolDefinition[] {
  const slugSchema: Record<string, unknown> = { type: 'string', description: '환급금 가이드 식별자' };
  if (meta?.refundSlugs.length) slugSchema.enum = meta.refundSlugs;
  return [
    {
      name: 'search_benefits',
      title: '지원금·혜택 검색',
      description:
        '정부·지자체 지원금·혜택 공고를 키워드, 대상/혜택 유형, 지역, 마감일로 검색합니다. 신청 가능한 공고(마감 제외)만 마감 임박순·접수중 순으로 반환하며, 금액·기간은 공고 원문 그대로입니다.',
      inputSchema: {
        type: 'object',
        properties: {
          keyword: { type: 'string', maxLength: 100, description: '검색어 (공백으로 구분하면 모두 포함). 개인정보 입력 금지' },
          category: {
            type: 'string',
            description:
              '대상 또는 혜택 유형. 코드(youth, business, founder, parent, senior, worker, cash, voucher, loan, housing, startup) 또는 한글(청년, 소상공인, 예비창업자, 육아, 시니어, 직장인, 현금, 바우처, 대출, 주거, 창업 등)',
          },
          region: { type: 'string', enum: [...REGIONS], description: '시·도. 선택하면 전국 공고도 함께 반환 ("전국" 선택 시 전국 공고만)' },
          deadline_before: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', description: '이 날짜(YYYY-MM-DD) 이전에 마감되는 기간 지정 공고만' },
          limit: { type: 'integer', minimum: 1, maximum: 20, default: 10, description: '반환 건수 (기본 10, 최대 20)' },
        },
        additionalProperties: false,
      },
      outputSchema: {
        type: 'object',
        properties: {
          count: { type: 'integer' },
          hasMore: { type: 'boolean', description: '조건에 맞는 공고가 더 있는지' },
          items: { type: 'array', items: GRANT_ITEM_SCHEMA },
          ...COMMON_OUTPUT_PROPS,
        },
        required: ['count', 'hasMore', 'items', ...COMMON_REQUIRED],
      },
      annotations: ANNOTATIONS,
    },
    {
      name: 'get_grant_detail',
      title: '지원금 공고 상세',
      description:
        '공고 ID 또는 제목으로 핵심 요약(summary3), 신청 자격(eligibility), 제외 대상(exclusions), 준비 서류(documents), 신청 방법(howToApply), FAQ를 포함한 상세 정보를 반환합니다. search_benefits로 찾은 공고의 id로 조회하는 것이 가장 정확하며, 마감되지 않은 공고만 제공합니다.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', maxLength: 100, description: 'search_benefits가 반환한 공고 ID' },
          title: { type: 'string', maxLength: 200, description: '공고 제목 또는 제목 일부 (공백으로 구분한 단어를 모두 포함하는 제목 중 1건)' },
        },
        anyOf: [{ required: ['id'] }, { required: ['title'] }],
        additionalProperties: false,
      },
      outputSchema: {
        type: 'object',
        properties: {
          matchedBy: { type: 'string', enum: ['id', 'title'] },
          ...GRANT_DETAIL_SCHEMA.properties,
          ...COMMON_OUTPUT_PROPS,
        },
        required: ['matchedBy', ...GRANT_DETAIL_SCHEMA.required, ...COMMON_REQUIRED],
      },
      annotations: ANNOTATIONS,
    },
    {
      name: 'get_refund_detail',
      title: '숨은 환급금 안내 조회',
      description:
        '숨은 환급금(휴면예금, 카드포인트, 세금 환급 등) 조회 방법 가이드를 반환합니다. 공식 조회처, 자격, 절차와 환급금 사칭 문자 주의사항을 포함합니다.',
      inputSchema: {
        type: 'object',
        properties: { slug: slugSchema },
        required: ['slug'],
        additionalProperties: false,
      },
      outputSchema: {
        type: 'object',
        properties: {
          slug: { type: 'string' },
          title: { type: 'string' },
          summary: { type: 'string' },
          agency: { type: 'string' },
          officialName: { type: 'string' },
          officialUrl: { type: 'string' },
          howTo: { type: 'array', items: { type: 'string' } },
          eligibility: { type: 'string' },
          cautions: { type: 'string' },
          updatedAt: { type: 'string' },
          body: { type: 'string' },
          url: { type: 'string' },
          scamWarning: { type: 'string' },
          ...COMMON_OUTPUT_PROPS,
        },
        required: ['slug', 'title', 'officialUrl', 'howTo', 'url', 'scamWarning', ...COMMON_REQUIRED],
      },
      annotations: ANNOTATIONS,
    },
    {
      name: 'list_urgent_deadlines',
      title: '마감 임박 공고',
      description: '오늘부터 지정한 일수 이내에 마감되는 신청 가능 공고를 마감 빠른 순으로 반환합니다 (최대 50건).',
      inputSchema: {
        type: 'object',
        properties: {
          days: { type: 'integer', minimum: 1, maximum: 30, default: 7, description: '오늘부터 며칠 이내 마감 (기본 7, 최대 30)' },
        },
        additionalProperties: false,
      },
      outputSchema: {
        type: 'object',
        properties: {
          days: { type: 'integer' },
          count: { type: 'integer' },
          items: { type: 'array', items: GRANT_ITEM_SCHEMA },
          ...COMMON_OUTPUT_PROPS,
        },
        required: ['days', 'count', 'items', ...COMMON_REQUIRED],
      },
      annotations: ANNOTATIONS,
    },
  ];
}

// ---------- 인자 검증 ----------

function asArgs(args: unknown, allowed: string[]): Record<string, unknown> | string {
  if (args === undefined || args === null) return {};
  if (typeof args !== 'object' || Array.isArray(args)) return '인자는 JSON 객체여야 합니다.';
  const rec = args as Record<string, unknown>;
  const extra = Object.keys(rec).filter((k) => !allowed.includes(k));
  if (extra.length) return `알 수 없는 인자입니다: ${extra.join(', ')}`;
  return rec;
}

function intArg(v: unknown, name: string, min: number, max: number, dflt: number): number | string {
  if (v === undefined || v === null) return dflt;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > max) return `${name} 는 ${min}~${max} 사이 정수여야 합니다.`;
  return v;
}

async function runSearch(rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  const a = asArgs(rawArgs, ['keyword', 'category', 'region', 'deadline_before', 'limit']);
  if (typeof a === 'string') return errorResult(a);

  let keyword: string | undefined;
  if (a.keyword !== undefined && a.keyword !== null) {
    if (typeof a.keyword !== 'string') return errorResult('keyword 는 문자열이어야 합니다.');
    if (a.keyword.length > 100) return errorResult('keyword 는 100자 이하여야 합니다.');
    if (looksLikePii(a.keyword)) return errorResult(PII_MESSAGE);
    keyword = a.keyword;
  }

  let category: Audience | BenefitType | undefined;
  if (a.category !== undefined && a.category !== null) {
    if (typeof a.category !== 'string') return errorResult('category 는 문자열이어야 합니다.');
    const hit = resolveCategory(a.category);
    if (!hit) {
      const labels = [...Object.values(AUDIENCE_LABELS), ...Object.values(BENEFIT_LABELS)].join(', ');
      return errorResult(`알 수 없는 category 입니다. 사용 가능: ${[...AUDIENCES, ...BENEFIT_TYPES].join(', ')} 또는 ${labels}`);
    }
    category = hit.value;
  }

  let region: Region | undefined;
  if (a.region !== undefined && a.region !== null) {
    if (typeof a.region !== 'string' || !(REGIONS as readonly string[]).includes(a.region)) {
      return errorResult(`region 은 다음 중 하나여야 합니다: ${REGIONS.join(', ')}`);
    }
    region = a.region as Region;
  }

  let deadlineBefore: string | undefined;
  if (a.deadline_before !== undefined && a.deadline_before !== null) {
    if (typeof a.deadline_before !== 'string' || !isValidYmd(a.deadline_before)) {
      return errorResult('deadline_before 는 실제 존재하는 날짜(YYYY-MM-DD)여야 합니다.');
    }
    deadlineBefore = a.deadline_before;
  }

  const limit = intArg(a.limit, 'limit', 1, 20, 10);
  if (typeof limit === 'string') return errorResult(limit);

  const meta = await ctx.store.meta();
  const { items, hasMore } = await searchBenefits(ctx.store, { keyword, category, region, deadlineBefore, limit }, ctx.today);
  return wrap(meta, ctx.today, {
    count: items.length,
    hasMore,
    items: items.map((d) => grantItem(d, ctx.today, meta.siteUrl)),
  });
}

async function runRefund(rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  const a = asArgs(rawArgs, ['slug']);
  if (typeof a === 'string') return errorResult(a);
  const meta = await ctx.store.meta();
  const refunds = await ctx.store.refunds();
  const slugs = refunds.map((r) => r.slug);
  if (typeof a.slug !== 'string') return errorResult(`slug 가 필요합니다. 사용 가능: ${slugs.join(', ')}`);
  const doc = refunds.find((r) => r.slug === a.slug);
  if (!doc) return errorResult(`알 수 없는 slug 입니다. 사용 가능: ${slugs.join(', ')}`);
  return wrap(meta, ctx.today, {
    ...doc,
    url: `${meta.siteUrl}/refunds/${doc.slug}`,
    scamWarning:
      '환급금을 사칭하는 문자·전화에 주의하세요. 공식 기관은 수수료·비밀번호·CVC를 요구하거나 링크 클릭·앱 설치를 유도하지 않습니다. 반드시 공식 조회처에서 직접 확인하세요.',
  });
}

async function runUrgent(rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  const a = asArgs(rawArgs, ['days']);
  if (typeof a === 'string') return errorResult(a);
  const days = intArg(a.days, 'days', 1, 30, 7);
  if (typeof days === 'string') return errorResult(days);
  const meta = await ctx.store.meta();
  const items = await listUrgentDeadlines(ctx.store, days, ctx.today);
  return wrap(meta, ctx.today, {
    days,
    count: items.length,
    items: items.map((d) => grantItem(d, ctx.today, meta.siteUrl)),
  });
}

async function runGrantDetail(rawArgs: unknown, ctx: ToolContext): Promise<ToolResult> {
  const a = asArgs(rawArgs, ['id', 'title']);
  if (typeof a === 'string') return errorResult(a);
  for (const key of ['id', 'title'] as const) {
    if (a[key] !== undefined && a[key] !== null && typeof a[key] !== 'string') {
      return errorResult(`${key} 는 문자열이어야 합니다.`);
    }
  }
  const id = typeof a.id === 'string' ? a.id.trim() : '';
  const title = typeof a.title === 'string' ? a.title.trim() : '';
  if (id && title) return errorResult('id 또는 title 중 하나만 입력하세요.');
  if (!id && !title) return errorResult('id 또는 title 이 필요합니다. search_benefits로 공고를 먼저 검색해 보세요.');
  if (id.length > 100) return errorResult('id 는 100자 이하여야 합니다.');
  if (title.length > 200) return errorResult('title 은 200자 이하여야 합니다.');

  if (id) {
    const d = await findGrantById(ctx.store, id);
    if (!d) {
      return errorResult(`공고를 찾을 수 없습니다: ${id}. 마감되었거나 더 이상 제공하지 않는 공고일 수 있습니다. search_benefits로 검색해 보세요.`);
    }
    const meta = await ctx.store.meta();
    return wrap(meta, ctx.today, { matchedBy: 'id', ...grantDetailItem(d, ctx.today, meta.siteUrl) });
  }

  if (looksLikePii(title)) return errorResult(PII_MESSAGE);
  const d = await findGrantByTitle(ctx.store, title, ctx.today);
  if (!d) {
    return errorResult('제목으로 공고를 찾지 못했습니다. search_benefits로 검색해 id로 조회해 보세요.');
  }
  const meta = await ctx.store.meta();
  return wrap(meta, ctx.today, { matchedBy: 'title', ...grantDetailItem(d, ctx.today, meta.siteUrl) });
}

export async function callTool(name: string, args: unknown, ctx: ToolContext): Promise<ToolResult> {
  switch (name) {
    case 'search_benefits':
      return runSearch(args, ctx);
    case 'get_grant_detail':
      return runGrantDetail(args, ctx);
    case 'get_refund_detail':
      return runRefund(args, ctx);
    case 'list_urgent_deadlines':
      return runUrgent(args, ctx);
    default:
      throw new RpcError(-32602, `알 수 없는 도구입니다: ${name}`);
  }
}
