import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import type { Grant } from '../src/lib/schema';
import type { MailMessage, SubDb } from '../src/lib/subscribe/types';

/** 실제 마이그레이션 SQL 을 모두 적용한 인메모리 SQLite (D1 과 같은 방언). */
export function memDb(opts: { migrations?: string[] } = {}): SubDb & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  const files = opts.migrations ?? readdirSync('migrations').filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) raw.exec(readFileSync(`migrations/${f}`, 'utf8'));
  return {
    raw,
    async all<T>(sql: string, params: unknown[] = []) {
      return raw.prepare(sql).all(...(params as never[])) as T[];
    },
    async run(sql: string, params: unknown[] = []) {
      return { changes: Number(raw.prepare(sql).run(...(params as never[])).changes) };
    },
  };
}

/** 0002 이전 스키마(혜택 유형 칼럼 없음) — 마이그레이션 누락 상황 재현용. */
export function legacyDb() {
  return memDb({ migrations: ['0001_subscribers.sql'] });
}

export function mailbox() {
  const sent: MailMessage[] = [];
  return { sent, send: async (m: MailMessage) => void sent.push(m) };
}

export function grant(over: Partial<Grant> & { endDate?: string | null } = {}): Grant {
  const { endDate, ...rest } = over;
  return {
    id: 'bizinfo-1',
    source: 'bizinfo',
    sourceId: '1',
    sourceUrl: 'https://example.com/1',
    applyUrl: null,
    title: '테스트 지원금',
    agency: '테스트기관',
    groupKey: 'g',
    seriesKey: null,
    audiences: ['youth'],
    regions: ['서울'],
    regionDetail: null,
    benefitTypes: ['cash'],
    benefit: { headline: 'h', amountText: null, amountMax: null },
    period: { kind: 'fixed', startDate: '2026-01-01', endDate: endDate === undefined ? '2026-12-31' : endDate, rawText: '' },
    summary3: ['a', 'b', 'c'],
    eligibility: [],
    exclusions: [],
    documents: [],
    howToApply: [],
    faq: [],
    ai: { generated: false, provider: null, generatedAt: null, grounded: false },
    sourceHash: 'x',
    enrichedHash: null,
    firstSeenAt: '2026-01-01',
    lastSeenAt: '2026-12-05',
    missCount: 0,
    verifiedAt: '2026-12-05',
    lifecycle: 'active',
    isSample: false,
    indexable: true,
    ...rest,
  } as Grant;
}

export const SITE = 'https://mybenefitradar.com';

export function req(path: string, init: RequestInit & { json?: unknown; origin?: string | null; ip?: string } = {}): Request {
  const headers = new Headers(init.headers);
  if (init.origin !== null) headers.set('origin', init.origin ?? SITE);
  headers.set('cf-connecting-ip', init.ip ?? '1.2.3.4');
  let body = init.body;
  if (init.json !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(init.json);
  }
  return new Request(SITE + path, { method: init.method ?? (body ? 'POST' : 'GET'), headers, body });
}
