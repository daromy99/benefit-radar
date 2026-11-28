import { createHash } from 'node:crypto';

/** 키를 정렬한 안정적 JSON (해시·파일 저장 공용). 줄바꿈 없는 한 줄 형태. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

export function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(value as object).sort()) out[k] = sortKeys((value as Record<string, unknown>)[k]);
    return out;
  }
  return value;
}

/** 정규화된 원천 필드의 sha256 (앞 16자). */
export function sourceHash(fields: unknown): string {
  return createHash('sha256').update(canonicalJson(fields)).digest('hex').slice(0, 16);
}
