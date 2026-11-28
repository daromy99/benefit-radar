import { existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GrantSchema, type Grant } from '../../src/lib/schema';
import { sortKeys } from './hash';

/** 키 정렬 + 2칸 들여쓰기 + 끝 개행. Git diff 최소화. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(sortKeys(value), null, 2) + '\n';
}

export function readGrants(dir: string): Grant[] {
  if (!existsSync(dir)) return [];
  const out: Grant[] = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json')).sort()) {
    const raw = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    const parsed = GrantSchema.safeParse(raw);
    if (!parsed.success) throw new Error(`잘못된 공고 파일 ${f}: ${parsed.error.message}`);
    out.push(parsed.data);
  }
  return out;
}

/** 내용이 바뀐 경우에만 쓴다. 쓰면 true. */
export function writeGrant(dir: string, grant: Grant): boolean {
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${grant.id}.json`);
  const next = stableStringify(grant);
  if (existsSync(file) && readFileSync(file, 'utf8') === next) return false;
  writeFileSync(file, next, 'utf8');
  return true;
}

export function deleteGrant(dir: string, id: string): void {
  const file = join(dir, `${id}.json`);
  if (existsSync(file)) unlinkSync(file);
}

export const REMOVE_AFTER_MISSES = 3;

/** 엣지케이스 #4: 연속 3회 미수신 시에만 removed. */
export function markMissed(g: Grant): Grant {
  const missCount = g.missCount + 1;
  return { ...g, missCount, lifecycle: missCount >= REMOVE_AFTER_MISSES ? 'removed' : g.lifecycle };
}
