// GitHub Actions 에서 D1 을 읽고 쓰는 REST 어댑터 (wrangler 없이 fetch 만 사용).
import type { SubDb } from '../../src/lib/subscribe/types';

export function createD1Rest(o: { accountId: string; databaseId: string; apiToken: string; fetchImpl?: typeof fetch }): SubDb {
  const f = o.fetchImpl ?? fetch;
  const url = `https://api.cloudflare.com/client/v4/accounts/${o.accountId}/d1/database/${o.databaseId}/query`;
  async function query(sql: string, params: unknown[]) {
    const res = await f(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${o.apiToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ sql, params }),
    });
    const j = (await res.json().catch(() => null)) as {
      success?: boolean;
      errors?: Array<{ message: string }>;
      result?: Array<{ results?: unknown[]; meta?: { changes?: number } }>;
    } | null;
    if (!res.ok || !j?.success) throw new Error(`D1 REST 실패 (HTTP ${res.status}): ${j?.errors?.[0]?.message ?? '알 수 없는 오류'}`);
    return j.result?.[0] ?? {};
  }
  return {
    async all<T>(sql: string, params: unknown[] = []) {
      return ((await query(sql, params)).results ?? []) as T[];
    },
    async run(sql: string, params: unknown[] = []) {
      return { changes: (await query(sql, params)).meta?.changes ?? 0 };
    },
  };
}
