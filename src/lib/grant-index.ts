// 순수 함수 (astro:content 비의존) — vitest/워커에서도 사용.
import type { Grant } from './schema';
import type { GrantIndexItem } from './filter';
import { extractBenefitAmount } from './benefit-amount';

/** 목록·추천에 노출할 공고 (active 만). */
export function isListed(g: Grant): boolean {
  return g.lifecycle === 'active';
}

/**
 * 요약문 금액 추출은 공고 1건당 한 번만 한다.
 * 목록·상세 페이지가 매번 "전체 공고 → toIndexItem"을 다시 돌리기 때문에,
 * 캐시가 없으면 빌드 비용이 페이지 수 × 공고 수로 늘어난다(11,334² ≈ 30분).
 * 빌드 1회 동안 공고 내용은 고정이므로 id 기준 캐시로 충분하다.
 */
const amountHintCache = new Map<string, string | null>();

function amountHintFor(g: Grant): string | null {
  if (g.benefit.amountText) return null;
  const cached = amountHintCache.get(g.id);
  if (cached !== undefined) return cached;
  const hint = extractBenefitAmount({
    headline: g.benefit.headline,
    summary3: g.summary3,
    benefitTypes: g.benefitTypes,
  });
  amountHintCache.set(g.id, hint);
  return hint;
}

export function toIndexItem(g: Grant): GrantIndexItem {
  return {
    id: g.id,
    title: g.title,
    agency: g.agency,
    audiences: g.audiences,
    regions: g.regions,
    regionDetail: g.regionDetail,
    benefitTypes: g.benefitTypes,
    headline: g.benefit.headline,
    amountText: g.benefit.amountText,
    amountHint: amountHintFor(g),
    period: {
      kind: g.period.kind,
      startDate: g.period.startDate,
      endDate: g.period.endDate,
      ...(g.period.noApply ? { noApply: true } : {}),
    },
    ...(g.period.noApply && g.period.rawText ? { periodNote: g.period.rawText.replace(/\s+/g, ' ').slice(0, 60) } : {}),
  };
}
