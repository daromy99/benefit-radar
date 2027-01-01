// 가이드 자동 초안: 주제 선별·프롬프트·검증·직렬화 (순수 함수 — 네트워크 없음, 테스트 대상).
import { stringify } from 'yaml';
import { diffDays } from '../../src/lib/date';
import { guideCharCount, matchByKeywords } from '../../src/lib/guides';
import { GUIDE_CATEGORIES, GuideSchema, type Grant, type Guide } from '../../src/lib/schema';
import { getStatus } from '../../src/lib/status';
import { extractNumbers } from '../ai/grounding';

export const MIN_CHARS = 1500;
/** 이보다 오래 손대지 않은 가이드는 PR 본문에 "업데이트 필요 후보"로 알린다. */
export const STALE_DAYS = 90;

/**
 * 초안 생성용 기본 모델. 1,500자·구조 검증을 통과할 만큼 길게 쓰도록 상위 Flash 모델을 쓴다.
 * (sync-grants 의 GEMINI_MODEL 과 분리 — DRAFT_GEMINI_MODEL 로만 바꾼다. gemini-3.5-flash 는 현재 gemini-3.6-flash 로 자동 라우팅된다.)
 */
export const DEFAULT_DRAFT_MODEL = 'gemini-3.5-flash';

/** 초안 모델: DRAFT_GEMINI_MODEL(비어 있으면 무시) → DEFAULT_DRAFT_MODEL. */
export function draftModelName(env: Record<string, string | undefined> = process.env): string {
  return env.DRAFT_GEMINI_MODEL?.trim() || DEFAULT_DRAFT_MODEL;
}

export interface ExistingGuide {
  id: string;
  title: string;
  category: string;
  order: number;
  updatedAt: string;
  grantKeywords: string[];
}

export interface TopicCandidate {
  key: string;
  label: string;
  grants: Grant[];
  score: number;
}

/**
 * 아직 어떤 가이드의 grantKeywords 에도 걸리지 않는, 지금 의미 있는(마감 전) 공고를 주제(seriesKey ?? groupKey)별로 묶어
 * 점수순으로 돌려준다. 점수 = 묶음 공고 수 ×2 + 지금 접수 중인 공고 수. 샘플·삭제 공고는 제외.
 */
export function pickTopics(grants: Grant[], guides: ExistingGuide[], today: string, limit: number): TopicCandidate[] {
  const keywords = guides.flatMap((g) => g.grantKeywords);
  const live = grants.filter((g) => {
    if (g.isSample || g.lifecycle !== 'active' || !g.indexable) return false;
    if (matchByKeywords([g], keywords).length) return false;
    return getStatus(g.period, today) !== 'closed';
  });
  const byKey = new Map<string, Grant[]>();
  for (const g of live) {
    const key = g.seriesKey ?? g.groupKey;
    if (!key) continue;
    byKey.set(key, [...(byKey.get(key) ?? []), g]);
  }
  return [...byKey.entries()]
    .map(([key, gs]) => {
      const open = gs.filter((g) => ['open', 'closing', 'always'].includes(getStatus(g.period, today))).length;
      const sorted = [...gs].sort((a, b) => a.title.length - b.title.length || a.id.localeCompare(b.id));
      return { key, label: sorted[0].title, grants: sorted, score: gs.length * 2 + open };
    })
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key))
    .slice(0, limit);
}

export function staleGuides(guides: ExistingGuide[], today: string): ExistingGuide[] {
  return guides.filter((g) => diffDays(g.updatedAt, today) > STALE_DAYS).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt));
}

// ───────────────────────── 프롬프트 ─────────────────────────

