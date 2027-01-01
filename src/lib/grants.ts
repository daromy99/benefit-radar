// 빌드 타임 데이터 접근 헬퍼 (astro:content). 클라이언트 번들에서 import 하지 말 것.
import { getCollection } from 'astro:content';
import type { Grant } from './schema';
import { diffDays, todayKST } from './date';
import { indexableGrantIds } from './dedupe';

const REMOVED_KEEP_DAYS = 365; // 엣지케이스 #10: removed 후 12개월 경과 공고는 빌드 제외

export async function loadAllGrants(): Promise<Grant[]> {
  const entries = await getCollection('grants');
  return entries.map((e) => e.data).sort((a, b) => a.id.localeCompare(b.id));
}

/** 페이지를 만들 공고 (active + 12개월 이내 removed). */
export function isBuildable(g: Grant, today: string): boolean {
  return g.lifecycle === 'active' || diffDays(g.lastSeenAt, today) <= REMOVED_KEEP_DAYS;
}

export { isListed, toIndexItem } from './grant-index';

/**
 * 색인 가능한 공고 id 집합(활성·indexable·비얇음·마감 아님 + 같은 groupKey 대표 1장).
 * 페이지 수만큼 반복 계산하지 않도록 빌드 1회 동안 캐시한다.
 */
let indexableIdsPromise: Promise<Set<string>> | null = null;
export function loadIndexableGrantIds(): Promise<Set<string>> {
  if (!indexableIdsPromise) {
    indexableIdsPromise = loadAllGrants().then((all) => indexableGrantIds(all, todayKST()));
  }
  return indexableIdsPromise;
}
