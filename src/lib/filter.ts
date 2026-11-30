import type { Audience, BenefitType, Region } from './schema';
import { AUDIENCES, BENEFIT_TYPES } from './constants';
import { REGION_CHIPS, STATUS_CHIPS } from './labels';
import { getStatus, statusRank, type PeriodLike, type Status } from './status';

/** 필터·정렬·검색에 필요한 최소 필드 (경량 인덱스 JSON 과 동일한 모양). */
export interface GrantIndexItem {
  id: string;
  title: string;
  agency: string;
  audiences: Audience[];
  regions: Region[];
  regionDetail: string | null;
  benefitTypes: BenefitType[];
  headline: string;
  amountText: string | null;
  period: PeriodLike;
  /** noApply 공고에서만: 공고 원문 기한 텍스트(카드에 그대로 노출) */
  periodNote?: string;
}

export interface FilterState {
  q: string;
  audiences: string[];
  regions: string[];
  types: string[];
  statuses: string[];
}

export type FilterGroup = 'audiences' | 'regions' | 'types' | 'statuses';

export const EMPTY_FILTER: FilterState = { q: '', audiences: [], regions: [], types: [], statuses: [] };

const MAJOR_REGIONS: readonly string[] = ['전국', '서울', '경기', '인천'];

/** 검색용 정규화: NFC, 소문자, 공백·기호 제거. */
export function normalizeText(s: string): string {
  return s.normalize('NFC').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
}

function toggle(list: string[], value: string): string[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

/**
 * 칩 토글. 그룹 내 OR. '전체'(대상)·'전국'(지역)은 배타적:
 * 전체 → 대상 선택 해제, 전국 → 다른 지역 해제 / 다른 지역 선택 → 전국 해제.
 */
export function toggleChip(state: FilterState, group: FilterGroup, value: string): FilterState {
  if (group === 'audiences' && value === '전체') return { ...state, audiences: [] };
  if (group === 'regions') {
    if (value === '전국') {
      return { ...state, regions: state.regions.length === 1 && state.regions[0] === '전국' ? [] : ['전국'] };
    }
    return { ...state, regions: toggle(state.regions.filter((r) => r !== '전국'), value) };
  }
  return { ...state, [group]: toggle(state[group], value) };
}

export function isEmptyFilter(state: FilterState): boolean {
  return !state.q.trim() && !state.audiences.length && !state.regions.length && !state.types.length && !state.statuses.length;
}

function matchesRegion(item: GrantIndexItem, selected: string[]): boolean {
  if (!selected.length) return true;
  // '전국'만 선택: 전국 공고만.
  if (selected.length === 1 && selected[0] === '전국') return item.regions.includes('전국');
  // 특정 지역 선택: 전국 공고도 포함 (엣지케이스 #18).
  if (item.regions.includes('전국')) return true;
  return selected.some((sel) =>
    sel === '기타' ? item.regions.some((r) => !MAJOR_REGIONS.includes(r)) : item.regions.includes(sel as Region),
  );
}

function matchesStatus(status: Status, selected: string[]): boolean {
  if (!selected.length) return true;
  return selected.some((s) => {
    if (s === 'open') return status === 'open' || status === 'closing' || status === 'always' || status === 'budget';
    if (s === 'closing') return status === 'closing';
    return false;
  });
}

export function matchesQuery(item: GrantIndexItem, q: string): boolean {
  const tokens = q.split(/\s+/).map(normalizeText).filter(Boolean);
  if (!tokens.length) return true;
  const hay = normalizeText(`${item.title} ${item.agency} ${item.headline}`);
  return tokens.every((t) => hay.includes(t));
}

/** 그룹 내 OR, 그룹 간 AND. */
export function matchesFilter(item: GrantIndexItem, state: FilterState, today: string): boolean {
  if (state.audiences.length && !item.audiences.some((a) => state.audiences.includes(a))) return false;
  if (!matchesRegion(item, state.regions)) return false;
  if (state.types.length && !item.benefitTypes.some((t) => state.types.includes(t))) return false;
  if (!matchesStatus(getStatus(item.period, today), state.statuses)) return false;
  return matchesQuery(item, state.q);
}

export function filterGrants<T extends GrantIndexItem>(items: T[], state: FilterState, today: string): T[] {
  return items.filter((it) => matchesFilter(it, state, today));
}

/** 마감 임박 → 접수중(마감 빠른 순) → 상시/예산 → 예정 → 미정 → 마감. */
export function sortGrants<T extends GrantIndexItem>(items: T[], today: string): T[] {
  return [...items].sort((a, b) => {
    const sa = getStatus(a.period, today);
    const sb = getStatus(b.period, today);
    if (sa !== sb && statusRank(sa) !== statusRank(sb)) return statusRank(sa) - statusRank(sb);
    if (sa === 'closed' && sb === 'closed') {
      const d = (b.period.endDate ?? '').localeCompare(a.period.endDate ?? ''); // 최근 마감 먼저
      if (d) return d;
    } else {
      const d = (a.period.endDate ?? '9999-99-99').localeCompare(b.period.endDate ?? '9999-99-99');
      if (d) return d;
    }
    return a.title.localeCompare(b.title, 'ko') || a.id.localeCompare(b.id);
  });
}

// ---------- URL 쿼리 동기화 (?a=youth&r=서울&t=cash&s=open&q=...) ----------

function pick(raw: string | null, allowed: readonly string[]): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const v of raw.split(',')) if (allowed.includes(v) && !out.includes(v)) out.push(v);
  return out;
}

export function parseQuery(search: string): FilterState {
  const p = new URLSearchParams(search);
  let regions = pick(p.get('r'), REGION_CHIPS);
  if (regions.includes('전국') && regions.length > 1) regions = ['전국'];
  return {
    q: (p.get('q') ?? '').slice(0, 100),
    audiences: pick(p.get('a'), AUDIENCES),
    regions,
    types: pick(p.get('t'), BENEFIT_TYPES),
    statuses: pick(p.get('s'), STATUS_CHIPS),
  };
}

export function serializeQuery(state: FilterState): string {
  const p = new URLSearchParams();
  if (state.audiences.length) p.set('a', state.audiences.join(','));
  if (state.regions.length) p.set('r', state.regions.join(','));
  if (state.types.length) p.set('t', state.types.join(','));
  if (state.statuses.length) p.set('s', state.statuses.join(','));
  if (state.q.trim()) p.set('q', state.q.trim());
  const s = p.toString();
  return s ? `?${s}` : '';
}
