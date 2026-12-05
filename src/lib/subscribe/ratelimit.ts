import type { SubDb } from './types';

/** 고정 구간 카운터. 이번 호출을 포함한 횟수가 limit 을 넘으면 false. */
export async function allow(db: SubDb, scope: string, id: string, limit: number, windowSec: number, nowMs: number): Promise<boolean> {
  const bucket = Math.floor(nowMs / (windowSec * 1000));
  const key = `${scope}:${id}:${bucket}`;
  const expires = (bucket + 1) * windowSec * 1000;
  const rows = await db.all<{ count: number }>(
    'INSERT INTO rate_limits (key, count, expires_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count',
    [key, expires],
  );
  return (rows[0]?.count ?? 1) <= limit;
}

export async function purgeExpired(db: SubDb, nowMs: number): Promise<number> {
  return (await db.run('DELETE FROM rate_limits WHERE expires_at < ?', [nowMs])).changes;
}
