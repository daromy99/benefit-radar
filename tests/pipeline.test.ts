import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getStatus } from '../src/lib/status';
import { readGrants } from '../scripts/lib/store';
import { runSync } from '../scripts/sync';
import { MockAiProvider } from '../scripts/ai/mock';
import type { AiProvider } from '../scripts/ai/provider';
import { addDays } from '../src/lib/date';
import { isStaleClosed, parseRetentionDays } from '../scripts/lib/retention';
import type { GrantDraft, SourceAdapter } from '../scripts/sources/types';

const TODAY = '2026-11-28';
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'br-test-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const base = () => ({ grantsDir: join(dir, 'grants'), stateDir: join(dir, 'state'), today: TODAY, log: () => {}, env: {} });

describe('mock 파이프라인 (샘플 20건)', () => {
  it('정확히 20건을 만들고 표 D 와 일치', async () => {
    const { exitCode } = await runSync({ source: 'mock', ...base() });
    expect(exitCode).toBe(0);
    expect(readdirSync(join(dir, 'grants')).filter((f) => f.endsWith('.json'))).toHaveLength(20);

    const grants = readGrants(join(dir, 'grants'));
    const by = (n: string) => grants.find((g) => g.sourceId === n)!;
    const st = (n: string) => getStatus(by(n).period, TODAY);

    expect(grants.every((g) => g.isSample && g.source === 'sample' && g.id === `sample-${g.sourceId}`)).toBe(true);
    expect(grants.every((g) => g.sourceUrl.startsWith('https://www.example.com/sample/'))).toBe(true);

    // 상태 경계
    expect(st('001')).toBe('always');
    expect(st('002')).toBe('open');
    expect(st('003')).toBe('closing');
    expect(st('005')).toBe('budget');
    expect(by('006').period.endDate).toBe(TODAY);
    expect(st('006')).toBe('closing');
    expect(st('008')).toBe('closed');
    expect(st('010')).toBe('upcoming');
    expect(st('013')).toBe('closed');
    expect(st('019')).toBe('unknown');
    expect(by('019').benefit.amountText).toBeNull();
    expect(by('019').documents).toEqual([]);

    // 대상·지역·유형
    expect(by('006').audiences.sort()).toEqual(['worker', 'youth']);
    expect(by('012').audiences.sort()).toEqual(['founder', 'youth']);
    expect(by('020').audiences.sort()).toEqual(['senior', 'worker']);
    expect(by('015').regions).toEqual(['서울']);
    expect(by('015').regionDetail).toBe('강남구');
    expect(by('016').regions).toEqual(['부산']);
    expect(by('010').benefitTypes).toEqual(['startup']);
    expect(by('004').benefitTypes).toEqual(['cash']);
    expect(by('005').benefitTypes).toEqual(['voucher']);
    expect(by('007').benefitTypes).toEqual(['loan']);
    expect(by('020').title).toMatch(/「.*」/);

    // 중복 그룹화: 같은 groupKey 지만 별개 공고
    expect(by('015').groupKey).toBe(by('016').groupKey);
    expect(by('015').id).not.toBe(by('016').id);

    // AI(mock) 결과: 3줄 요약, grounded
    expect(grants.every((g) => g.summary3.length === 3 && g.ai.generated && g.ai.grounded && g.indexable)).toBe(true);
    expect(by('011').seriesKey).not.toBeNull();
  });

  it('두 번째 실행은 파일 내용이 바뀌지 않는다 (idempotent) + MAX_AI 상한', async () => {
    await runSync({ source: 'mock', ...base() });
    const second = await runSync({ source: 'mock', ...base() });
    expect(second.report.counts).toMatchObject({ new: 0, changed: 0, unchanged: 20 });
    expect(second.report.ai.candidates).toBe(0);

    const capped = await runSync({ source: 'mock', ...base(), grantsDir: join(dir, 'g2'), maxAi: 5 });
    expect(capped.report.ai.processed).toBe(5);
    expect(capped.report.ai.deferred).toBe(15);
    const g = readGrants(join(dir, 'g2'));
    expect(g.filter((x) => x.ai.generated)).toHaveLength(5);
    expect(g.filter((x) => !x.indexable)).toHaveLength(15);
  });
});

