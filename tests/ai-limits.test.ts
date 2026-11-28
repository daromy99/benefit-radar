import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GeminiProvider, RateLimitError, parseRetryDelayMs, retryWaitMs, throttleIntervalMs } from '../scripts/ai/gemini';
import { MockAiProvider } from '../scripts/ai/mock';
import type { AiInput, AiProvider } from '../scripts/ai/provider';
import { aiPriority, comparePriority, parseTimeBudget, runSync } from '../scripts/sync';
import type { GrantDraft, SourceAdapter } from '../scripts/sources/types';
import { addDays } from '../src/lib/date';

const TODAY = '2026-11-28';
type Period = GrantDraft['period'];
const fixed = (end: string, start: string | null = null): Period => ({ kind: 'fixed', startDate: start, endDate: end, rawText: end });
const kind = (k: 'always' | 'budget' | 'unknown'): Period => ({ kind: k, startDate: null, endDate: null, rawText: k });

interface Cand {
  draft: GrantDraft;
  existing?: never;
}
function cand(period: Period, benefitTypes: string[] = ['cash']): Cand {
  return { draft: { period, benefitTypes } as unknown as GrantDraft };
}
const order = (...ps: Cand[]) => [...ps].sort((a, b) => comparePriority(aiPriority(a, TODAY), aiPriority(b, TODAY)));

describe('AI 우선순위', () => {
  it('상태 순서: 마감임박 > 접수중 > 예산소진시 > 상시 > 접수예정 > 미정 > 마감', () => {
    const items = {
      closed: cand(fixed(addDays(TODAY, -3))),
      unknown: cand({ kind: 'fixed', startDate: null, endDate: null, rawText: '' }),
      upcoming: cand(fixed(addDays(TODAY, 60), addDays(TODAY, 10))),
      always: cand(kind('always')),
      budget: cand(kind('budget')),
      open: cand(fixed(addDays(TODAY, 40))),
      closing: cand(fixed(addDays(TODAY, 3))),
    };
    const expected = ['closing', 'open', 'budget', 'always', 'upcoming', 'unknown', 'closed'].map((k) => items[k as keyof typeof items]);
    expect(order(...Object.values(items))).toEqual(expected);
  });
  it('동순위: 빠른 마감 -> 신규 -> 인기 유형', () => {
    const a = cand(fixed(addDays(TODAY, 20)));
    const b = cand(fixed(addDays(TODAY, 10)));
    expect(order(a, b)).toEqual([b, a]);
    const base = fixed(addDays(TODAY, 20));
    const old = { draft: cand(base).draft, existing: {} } as unknown as Cand;
    const fresh = cand(base);
    expect(order(old, fresh)[0]).toBe(fresh);
    const loan = cand(base, ['loan']);
    const cash = cand(base, ['cash']);
    expect(order(loan, cash)[0]).toBe(cash);
  });
  it('AI_TIME_BUDGET_MIN 파싱', () => {
    expect(parseTimeBudget(undefined)).toBe(40);
    expect(parseTimeBudget('0')).toBe(40);
    expect(parseTimeBudget('abc')).toBe(40);
    expect(parseTimeBudget('15')).toBe(15);
  });
});

describe('Gemini 스로틀·재시도', () => {
  const input = { title: 't', sections: { target: '', support: '', exclusions: '', documents: '', howTo: '' } } as unknown as AiInput;
  const okBody = { candidates: [{ content: { parts: [{ text: '{"a":1}' }] } }] };
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  function harness(responses: Array<() => Response>, rpm?: string) {
    let t = 0;
    const sleeps: number[] = [];
    let n = 0;
    const provider = new GeminiProvider('k', {
      model: 'm',
      rpm,
      now: () => t,
      sleep: async (ms) => {
        sleeps.push(ms);
        t += ms;
      },
      fetch: (async () => responses[Math.min(n++, responses.length - 1)]()) as unknown as typeof fetch,
    });
    return { provider, sleeps, calls: () => n };
  }

  it('GEMINI_RPM 에서 간격 계산, 잘못된 값은 4000ms', () => {
    expect(throttleIntervalMs('15')).toBe(4000);
    expect(throttleIntervalMs('30')).toBe(2000);
    expect(throttleIntervalMs('0')).toBe(4000);
    expect(throttleIntervalMs('-3')).toBe(4000);
    expect(throttleIntervalMs('abc')).toBe(4000);
    expect(throttleIntervalMs(undefined)).toBe(4000);
  });
  it('연속 호출 사이에 최소 간격을 둔다', async () => {
    const { provider, sleeps } = harness([() => json(200, okBody)], '15');
    await provider.enrich(input);
    await provider.enrich(input);
    expect(sleeps).toEqual([4000]);
  });
  it('429 retryDelay 만큼 기다린 뒤 재시도해 성공', async () => {
    const err = { error: { details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '27s' }] } };
    const { provider, sleeps, calls } = harness([() => json(429, err), () => json(200, okBody)]);
    expect(await provider.enrich(input)).toEqual({ a: 1 });
    expect(calls()).toBe(2);
    expect(sleeps).toEqual([27_000]);
  });
  it('대기 시간: retryDelay, Retry-After, 지수 백오프, 최대 60초', () => {
    expect(parseRetryDelayMs({ error: { details: [{ retryDelay: '1.5s' }] } })).toBe(1500);
    expect(parseRetryDelayMs({})).toBeNull();
    expect(retryWaitMs(null, '7', 0)).toBe(7000);
    expect(retryWaitMs(null, null, 0)).toBe(10_000);
    expect(retryWaitMs(null, null, 1)).toBe(20_000);
    expect(retryWaitMs(null, null, 2)).toBe(40_000);
    expect(retryWaitMs({ error: { details: [{ retryDelay: '300s' }] } }, null, 0)).toBe(60_000);
  });
  it('429 가 3회 재시도 후에도 계속되면 RateLimitError, 503 은 재시도로 복구', async () => {
    const { provider, sleeps, calls } = harness([() => json(429, {})]);
    await expect(provider.enrich(input)).rejects.toBeInstanceOf(RateLimitError);
    expect(calls()).toBe(4);
    expect(sleeps.filter((s) => s >= 10_000)).toEqual([10_000, 20_000, 40_000]);
    const h2 = harness([() => json(503, {}), () => json(200, okBody)]);
    expect(await h2.provider.enrich(input)).toEqual({ a: 1 });
  });
  it('429/503 이외 오류는 재시도하지 않는다', async () => {
    const { provider, calls } = harness([() => json(400, {})]);
    await expect(provider.enrich(input)).rejects.toThrow('HTTP 400');
    expect(calls()).toBe(1);
  });
});

