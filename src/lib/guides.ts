// 지원금 가이드 순수 유틸 (astro:content 비의존 — vitest 대상).
import type { Guide } from './schema';

export interface GuideLike {
  id: string;
  data: Guide;
}

/** 정렬: order 오름차순 → 같으면 slug. */
export function sortGuides<T extends GuideLike>(guides: T[]): T[] {
  return [...guides].sort((a, b) => a.data.order - b.data.order || a.id.localeCompare(b.id));
}

/** 같은 카테고리를 우선, 부족하면 order 순으로 채워 최대 n개의 다른 가이드를 고른다. */
export function relatedGuides<T extends GuideLike>(all: T[], current: T, n = 3): T[] {
  const others = sortGuides(all).filter((g) => g.id !== current.id);
  const same = others.filter((g) => g.data.category === current.data.category);
  const rest = others.filter((g) => g.data.category !== current.data.category);
  return [...same, ...rest].slice(0, n);
}

/** 제목에 키워드가 하나라도 들어간 항목만 남긴다 (공백 무시, 대소문자 무시). */
export function matchByKeywords<T extends { title: string }>(items: T[], keywords: readonly string[]): T[] {
  const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();
  const keys = keywords.map(norm).filter(Boolean);
  if (!keys.length) return [];
  return items.filter((it) => {
    const t = norm(it.title);
    return keys.some((k) => t.includes(k));
  });
}

/** 가이드 본문 글자수(공백 제외): 핵심요약 + 본문 + FAQ. 애드센스 '콘텐츠 부족' 방지용 하한 검사에 쓴다. */
export function guideCharCount(data: Guide, body: string): number {
  const text = [data.description, ...data.keyPoints, body, ...data.faq.flatMap((f) => [f.q, f.a])].join('');
  return text.replace(/\s+/g, '').length;
}
