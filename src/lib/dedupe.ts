// 같은 groupKey(같은 사업)의 지역 변형 공고 중 색인 대표 1장을 고르는 순수 함수.
// 공고 상세(noindex)와 astro.config.mjs(사이트맵 제외)가 같은 기준을 쓴다.
import { getStatus, type PeriodLike } from './status';
import { grantContentLength, isThinGrant } from './thin';

export interface DedupeGrantLike {
  id: string;
  groupKey: string;
  lifecycle: string;
  indexable: boolean;
  regions: readonly string[];
  regionDetail?: string | null;
  /** 기간 — 마감(closed)·지난 연도 문구는 색인에서 뺀다 */
  period: PeriodLike;
  verifiedAt?: string;
  lastSeenAt?: string;
  summary3?: string[];
  eligibility?: string[];
  documents?: string[];
}

/** 색인 후보: 활성·indexable·내용이 얇지 않고, 아직 마감되지 않은 공고. */
export function isIndexEligibleGrant(g: DedupeGrantLike, today: string): boolean {
  if (g.indexable !== true || g.lifecycle !== 'active' || isThinGrant(g)) return false;
  // 마감 공고는 30일 뒤 삭제(404)되므로 사이트맵·색인에서 미리 뺀다.
  // 기간 문구가 마감·지난 연도를 뜻하는데 저장된 kind 가 옛 파싱 결과여도 getStatus 가 기간 원문으로 판정한다.
  return getStatus(g.period, today) !== 'closed';
}

/**
 * 같은 groupKey 안에서 대표 1장을 고르는 순서 (작을수록 우선).
 * 1. 전국 공고 — 지역 변형 중 가장 넓은 대상을 아우른다.
 * 2. 지역 상세(시·군·구)가 없는 공고 — 시·도 단위 광역 공고.
 * 3. 본문이 더 충실한 공고 — 자격·서류·요약 글자 수가 많은 쪽.
 * 4. 더 최근에 확인된 공고 — verifiedAt, lastSeenAt 내림차순.
 * 5. id 오름차순 — 완전히 같을 때 빌드마다 같은 결과를 보장.
 */
export function compareRepresentative(a: DedupeGrantLike, b: DedupeGrantLike): number {
  const nationalA = a.regions.includes('전국') ? 0 : 1;
  const nationalB = b.regions.includes('전국') ? 0 : 1;
  if (nationalA !== nationalB) return nationalA - nationalB;

  const detailA = a.regionDetail ? 1 : 0;
  const detailB = b.regionDetail ? 1 : 0;
  if (detailA !== detailB) return detailA - detailB;

  const lengthA = grantContentLength(a);
  const lengthB = grantContentLength(b);
  if (lengthA !== lengthB) return lengthB - lengthA;

  const verifiedA = a.verifiedAt ?? '';
  const verifiedB = b.verifiedAt ?? '';
  if (verifiedA !== verifiedB) return verifiedB.localeCompare(verifiedA);

  const seenA = a.lastSeenAt ?? '';
  const seenB = b.lastSeenAt ?? '';
  if (seenA !== seenB) return seenB.localeCompare(seenA);

  return a.id.localeCompare(b.id);
}

/** groupKey별 색인 대표 1장. groupKey가 비었거나 색인 후보가 아닌 공고는 넣지 않는다. */
export function findGroupRepresentatives<T extends DedupeGrantLike>(grants: readonly T[], today: string): Map<string, T> {
  const reps = new Map<string, T>();
  for (const g of grants) {
    if (!g.groupKey || !isIndexEligibleGrant(g, today)) continue;
    const prev = reps.get(g.groupKey);
    if (!prev || compareRepresentative(g, prev) < 0) reps.set(g.groupKey, g);
  }
  return reps;
}

/** 색인 가능한 공고 id 집합. 같은 groupKey에서는 대표 1장만 들어간다. */
export function indexableGrantIds<T extends DedupeGrantLike>(grants: readonly T[], today: string): Set<string> {
  const reps = findGroupRepresentatives(grants, today);
  const ids = new Set<string>();
  for (const g of grants) {
    if (!isIndexEligibleGrant(g, today)) continue;
    if (!g.groupKey || reps.get(g.groupKey)?.id === g.id) ids.add(g.id);
  }
  return ids;
}

/** 같은 groupKey의 다른 후보가 대표로 뽑혀 이 공고가 지역 변형(noindex)이 되는지. */
export function isDuplicateGroupVariant(g: DedupeGrantLike, reps: Map<string, DedupeGrantLike>): boolean {
  if (!g.groupKey) return false;
  const rep = reps.get(g.groupKey);
  return rep !== undefined && rep.id !== g.id;
}