type FakePeriod = GrantDraft['period'];
function fakeAdapter(
  ids: string[],
  opts: { fail?: boolean; truncated?: boolean; periods?: Record<string, FakePeriod>; onDetail?: (id: string) => void } = {},
): SourceAdapter<string> {
  return {
    id: 'fake',
    sources: ['gov24'],
    gate: () => ({ enabled: true }),
    async fetchList() {
      if (opts.fail) throw new Error('HTTP 500');
      return { items: ids, apiCalls: 1, ...(opts.truncated ? { truncated: true } : {}) };
    },
    ...(opts.onDetail
      ? {
          async fetchDetail(d: GrantDraft) {
            opts.onDetail!(d.sourceId);
            return null;
          },
        }
      : {}),
    toDraft(id): GrantDraft {
      return {
        source: 'gov24',
        sourceId: id,
        sourceUrl: 'https://www.gov.kr/portal/x',
        applyUrl: 'http://insecure.example.net/apply',
        title: `테스트 지원사업 ${id}`,
        agency: '테스트기관',
        audiences: ['youth'],
        regions: ['전국'],
        regionDetail: null,
        benefitTypes: ['cash'],
        benefit: { headline: '지원합니다', amountText: null },
        period: opts.periods?.[id] ?? { kind: 'always', startDate: null, endDate: null, rawText: '상시' },
        sections: { target: '', support: '', exclusions: '', documents: '', howTo: '' },
        isSample: false,
      };
    },
  };
}
const ids = (n: number) => Array.from({ length: n }, (_, i) => String(100 + i));

describe('라이프사이클·가드', () => {
  it('미수신 3회 연속이어야 removed, 불량 applyUrl 은 제거', async () => {
    const run = (list: string[]) => runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter(list)] });
    await run(ids(20));
    expect(readGrants(join(dir, 'grants'))[0].applyUrl).toBeNull();
    const one = ids(20).slice(1); // 100 이 빠짐
    await run(one);
    await run(one);
    let g = readGrants(join(dir, 'grants')).find((x) => x.sourceId === '100')!;
    expect(g).toMatchObject({ missCount: 2, lifecycle: 'active' });
    await run(one);
    g = readGrants(join(dir, 'grants')).find((x) => x.sourceId === '100')!;
    expect(g).toMatchObject({ missCount: 3, lifecycle: 'removed' });
    await run(ids(20)); // 복귀
    g = readGrants(join(dir, 'grants')).find((x) => x.sourceId === '100')!;
    expect(g).toMatchObject({ missCount: 0, lifecycle: 'active' });
  });

  it('수집 상한에 닿은(truncated) 실행은 안 보인 공고의 missCount 를 올리지 않는다', async () => {
    const run = (list: string[], truncated = false) =>
      runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter(list, { truncated })] });
    await run(ids(20));
    const limited = await run(ids(12), true);
    expect(limited.exitCode).toBe(0);
    expect(limited.report.sources.fake).toMatchObject({ status: 'ok', fetched: 12, truncated: true });
    expect(limited.report.counts.missed).toBe(0);
    expect(readGrants(join(dir, 'grants')).every((g) => g.missCount === 0 && g.lifecycle === 'active')).toBe(true);
    // 공고가 다시 다 보이면 truncated 가 사라진다
    const full = await run(ids(20));
    expect(full.report.sources.fake.truncated).toBeUndefined();
  });

  it('소스 수집 실패 시 missCount 를 올리지 않는다', async () => {
    await runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter(ids(12))] });
    const failed = await runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter([], { fail: true })] });
    expect(failed.exitCode).toBe(0);
    expect(failed.report.sources.fake.status).toBe('failed');
    expect(readGrants(join(dir, 'grants')).every((g) => g.missCount === 0 && g.lifecycle === 'active')).toBe(true);
  });

  it('활성 건수가 30% 넘게 줄면 exit 1 이고 파일을 건드리지 않는다', async () => {
    await runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter(ids(20))] });
    const r = await runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter(ids(20))], dryRun: false });
    expect(r.exitCode).toBe(0);
    // 20 → 12 신규 목록(8건 미수신): 미수신은 missCount 만 오르므로 활성 감소 없음 → 가드는 removed 가 쌓일 때 작동.
    // 직접 가드 시나리오: 3회 누적 후 한 번에 removed 가 30% 를 넘는 경우
    const few = ids(20).slice(0, 12);
    await runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter(few)] });
    await runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter(few)] });
    const guarded = await runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter(few)] });
    expect(guarded.exitCode).toBe(1);
    expect(guarded.report.guard.ok).toBe(false);
    expect(readGrants(join(dir, 'grants')).filter((g) => g.lifecycle === 'removed')).toHaveLength(0);
  });

  it('real 모드는 샘플 파일을 정리한다', async () => {
    await runSync({ source: 'mock', ...base() });
    expect(readGrants(join(dir, 'grants'))).toHaveLength(20);
    const r = await runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter(ids(3))] });
    expect(r.report.counts.purgedSamples).toBe(20);
    expect(readGrants(join(dir, 'grants')).every((g) => !g.isSample)).toBe(true);
  });

  it('real 모드라도 실데이터가 0건이면 샘플을 지우지 않는다 (키 미등록·장애·빈 응답)', async () => {
    await runSync({ source: 'mock', ...base() });
    const gated: SourceAdapter<string> = { ...fakeAdapter([]), gate: () => ({ enabled: false, reason: '키 없음' }) };
    for (const adapters of [[gated], [fakeAdapter([], { fail: true })], [fakeAdapter([])]]) {
      const r = await runSync({ source: 'real', ...base(), ai: null, adapters });
      expect(r.exitCode).toBe(0);
      expect(r.report.counts.purgedSamples).toBe(0);
      expect(readGrants(join(dir, 'grants'))).toHaveLength(20);
    }
  });
});

