import type { GrantIndexItem } from './filter';
import { getStatus, isApplicable } from './status';
import { yearOf } from './date';

export interface SimilarResult<T extends GrantIndexItem> {
  items: T[];
  /** 0: 같은 대상, 1: 같은 유형, 2: 전국 상시 */
  levels: number[];
}

function regionAffinity(a: GrantIndexItem, b: GrantIndexItem): number {
  if (a.regions.some((r) => r !== '전국' && b.regions.includes(r))) return 2; // 같은 지역
  if (b.regions.includes('전국')) return 1;
  return 0;
}

/**
 * 지금 신청 가능한 비슷한 지원금 (엣지케이스 #13).
 * 폴백 체인: 같은 대상 → 같은 유형 → 전국 상시. 이미 고른 건 중복 제외.
 */
export function findSimilar<T extends GrantIndexItem>(
  target: T,
  all: T[],
  today: string,
  limit = 3,
): SimilarResult<T> {
  const pool = all.filter((g) => g.id !== target.id && isApplicable(getStatus(g.period, today)));
  const chosen: T[] = [];
  const levels: number[] = [];

  const rank = (g: T) => {
    const status = getStatus(g.period, today);
    const urgency = status === 'closing' ? 0 : status === 'open' ? 1 : 2;
    return [-regionAffinity(target, g), urgency, g.period.endDate ?? '9999-99-99', g.id] as const;
  };
  const cmp = (a: T, b: T) => {
    const ra = rank(a);
    const rb = rank(b);
    for (let i = 0; i < ra.length; i++) {
      if (ra[i] < rb[i]) return -1;
      if (ra[i] > rb[i]) return 1;
    }
    return 0;
  };

  const stages: Array<(g: T) => boolean> = [
    (g) => g.audiences.some((a) => target.audiences.includes(a)),
    (g) => g.benefitTypes.some((t) => target.benefitTypes.includes(t)),
    (g) => g.regions.includes('전국') && getStatus(g.period, today) === 'always',
  ];

  stages.forEach((match, level) => {
    if (chosen.length >= limit) return;
    const candidates = pool.filter((g) => !chosen.includes(g) && match(g)).sort(cmp);
    for (const c of candidates) {
      if (chosen.length >= limit) break;
      chosen.push(c);
      levels.push(level);
    }
  });

  return { items: chosen, levels };
}

/** 제목에서 연도를 뽑는다 (예: "2026년 …" → 2026). */
export function titleYear(title: string): number | null {
  const m = /(20\d{2})\s*년/.exec(title);
  return m ? Number(m[1]) : null;
}

/** 같은 seriesKey 의 더 최신 연도 공고 (엣지케이스 #12). */
export function findNewerInSeries<T extends GrantIndexItem & { seriesKey: string | null; firstSeenAt: string }>(
  target: T,
  all: T[],
): T | null {
  if (!target.seriesKey) return null;
  const ty = titleYear(target.title) ?? yearOf(target.firstSeenAt);
  const newer = all
    .filter((g) => g.id !== target.id && g.seriesKey === target.seriesKey)
    .filter((g) => (titleYear(g.title) ?? yearOf(g.firstSeenAt)) > ty)
    .sort((a, b) => (titleYear(b.title) ?? 0) - (titleYear(a.title) ?? 0));
  return newer[0] ?? null;
}
