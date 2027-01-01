import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import worker from '../worker/index';

const CANON = 'https://mybenefitradar.com';
const TOKEN = 'a'.repeat(64);

function fakeDb() {
  const calls: Array<{ sql: string; params: unknown[] }> = [];
  return {
    calls,
    prepare: (sql: string) => ({ bind: (...params: unknown[]) => ({ run: async () => void calls.push({ sql, params }) }) }),
  };
}

describe('이전 서비스 뒷정리 Worker', () => {
  it.each(['GET', 'POST'])('이미 보낸 메일의 수신거부 링크(%s)는 구독자 행을 삭제한다', async (method) => {
    const DB = fakeDb();
    const res = await worker.fetch(new Request(`${CANON}/api/unsubscribe?token=${TOKEN}`, { method }), { DB });
    expect(res.status).toBe(200);
    expect(DB.calls).toEqual([{ sql: 'DELETE FROM subscribers WHERE unsubscribe_token = ?', params: [TOKEN] }]);
  });

  it('잘못된 토큰은 400, DB 오류는 완료라고 하지 않고 503', async () => {
    const DB = fakeDb();
    expect((await worker.fetch(new Request(`${CANON}/api/unsubscribe?token=x`), { DB })).status).toBe(400);
    expect(DB.calls).toHaveLength(0);
    expect((await worker.fetch(new Request(`${CANON}/api/unsubscribe?token=${TOKEN}`), {})).status).toBe(503);
  });

  it('run_worker_first 의 나머지 옛 경로는 모두 410 이고 리다이렉트하지 않는다', async () => {
    const list = /"run_worker_first":\s*\[([^\]]+)\]/.exec(readFileSync('wrangler.jsonc', 'utf8'))![1]!;
    const paths = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]!).filter((p) => p !== '/api/unsubscribe');
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) {
      const res = await worker.fetch(new Request(CANON + p), { DB: fakeDb() });
      expect(res.status, p).toBe(410);
      expect(res.headers.get('location')).toBeNull();
    }
  });

  it('workers.dev 에서는 noindex, nofollow 로 강화한다', async () => {
    const res = await worker.fetch(new Request('https://benefit-radar.hyetaek-radar.workers.dev/mcp'), {});
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow');
  });
});
