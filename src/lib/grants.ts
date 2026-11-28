// 빌드 타임 데이터 접근 헬퍼 (astro:content). 클라이언트 번들에서 import 하지 말 것.
import { getCollection } from 'astro:content';
import type { Grant } from './schema';
import type { GrantIndexItem } from './filter';
import { diffDays } from './date';

const REMOVED_KEEP_DAYS = 365; // 엣지케이스 #10: removed 후 12개월 경과 공고는 빌드 제외

export async function loadAllGrants(): Promise<Grant[]> {
  const entries = await getCollection('grants');
  return entries.map((e) => e.data).sort((a, b) => a.id.localeCompare(b.id));
}

/** 페이지를 만들 공고 (active + 12개월 이내 removed). */
export function isBuildable(g: Grant, today: string): boolean {
  return g.lifecycle === 'active' || diffDays(g.lastSeenAt, today) <= REMOVED_KEEP_DAYS;
}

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
    period: {
      kind: g.period.kind,
      startDate: g.period.startDate,
      endDate: g.period.endDate,
      ...(g.period.noApply ? { noApply: true } : {}),
    },
    ...(g.period.noApply && g.period.rawText ? { periodNote: g.period.rawText.replace(/\s+/g, ' ').slice(0, 60) } : {}),
  };
}