describe('AI 루프: 서킷 브레이커와 시간 예산', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'br-ai-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const base = () => ({ grantsDir: join(dir, 'g'), stateDir: join(dir, 's'), today: TODAY, log: () => {}, env: {} });

  const adapter = (n: number): SourceAdapter<string> => ({
    id: 'fake',
    sources: ['gov24'],
    gate: () => ({ enabled: true }),
    async fetchList() {
      return { items: Array.from({ length: n }, (_, i) => String(100 + i)), apiCalls: 1 };
    },
    toDraft(id): GrantDraft {
      return {
        source: 'gov24',
        sourceId: id,
        sourceUrl: 'https://www.gov.kr/portal/x',
        applyUrl: null,
        title: `테스트 지원사업 ${id}`,
        agency: '테스트기관',
        audiences: ['youth'],
        regions: ['전국'],
        regionDetail: null,
        benefitTypes: ['cash'],
        benefit: { headline: '지원합니다', amountText: null },
        period: { kind: 'always', startDate: null, endDate: null, rawText: '상시' },
        sections: { target: '', support: '', exclusions: '', documents: '', howTo: '' },
        isSample: false,
      };
    },
  });

  it('3건 연속 RateLimitError 면 중단하고 나머지는 이월(실패 아님)', async () => {
    let calls = 0;
    const provider: AiProvider = { id: 'x', enrich: async () => (calls++, Promise.reject(new RateLimitError('HTTP 429'))) };
    const logs: string[] = [];
    const r = await runSync({ source: 'real', ...base(), log: (m) => logs.push(m), ai: provider, adapters: [adapter(10)], maxAi: 10 });
    expect(calls).toBe(3);
    expect(r.report.ai).toMatchObject({ candidates: 10, processed: 0, failed: 3, rateLimited: 3, deferred: 7, stoppedReason: 'quota' });
    expect(logs.some((l) => l.includes('호출 한도 초과가 계속되어') && l.includes('남은 7건'))).toBe(true);
  });
  it('중간에 성공이 끼면 연속 카운트가 초기화된다', async () => {
    const inner = new MockAiProvider();
    let i = 0;
    const provider: AiProvider = {
      id: 'x',
      enrich: (inp) => (++i % 3 === 0 ? inner.enrich(inp) : Promise.reject(new RateLimitError('HTTP 429'))),
    };
    const r = await runSync({ source: 'real', ...base(), ai: provider, adapters: [adapter(9)], maxAi: 9 });
    expect(r.report.ai.stoppedReason).toBeNull();
    expect(r.report.ai).toMatchObject({ processed: 3, rateLimited: 6, deferred: 0 });
  });
  it('시간 예산을 넘기면 새 항목을 시작하지 않고 이월', async () => {
    let t = 0;
    const inner = new MockAiProvider();
    const provider: AiProvider = { id: 'x', enrich: async (inp) => ((t += 60_000), inner.enrich(inp)) };
    const r = await runSync({
      source: 'real',
      ...base(),
      ai: provider,
      adapters: [adapter(10)],
      maxAi: 10,
      aiTimeBudgetMin: 3,
      now: () => t,
    });
    // 경과가 3분을 초과(>)할 때만 중단 -> 4건 처리(4분 경과) 후 5번째 시작 직전에 중단
    expect(r.report.ai).toMatchObject({ processed: 4, failed: 0, deferred: 6, stoppedReason: 'time' });
  });
});
