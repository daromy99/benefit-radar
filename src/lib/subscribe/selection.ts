// 다중 선택 값(대상·혜택 유형)의 저장·검증·매칭 규칙 (순수 함수).
// DB 컬럼은 TEXT 그대로 쓰고, '전체' 또는 허용값을 허용 순서대로 정렬한 쉼표 구분 문자열로 저장한다.
// 예) '전체', 'worker,parent', 'cash,housing'
import { AUDIENCES, BENEFIT_TYPES } from '../constants';

/** 아무것도 고르지 않은 상태 = 전체. */
export const ANY = '전체';

/** 한 요청에서 받아들이는 값 개수 상한 (본문 남용 방지 — 6·5개보다 넉넉하다). */
const MAX_ITEMS = 16;

/** 저장값('전체' 또는 'a,b') → 허용값 배열(허용 순서). 알 수 없는 값은 버린다. */
export function selectionValues(stored: string | null | undefined, allowed: readonly string[]): string[] {
  if (!stored || stored === ANY) return [];
  const picked = stored.split(',').map((s) => s.trim());
  return allowed.filter((v) => picked.includes(v));
}

/** 값 배열 → 저장값. 아무것도 없거나 허용값을 모두 골랐으면 '전체'로 정규화한다. */
export function joinSelection(values: readonly string[], allowed: readonly string[]): string {
  const picked = allowed.filter((v) => values.includes(v));
  if (picked.length === 0 || picked.length === allowed.length) return ANY;
  return picked.join(',');
}

/**
 * 요청 값(배열 · 쉼표 문자열 · '전체')을 저장값으로 정규화한다.
 * - 없음·빈 값 → '전체'
 * - 허용되지 않은 값이 하나라도 섞이면 null (요청 거부)
 */
export function parseSelection(raw: unknown, allowed: readonly string[]): string | null {
  if (raw === undefined || raw === null) return ANY;
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (s === '' || s === ANY) return ANY;
    const parts = s.split(',').map((p) => p.trim());
    if (parts.some((p) => !allowed.includes(p))) return null;
    return joinSelection(parts, allowed);
  }
  if (Array.isArray(raw)) {
    if (raw.length > MAX_ITEMS) return null;
    const parts: string[] = [];
    for (const v of raw) {
      if (v === undefined || v === null || v === '') continue;
      if (typeof v !== 'string' || !allowed.includes(v)) return null;
      parts.push(v);
    }
    return joinSelection(parts, allowed);
  }
  return null;
}

/** 고른 값과 공고 값이 하나라도 겹치면 true. '전체'는 항상 통과. */
export function intersectsSelection(
  stored: string | null | undefined,
  values: readonly string[],
  allowed: readonly string[],
): boolean {
  const picked = selectionValues(stored, allowed);
  if (!picked.length) return true;
  return picked.some((v) => values.includes(v));
}

/** 저장값 → 한국어 라벨('전체' 또는 '직장인 · 육아·학부모'). */
export function selectionLabels(
  stored: string | null | undefined,
  allowed: readonly string[],
  labels: Record<string, string>,
): string {
  const picked = selectionValues(stored, allowed);
  if (!picked.length) return ANY;
  return picked.map((v) => labels[v] ?? v).join(' · ');
}

export const parseAudiences = (raw: unknown): string | null => parseSelection(raw, AUDIENCES);
export const parseBenefitTypes = (raw: unknown): string | null => parseSelection(raw, BENEFIT_TYPES);
