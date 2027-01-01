import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { GuideSchema } from '../src/lib/schema';
import { DEFAULT_DRAFT_MODEL, draftModelName, pickRelated, pickTopics, serializeGuide, staleGuides, validateDraft, type DraftContext, type ExistingGuide } from '../scripts/lib/guide-draft';
import { grant } from './sub-helpers';

const TODAY = '2026-12-11';
const guide = (id: string, kw: string[], updatedAt = '2026-12-09'): ExistingGuide => ({ id, title: id, category: '청년', order: 1, updatedAt, grantKeywords: kw });

describe('pickTopics', () => {
  it('이미 가이드 키워드에 걸린 공고·마감·샘플은 빼고, 많이 묶인 주제를 먼저 고른다', () => {
    const grants = [
      grant({ id: 'a1', title: '청년 월세 지원', groupKey: 'rent' }),
      grant({ id: 'b1', title: '농어촌 버스 지원', groupKey: 'bus' }),
      grant({ id: 'b2', title: '농어촌 버스 지원 2차', groupKey: 'bus' }),
      grant({ id: 'c1', title: '새 공고', groupKey: 'new' }),
      grant({ id: 'd1', title: '마감 공고', groupKey: 'old', endDate: '2026-01-31' }),
      grant({ id: 'e1', title: '샘플 공고', groupKey: 'sample', isSample: true }),
    ];
    const topics = pickTopics(grants, [guide('rent', ['월세'])], TODAY, 5);
    expect(topics.map((t) => t.key)).toEqual(['bus', 'new']);
    expect(pickTopics(grants, [], TODAY, 1)).toHaveLength(1);
  });
});

describe('draftModelName', () => {
  it('DRAFT_GEMINI_MODEL 이 있으면 그 값을, 없거나 비어 있으면 초안 기본 모델을 쓴다', () => {
    expect(draftModelName({ DRAFT_GEMINI_MODEL: 'gemini-3.8-flash' })).toBe('gemini-3.8-flash');
    expect(draftModelName({ DRAFT_GEMINI_MODEL: '  ' })).toBe(DEFAULT_DRAFT_MODEL);
    expect(draftModelName({})).toBe(DEFAULT_DRAFT_MODEL);
    expect(DEFAULT_DRAFT_MODEL).toBe('gemini-3.5-flash');
  });
});

describe('staleGuides', () => {
  it('90일 넘게 갱신 안 된 가이드만, 오래된 순', () => {
    const list = [guide('new', [], '2026-12-01'), guide('old', [], '2026-06-01'), guide('older', [], '2026-01-01')];
    expect(staleGuides(list, TODAY).map((g) => g.id)).toEqual(['older', 'old']);
  });
});

const BODY = `도입 문단입니다. 자세한 목록은 [전체 목록](/)에서 볼 수 있습니다.

## 놓치기 쉬운 자격 함정 3가지

### 함정 1 — 하나
${'본문 내용입니다 '.repeat(80)}

### 함정 2 — 둘
${'본문 내용입니다 '.repeat(80)}

### 함정 3 — 셋
${'본문 내용입니다 '.repeat(80)}

## 신청 전 서류·절차 체크리스트
- 항목 하나
- 항목 둘
- 항목 셋
- 항목 넷
- 항목 다섯

## 실제 적용 예시
${'예시 문장입니다 '.repeat(80)}
`;

const ctx = (over: Partial<DraftContext> = {}): DraftContext => ({
  today: TODAY,
  existingSlugs: new Set(['rent']),
  existingTitles: new Set(['기존 제목입니다 가이드']),
  refundSlugs: new Set(),
  nextOrder: 16,
  related: pickRelated([guide('rent', [])], '청년'),
  source: '지원금 최대 300만 원 신청기간 2026.12.01',
  ...over,
});

const raw = (over: Record<string, unknown> = {}) => ({
  slug: 'bus-support',
  title: '농어촌 버스 지원 신청 전 확인할 것',
  description: '농어촌 버스 지원 사업의 대상과 신청 방법, 탈락하기 쉬운 함정과 서류 체크리스트를 공고 원문 기준으로 정리했습니다.',
  category: '청년',
  keyPoints: ['핵심 요약 하나입니다', '핵심 요약 둘입니다', '핵심 요약 셋입니다'],
  faq: [1, 2, 3].map((n) => ({ q: `질문 ${n} 입니다 정말로`, a: `답변 ${n} 입니다. 공고문에서 반드시 확인하세요 정말로 그렇습니다.` })),
  grantKeywords: ['버스'],
  body: BODY,
  ...over,
});

describe('validateDraft', () => {
  it('정상 초안은 통과하고 스키마에 맞는 마크다운으로 직렬화된다', () => {
    const r = validateDraft(raw(), ctx());
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    const md = serializeGuide(r.guide!, r.body!);
    const fm = parse(md.match(/^---\n([\s\S]*?)\n---/)![1]);
    expect(GuideSchema.parse(fm).order).toBe(16);
  });

  it('프런트매터 날짜는 큰따옴표 문자열로 직렬화한다 (따옴표가 없으면 YAML 1.1 해석에서 Date 가 돼 빌드 실패)', () => {
    const r = validateDraft(raw(), ctx());
    const md = serializeGuide(r.guide!, r.body!);
    expect(md).toContain(`publishedAt: "${TODAY}"`);
    expect(md).toContain(`updatedAt: "${TODAY}"`);
    const fm = md.match(/^---\n([\s\S]*?)\n---/)![1];
    // yaml-1.1 스키마(Astro 가 쓰는 해석)에서도 문자열이어야 한다
    const parsed = parse(fm, { schema: 'yaml-1.1' });
    expect(typeof parsed.publishedAt).toBe('string');
    expect(typeof parsed.updatedAt).toBe('string');
    // 따옴표가 없는 같은 값은 Date 객체가 된다 (회귀 재현)
    expect(parse(`publishedAt: ${TODAY}`, { schema: 'yaml-1.1' }).publishedAt).toBeInstanceOf(Date);
  });

  it('slug 중복·형식 오류·구조 누락·없는 링크를 잡는다', () => {
    expect(validateDraft(raw({ slug: 'rent' }), ctx()).errors.join()).toMatch(/이미 있음/);
    expect(validateDraft(raw({ slug: 'Bad Slug' }), ctx()).ok).toBe(false);
    expect(validateDraft(raw({ body: BODY.replace('### 함정 3 — 셋', '') }), ctx()).errors.join()).toMatch(/함정/);
    expect(validateDraft(raw({ body: BODY.replace('(/)', '(/guides/nope)') }), ctx()).errors.join()).toMatch(/존재하지 않는 내부 링크/);
    expect(validateDraft(raw({ body: '# H1\n짧음' }), ctx()).ok).toBe(false);
    expect(validateDraft(null, ctx()).ok).toBe(false);
  });

  it('원문 자료에 없는 두 자리 이상 숫자(환각)는 거부, 원문 숫자·올해 연도는 허용', () => {
    const bad = validateDraft(raw({ body: `${BODY}\n지원금은 최대 500만 원입니다.` }), ctx());
    expect(bad.ok).toBe(false);
    expect(bad.errors.join()).toMatch(/500/);
    const ok = validateDraft(raw({ body: `${BODY}\n지원금은 최대 300만 원, 2026년 기준입니다.` }), ctx());
    expect(ok.errors).toEqual([]);
  });
});