export const GUIDE_SYSTEM_PROMPT = `당신은 한국 정부 지원금 정보 사이트의 에디터입니다. 제공된 "원문 자료"만 근거로 가이드 초안을 JSON 으로 작성합니다.
규칙:
- 금액·날짜·기간·비율·인원·연령 등 모든 숫자는 원문 자료에 있는 값만 쓴다. 원문에 없으면 숫자 없이 "공고문에서 확인" 처럼 안내한다.
- 원문에 없는 자격 요건·혜택을 지어내지 않는다. 확실하지 않은 내용은 공식 공고 확인을 안내한다.
- 본문(body)은 Markdown. H1(# )은 쓰지 않는다. 구성: 도입 문단 → "## 놓치기 쉬운 자격 함정 3가지"(### 소제목 정확히 3개) → "## 신청 전 서류·절차 체크리스트"(불릿 5개 이상) → "## 실제 적용 예시" → 마무리. 본문에 사이트 내부 링크 [텍스트](/guides/슬러그) 또는 [텍스트](/) 를 1개 이상 넣는다.
- 공백 제외 1,500자 이상. 광고·과장 표현 금지.
- 출력 JSON 키: slug(영문 소문자·숫자·하이픈), title, description(40~170자), category(${GUIDE_CATEGORIES.join('|')} 중 하나), keyPoints(3~5개 문자열), faq(정확히 3개, {q,a}), grantKeywords(공고 제목에서 이 주제를 식별하는 짧은 키워드 1~4개), body.`;

export function sourceText(grants: Grant[]): string {
  return grants
    .slice(0, 5)
    .map((g) =>
      [
        `[공고] ${g.title} (${g.agency})`,
        `접수기간: ${g.period.rawText}`,
        `혜택: ${g.benefit.headline} ${g.benefit.amountText ?? ''}`,
        `요약: ${g.summary3.join(' / ')}`,
        `자격: ${g.eligibility.join(' / ')}`,
        `제외: ${g.exclusions.join(' / ')}`,
        `서류: ${g.documents.join(' / ')}`,
        `신청방법: ${g.howToApply.join(' / ')}`,
        `출처: ${g.sourceUrl}`,
      ].join('\n'),
    )
    .join('\n\n');
}

export function buildGuidePrompt(topic: TopicCandidate, existing: ExistingGuide[], feedback: string[] = []): string {
  const links = existing.map((g) => `/guides/${g.id} (${g.title})`).join('\n');
  return `주제: ${topic.label}\n\n원문 자료:\n${sourceText(topic.grants)}\n\n연결 가능한 기존 가이드(내부 링크용):\n${links}${
    feedback.length ? `\n\n이전 시도의 문제점 — 반드시 고쳐서 다시 작성:\n- ${feedback.join('\n- ')}` : ''
  }`;
}

// ───────────────────────── 검증 ─────────────────────────

export interface DraftContext {
  today: string;
  existingSlugs: Set<string>;
  existingTitles: Set<string>;
  refundSlugs: Set<string>;
  nextOrder: number;
  related: Array<{ label: string; href: string }>;
  source: string;
}

export interface DraftResult {
  ok: boolean;
  errors: string[];
  slug?: string;
  guide?: Guide;
  body?: string;
}

const STATIC_ROUTES = new Set(['/', '/refunds', '/guides', '/about', '/contact', '/privacy', '/terms', '/saved']);

