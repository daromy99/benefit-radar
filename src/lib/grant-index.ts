// 순수 함수 (astro:content 비의존) — vitest/워커에서도 사용.
import type { Grant } from './schema';
import type { GrantIndexItem } from './filter';
import { extractBenefitAmount } from './benefit-amount';

/** 목록·추천에 노출할 공고 (active 만). */
export function isListed(g: Grant): boolean {
  return g.lifecycle === 'active';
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
    amountHint: g.benefit.amountText
      ? null
      : extractBenefitAmount({ headline: g.benefit.headline, summary3: g.summary3, benefitTypes: g.benefitTypes }),
    period: {
      kind: g.period.kind,
      startDate: g.period.startDate,
      endDate: g.period.endDate,
      ...(g.period.noApply ? { noApply: true } : {}),
    },
    ...(g.period.noApply && g.period.rawText ? { periodNote: g.period.rawText.replace(/\s+/g, ' ').slice(0, 60) } : {}),
  };
}