const fixed = (end: string): FakePeriod => ({ kind: 'fixed', startDate: addDays(end, -10), endDate: end, rawText: `~${end}` });
const ago = (n: number) => addDays(TODAY, -n);

describe('isStaleClosed 경계', () => {
  it('보관 일수 "초과"일 때만 true', () => {
    expect(isStaleClosed(fixed(ago(30)), TODAY, 30)).toBe(false);
    expect(isStaleClosed(fixed(ago(31)), TODAY, 30)).toBe(true);
    expect(isStaleClosed(fixed(ago(1)), TODAY, 0)).toBe(true);
    expect(isStaleClosed(fixed(TODAY), TODAY, 0)).toBe(false);
    expect(isStaleClosed(fixed(addDays(TODAY, 5)), TODAY, 0)).toBe(false);
  });
  it('fixed 외 종류·endDate 없음·접수예정은 절대 정리하지 않는다', () => {
    for (const kind of ['always', 'budget', 'unknown']) {
      expect(isStaleClosed({ kind, endDate: ago(999) }, TODAY, 30)).toBe(false);
    }
    expect(isStaleClosed({ kind: 'fixed', endDate: null }, TODAY, 30)).toBe(false);
    expect(isStaleClosed({ kind: 'fixed', endDate: addDays(TODAY, 40) }, TODAY, 30)).toBe(false);
  });
  it('환경변수 파싱: 비숫자·음수는 30, 0 허용', () => {
    expect(parseRetentionDays(undefined)).toBe(30);
    expect(parseRetentionDays('abc')).toBe(30);
    expect(parseRetentionDays('-5')).toBe(30);
    expect(parseRetentionDays('0')).toBe(0);
    expect(parseRetentionDays('90')).toBe(90);
  });
});