function section(body: string, re: RegExp): string {
  return body.split(/^(?=## )/m).find((p) => re.test(p.split('\n')[0])) ?? '';
}

/** AI 출력(JSON) → 가이드. 사이트 테스트(tests/guides.test.ts)와 같은 기준 + 숫자 근거 검사. */
export function validateDraft(raw: unknown, ctx: DraftContext): DraftResult {
  const errors: string[] = [];
  const o = (raw ?? {}) as Record<string, unknown>;
  const slug = typeof o.slug === 'string' ? o.slug.trim() : '';
  const body = typeof o.body === 'string' ? o.body.replace(/\r\n/g, '\n').trim() : '';
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) errors.push('slug 는 영문 소문자·숫자·하이픈이어야 함');
  if (ctx.existingSlugs.has(slug)) errors.push(`slug 가 이미 있음: ${slug}`);

  const parsed = GuideSchema.safeParse({
    title: o.title,
    description: o.description,
    category: o.category,
    publishedAt: ctx.today,
    updatedAt: ctx.today,
    order: ctx.nextOrder,
    keyPoints: o.keyPoints,
    faq: o.faq,
    related: ctx.related,
    grantKeywords: o.grantKeywords,
  });
  if (!parsed.success) errors.push(...parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  if (parsed.success && ctx.existingTitles.has(parsed.data.title)) errors.push('제목이 기존 가이드와 중복');

  if (!body) errors.push('body 가 비어 있음');
  if (/^# /m.test(body)) errors.push('본문에 H1 금지');
  if (/<script/i.test(body)) errors.push('본문에 script 금지');
  const traps = section(body, /함정|탈락/);
  if (!traps || (traps.match(/^### /gm) ?? []).length !== 3) errors.push('"자격 함정" 섹션에 ### 소제목이 정확히 3개 필요');
  const checklist = section(body, /체크리스트/);
  if ((checklist.match(/^\s*[-*] /gm) ?? []).length < 5) errors.push('체크리스트 불릿 5개 이상 필요');
  if (!section(body, /예시|사례/)) errors.push('"실제 적용 예시" 섹션 필요');

  const links = [...body.matchAll(/\]\((\/[^)\s#?]*)[^)]*\)/g)].map((m) => m[1].replace(/\/$/, '') || '/');
  if (!links.length) errors.push('본문 내부 링크 1개 이상 필요');
  for (const l of links) {
    const m = l.match(/^\/(refunds|guides)\/([^/]+)$/);
    const exists = STATIC_ROUTES.has(l) || (m && (m[1] === 'refunds' ? ctx.refundSlugs : ctx.existingSlugs).has(m[2]));
    if (!exists) errors.push(`존재하지 않는 내부 링크: ${l}`);
  }

  if (parsed.success) {
    if (guideCharCount(parsed.data, body) < MIN_CHARS) errors.push(`공백 제외 ${MIN_CHARS}자 미만`);
    // 숫자 환각 방지: 두 자리 이상 숫자는 원문 자료에 있어야 한다 (올해 연도 제외).
    const allowed = new Set([...extractNumbers(ctx.source), ctx.today.slice(0, 4)]);
    const text = [parsed.data.description, ...parsed.data.keyPoints, body, ...parsed.data.faq.flatMap((f) => [f.q, f.a])].join('\n');
    const bad = [...new Set(extractNumbers(text).filter((n) => n.length >= 2 && !allowed.has(n)))];
    if (bad.length) errors.push(`원문 자료에 없는 숫자: ${bad.join(', ')}`);
  }

  if (errors.length || !parsed.success) return { ok: false, errors };
  return { ok: true, errors: [], slug, guide: parsed.data, body };
}

/**
 * 프런트매터 직렬화. 날짜(publishedAt·updatedAt)는 큰따옴표 문자열로 쓴다.
 * 따옴표 없이 `2027-01-01` 로 쓰면 YAML 이 날짜(Date)로 해석해 Astro 콘텐츠 스키마(string) 빌드가 실패한다.
 * yaml-1.1 스키마가 날짜 모양 문자열을 알아서 인용하고, 나머지 필드 모양은 기존 가이드와 같다.
 */
export function serializeGuide(guide: Guide, body: string): string {
  return `---\n${stringify(guide, { lineWidth: 0, schema: 'yaml-1.1' }).trimEnd()}\n---\n\n${body.trim()}\n`;
}

/** 새 가이드와 같은 카테고리를 우선해 내부 연결 3개 + 전체 목록. */
export function pickRelated(existing: ExistingGuide[], category: string): Array<{ label: string; href: string }> {
  const sorted = [...existing].sort((a, b) => Number(b.category === category) - Number(a.category === category) || a.order - b.order);
  return [...sorted.slice(0, 3).map((g) => ({ label: g.title, href: `/guides/${g.id}` })), { label: '전체 지원사업 목록', href: '/' }];
}
