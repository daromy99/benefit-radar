// 구독자 조건 매칭과 일일 묶음 구성 (순수 함수).
import { AUDIENCES, BENEFIT_TYPES } from '../constants';
import { addDays, diffDays } from '../date';
import type { Grant } from '../schema';
import { getStatus } from '../status';
import type { Digest, DigestItem } from './mail';
import { ANY, intersectsSelection } from './selection';

export const CLOSING_DAYS = 3;
const NEW_WINDOW_DAYS = 7;
const MAX_PER_SECTION = 10;

/**
 * 필터 규칙과 동일하게 구독자 조건을 공고에 맞춘다.
 * - 지역: 특정 지역을 고르면 전국 공고도 포함, '전국'만 고르면 전고 공고만.
 * - 대상(`target`): 고른 대상 중 하나라도 공고 대상에 있으면 통과('전체'는 모두 통과).
 * - 혜택 유형(`benefitTypes`): 고른 유형 중 하나라도 겹치면 통과('전체'는 모두 통과).
 */
export function matchesSubscriber(
  g: Pick<Grant, 'regions' | 'audiences' | 'benefitTypes'>,
  region: string,
  target: string,
  benefitTypes: string | null | undefined = ANY,
): boolean {
  if (!intersectsSelection(target, g.audiences, AUDIENCES)) return false;
  if (!intersectsSelection(benefitTypes, g.benefitTypes, BENEFIT_TYPES)) return false;
  if (region === ANY) return true;
  if (g.regions.includes('전국')) return true;
  return region === '전국' ? false : g.regions.includes(region as Grant['regions'][number]);
}

function toItem(g: Grant): DigestItem {
  return { id: g.id, title: g.title, agency: g.agency, endDate: g.period.endDate };
}

export interface DigestSub {
  region: string;
  target_group: string;
  /** 0002 마이그레이션 이전에 저장된 행은 없다(→ '전체'로 본다). */
  benefit_types?: string | null;
  verified_at: string | null;
  last_notified_on: string | null;
}

/** 발송할 내용이 없으면 null. */
export function buildDigest(sub: DigestSub, grants: Grant[], today: string): Digest | null {
  const floor = addDays(today, -NEW_WINDOW_DAYS);
  const lastSeen = sub.last_notified_on ?? sub.verified_at?.slice(0, 10) ?? today;
  const since = lastSeen > floor ? lastSeen : floor;
  const dueDate = addDays(today, CLOSING_DAYS);

  const mine = grants.filter(
    (g) =>
      g.lifecycle === 'active' &&
      !g.isSample &&
      matchesSubscriber(g, sub.region, sub.target_group, sub.benefit_types ?? ANY),
  );
  const closing = mine.filter(
    (g) => g.period.kind === 'fixed' && g.period.endDate === dueDate && diffDays(today, dueDate) === CLOSING_DAYS,
  );
  const closingIds = new Set(closing.map((g) => g.id));
  const fresh = mine.filter(
    (g) =>
      !closingIds.has(g.id) &&
      g.firstSeenAt > since &&
      g.firstSeenAt <= today &&
      getStatus(g.period, today) !== 'closed',
  );
  if (!closing.length && !fresh.length) return null;
  const byDue = (a: Grant, b: Grant) => a.title.localeCompare(b.title, 'ko');
  return {
    closingItems: closing.sort(byDue).slice(0, MAX_PER_SECTION).map(toItem),
    closingTotal: closing.length,
    newItems: fresh.sort(byDue).slice(0, MAX_PER_SECTION).map(toItem),
    newTotal: fresh.length,
  };
}