describe('마감 경과 공고 정리', () => {
  const countingAi = () => {
    const seenTitles: string[] = [];
    const inner = new MockAiProvider();
    const provider: AiProvider = { id: 'mock', enrich: async (i) => (seenTitles.push(i.title), inner.enrich(i)) };
    return { provider, seenTitles };
  };

  it('신규 stale 항목은 저장·AI·상세조회 모두 건너뛴다', async () => {
    const { provider, seenTitles } = countingAi();
    const details: string[] = [];
    const periods = { '100': fixed(ago(31)), '101': fixed(ago(30)), '102': fixed(addDays(TODAY, 3)) };
    const r = await runSync({
      source: 'real',
      ...base(),
      ai: provider,
      adapters: [fakeAdapter(['100', '101', '102'], { periods, onDetail: (id) => details.push(id) })],
    });
    expect(r.exitCode).toBe(0);
    expect(readGrants(join(dir, 'grants')).map((g) => g.sourceId).sort()).toEqual(['101', '102']);
    expect(seenTitles.some((t) => t.includes('100'))).toBe(false);
    expect(details).not.toContain('100');
    expect(r.report.counts).toMatchObject({ new: 2, changed: 0, unchanged: 0, prunedClosed: 1 });
    expect(r.report.retentionDays).toBe(30);
    expect(r.report.ai.candidates).toBe(2);
  });

  it('기존 stale 파일은 소스 수집이 실패해도 삭제되고 missed 로 세지 않는다', async () => {
    const periods = { '100': fixed(ago(5)), '101': fixed(ago(5)) };
    await runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter(ids(12), { periods })] });
    const r = await runSync({ source: 'real', ...base(), today: addDays(TODAY, 30), ai: null, adapters: [fakeAdapter([], { fail: true })] });
    expect(r.exitCode).toBe(0);
    expect(r.report.counts).toMatchObject({ prunedClosed: 2, missed: 0 });
    const left = readGrants(join(dir, 'grants'));
    expect(left).toHaveLength(10);
    expect(left.every((g) => g.missCount === 0)).toBe(true);
  });

  it('보관 일수 옵션/환경변수 반영 (0 = 마감 다음 날부터 정리, 음수는 30)', async () => {
    const periods = { '100': fixed(ago(1)), '101': fixed(TODAY) };
    const r = await runSync({ source: 'real', ...base(), ai: null, closedRetentionDays: 0, adapters: [fakeAdapter(['100', '101'], { periods })] });
    expect(r.report.retentionDays).toBe(0);
    expect(readGrants(join(dir, 'grants')).map((g) => g.sourceId)).toEqual(['101']);
    const viaEnv = await runSync({ source: 'real', ...base(), env: { CLOSED_RETENTION_DAYS: '-3' }, ai: null, adapters: [fakeAdapter([])] });
    expect(viaEnv.report.retentionDays).toBe(30);
  });

  it('전체의 30% 넘게 정리해도 드롭 가드가 걸리지 않는다', async () => {
    const periods = Object.fromEntries(ids(20).slice(0, 14).map((id) => [id, fixed(ago(5))]));
    await runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter(ids(20), { periods })] });
    expect(readGrants(join(dir, 'grants'))).toHaveLength(20);
    const r = await runSync({ source: 'real', ...base(), today: addDays(TODAY, 40), ai: null, adapters: [fakeAdapter(ids(20), { periods })] });
    expect(r.exitCode).toBe(0);
    expect(r.report.guard.ok).toBe(true);
    expect(r.report.counts.prunedClosed).toBe(14);
    expect(r.report.active).toEqual({ before: 6, after: 6 });
    expect(readGrants(join(dir, 'grants'))).toHaveLength(6);
  });

  it('dry-run 은 아무것도 삭제하지 않는다', async () => {
    const periods = { '100': fixed(ago(5)) };
    await runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter(ids(12), { periods })] });
    const r = await runSync({ source: 'real', ...base(), today: addDays(TODAY, 40), dryRun: true, ai: null, adapters: [fakeAdapter(ids(12), { periods })] });
    expect(r.report.counts.prunedClosed).toBe(1);
    expect(readGrants(join(dir, 'grants'))).toHaveLength(12);
  });

  it('새 마감일로 다시 공고되면 되살아난다', async () => {
    const old = { '100': fixed(ago(5)) };
    await runSync({ source: 'real', ...base(), ai: null, adapters: [fakeAdapter(ids(12), { periods: old })] });
    const later = addDays(TODAY, 40);
    await runSync({ source: 'real', ...base(), today: later, ai: null, adapters: [fakeAdapter(ids(12), { periods: old })] });
    expect(readGrants(join(dir, 'grants')).find((g) => g.sourceId === '100')).toBeUndefined();
    const relisted = { '100': fixed(addDays(later, 20)) };
    const r = await runSync({ source: 'real', ...base(), today: later, ai: null, adapters: [fakeAdapter(ids(12), { periods: relisted })] });
    expect(r.report.counts.new).toBe(1);
    expect(readGrants(join(dir, 'grants')).find((g) => g.sourceId === '100')?.period.endDate).toBe(addDays(later, 20));
  });

  it('mock 실행은 여전히 20건 (샘플 13번은 30일 전 마감이라 유지)', async () => {
    const r = await runSync({ source: 'mock', ...base() });
    expect(r.report.counts.prunedClosed).toBe(0);
    expect(readGrants(join(dir, 'grants'))).toHaveLength(20);
  });
});
