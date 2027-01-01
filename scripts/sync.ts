// 수집 → 정규화 → 그룹화 → (AI 가공) → 저장 오케스트레이터.
// 사용: tsx scripts/sync.ts --source=mock|real [--dry-run] [--full] [--ai=mock|gemini|none]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { todayKST } from '../src/lib/date';
import { getStatus, type Status } from '../src/lib/status';
import { AiOutputSchema, GrantSchema, type Grant } from '../src/lib/schema';
import { GeminiProvider, RateLimitError } from './ai/gemini';
import { checkGrounding } from './ai/grounding';
import { MockAiProvider } from './ai/mock';
import { buildSourceText, toAiInput, type AiProvider } from './ai/provider';
import { groupKey, seriesKey } from './lib/dedup';
import { checkDropGuard, fallbackSourceUrl, sanitizeUrl, type DropGuardResult } from './lib/guards';
import { sourceHash } from './lib/hash';
import { isStaleClosed, parseRetentionDays } from './lib/retention';
import { parseAmount, splitLines } from './lib/normalize';
import { deleteGrant, markMissed, readGrants, stableStringify, writeGrant } from './lib/store';
import { bizinfoAdapter } from './sources/bizinfo';
import { gov24Adapter } from './sources/gov24';
import { kstartupAdapter } from './sources/kstartup';
import { mockAdapter } from './sources/mock';
import type { AdapterContext, GrantDraft, SourceAdapter } from './sources/types';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export interface SyncOptions {
  source: 'mock' | 'real';
  dryRun: boolean;
  full: boolean;
  today: string;
  grantsDir: string;
  stateDir: string;
  maxAi: number;
  /** AI 가공 시간 예산(분). 초과하면 새 항목을 시작하지 않는다 (기본 40) */
  aiTimeBudgetMin: number;
  /** 시간 측정용 시계 (테스트 주입) */
  now: () => number;
  /** 마감 후 이 일수를 초과해 지난 공고는 수집·보관하지 않는다 (기본 30) */
  closedRetentionDays: number;
  env: Record<string, string | undefined>;
  /** undefined → 기본 선택, null → AI 사용 안 함 */
  ai?: AiProvider | null;
  adapters?: SourceAdapter<any>[];
  log: (msg: string) => void;
}

interface SourceReport {
  status: 'ok' | 'skipped' | 'failed';
  fetched: number;
  apiCalls: number;
  /** 수집 상한에 닿아 목록이 잘렸으면 true (이 소스는 미수신 집계를 건너뛴다) */
  truncated?: boolean;
  reason?: string;
  error?: string;
}

export interface SyncReport {
  runAt: string;
  today: string;
  retentionDays: number;
  mode: 'mock' | 'real';
  dryRun: boolean;
  sources: Record<string, SourceReport>;
  counts: { new: number; changed: number; unchanged: number; missed: number; removed: number; reactivated: number; purgedSamples: number; prunedClosed: number };
  ai: { provider: string | null; candidates: number; processed: number; deferred: number; failed: number; ungrounded: number; detailCalls: number; rateLimited: number; stoppedReason: 'quota' | 'time' | null };
  active: { before: number; after: number };
  guard: DropGuardResult;
  ok: boolean;
  failureReason: string | null;
}

interface Fresh {
  draft: GrantDraft;
  adapter: SourceAdapter<any>;
  id: string;
  hash: string;
  base: Omit<Grant, 'summary3' | 'eligibility' | 'exclusions' | 'documents' | 'howToApply' | 'faq' | 'ai' | 'enrichedHash' | 'indexable' | 'firstSeenAt' | 'lastSeenAt' | 'missCount' | 'verifiedAt' | 'lifecycle'>;
  existing: Grant | undefined;
}

type Content = Pick<Grant, 'summary3' | 'eligibility' | 'exclusions' | 'documents' | 'howToApply' | 'faq'>;

const slugPart = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, '_');

/** 원문(리스트 수준 필드)만으로 만든 최소 콘텐츠. AI 미가공/불일치 시 사용. */
export function minimalContent(d: GrantDraft): Content {
  return {
    summary3: [
      `${d.agency}에서 안내하는 지원사업입니다.`,
      `지원 내용: ${d.benefit.headline}`,
      `신청 기간: ${d.period.rawText || '공식 공고에서 확인하세요'}`,
    ],
    eligibility: splitLines(d.sections.target),
    exclusions: splitLines(d.sections.exclusions),
    documents: splitLines(d.sections.documents, 20),
    howToApply: splitLines(d.sections.howTo),
    faq: [],
  };
}

const STATUS_RANK: Record<Status, number> = { closing: 0, open: 1, budget: 2, always: 3, upcoming: 4, unknown: 5, closed: 6 };

/** AI 가공 우선순위 (낮을수록 먼저): 상태(마감임박>접수중>예산소진시>상시>접수예정>미정>마감) → 마감일 빠른 순 → 신규 → 인기 유형. */
export function aiPriority(f: { draft: GrantDraft; existing?: Grant }, today: string): [number, string, number, number] {
  const status = getStatus(f.draft.period, today);
  const endKey = f.draft.period.endDate ?? '9999-99-99';
  const isNew = f.existing ? 1 : 0;
  const popular = ['cash', 'voucher', 'loan', 'housing', 'startup'].findIndex((t) => f.draft.benefitTypes.includes(t as never));
  return [STATUS_RANK[status], endKey, isNew, popular === -1 ? 9 : popular];
}

export function comparePriority(a: [number, string, number, number], b: [number, string, number, number]): number {
  return a[0] - b[0] || a[1].localeCompare(b[1]) || a[2] - b[2] || a[3] - b[3];
}

function defaultProvider(opts: SyncOptions, aiFlag?: string): AiProvider | null {
  const flag = aiFlag ?? (opts.source === 'mock' ? 'mock' : opts.env.GEMINI_API_KEY ? 'gemini' : 'none');
  if (flag === 'mock') return new MockAiProvider();
  if (flag === 'gemini') {
    if (!opts.env.GEMINI_API_KEY) {
      opts.log('[ai] GEMINI_API_KEY 없음 → AI 가공 건너뜀 (원문 기반 최소 요약 사용)');
      return null;
    }
    return new GeminiProvider(opts.env.GEMINI_API_KEY, { rpm: opts.env.GEMINI_RPM });
  }
  return null;
}

/** AI_TIME_BUDGET_MIN 파싱: 유효하지 않거나 ≤0 이면 40. */
export function parseTimeBudget(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : 40;
}

export async function runSync(partial: Partial<SyncOptions> & { source: 'mock' | 'real'; aiFlag?: string }): Promise<{ report: SyncReport; exitCode: number }> {
  const opts: SyncOptions = {
    dryRun: false,
    full: false,
    today: todayKST(),
    grantsDir: join(ROOT, 'src/content/grants'),
    stateDir: join(ROOT, 'data/state'),
    maxAi: Number(partial.env?.MAX_AI_ITEMS_PER_RUN ?? process.env.MAX_AI_ITEMS_PER_RUN) || 50,
    aiTimeBudgetMin: parseTimeBudget(partial.env?.AI_TIME_BUDGET_MIN ?? process.env.AI_TIME_BUDGET_MIN),
    now: Date.now,
    closedRetentionDays: parseRetentionDays(partial.env?.CLOSED_RETENTION_DAYS ?? process.env.CLOSED_RETENTION_DAYS),
    env: process.env,
    log: console.log,
    ...partial,
  };
  const { today, log } = opts;
  const ctx: AdapterContext = { today, env: opts.env };
  const existingList = readGrants(opts.grantsDir);
  const existingById = new Map(existingList.map((g) => [g.id, g]));

  const report: SyncReport = {
    runAt: new Date().toISOString(),
    today,
    retentionDays: opts.closedRetentionDays,
    mode: opts.source,
    dryRun: opts.dryRun,
    sources: {},
    counts: { new: 0, changed: 0, unchanged: 0, missed: 0, removed: 0, reactivated: 0, purgedSamples: 0, prunedClosed: 0 },
    ai: { provider: null, candidates: 0, processed: 0, deferred: 0, failed: 0, ungrounded: 0, detailCalls: 0, rateLimited: 0, stoppedReason: null },
    active: { before: 0, after: 0 },
    guard: checkDropGuard(0, 0),
    ok: true,
    failureReason: null,
  };

  // ---------- 1~2. 소스별 수집 (각자 try/catch) ----------
  const adapters = opts.adapters ?? (opts.source === 'mock' ? [mockAdapter] : [gov24Adapter, bizinfoAdapter, kstartupAdapter]);
  const okSources = new Set<string>();
  const freshs: Fresh[] = [];
  const seen = new Set<string>();
  const prunedIds = new Set<string>();
  const stale = (p: { kind: string; endDate: string | null }) => isStaleClosed(p, today, opts.closedRetentionDays);

  // 수집 상한에 닿은 소스: 이번에 안 보인 공고를 미수신(missCount)으로 세지 않는다.
  const truncatedSources = new Set<string>();
  for (const adapter of adapters) {
    const gate = adapter.gate(opts.env);
    if (!gate.enabled) {
      log(`[${adapter.id}] 건너뜀: ${gate.reason}`);
      report.sources[adapter.id] = { status: 'skipped', fetched: 0, apiCalls: 0, reason: gate.reason };
      continue;
    }
    try {
      const { items, apiCalls, truncated } = await adapter.fetchList(ctx);
      adapter.sources.forEach((s) => okSources.add(s));
      if (truncated) {
        adapter.sources.forEach((s) => truncatedSources.add(s));
        log(`[${adapter.id}] 수집 상한에 닿음(${items.length}건) → 이 소스는 미수신으로 세지 않습니다`);
      }
      let mapped = 0;
      for (const raw of items) {
        let draft: GrantDraft | null = null;
        try {
          draft = adapter.toDraft(raw, ctx);
        } catch (e) {
          log(`[${adapter.id}] 항목 변환 실패: ${(e as Error).message}`);
        }
        if (!draft) continue;
        const id = `${draft.source}-${slugPart(draft.sourceId)}`;
        if (seen.has(id)) continue;
        seen.add(id);
        if (stale(draft.period)) {
          prunedIds.add(id); // 마감 후 보관 기간 초과: 저장·AI 대상 모두 제외 (기존 파일이 있으면 삭제)
          continue;
        }
        mapped++;
        freshs.push(finalizeDraft(draft, adapter, id, existingById.get(id)));
      }
      report.sources[adapter.id] = { status: 'ok', fetched: items.length, apiCalls, ...(truncated ? { truncated: true } : {}) };
      log(`[${adapter.id}] 수신 ${items.length}건 → 변환 ${mapped}건 (호출 ${apiCalls}회)`);
    } catch (e) {
      const msg = (e as Error).message;
      report.sources[adapter.id] = { status: 'failed', fetched: 0, apiCalls: 0, error: msg };
      log(`[${adapter.id}] 수집 실패 (이번 실행은 미수신으로 세지 않음): ${msg}`);
    }
  }

  // ---------- 3. 신규/변경/동일 ----------
  for (const f of freshs) {
    if (!f.existing) report.counts.new++;
    else if (f.existing.sourceHash !== f.hash) report.counts.changed++;
    else report.counts.unchanged++;
    if (f.existing?.lifecycle === 'removed') report.counts.reactivated++;
  }

  // ---------- 4. 미수신 (성공한 소스에서만) ----------
  // 샘플 정리는 실데이터가 1건 이상 실제로 들어왔을 때만. 키 미등록·전 소스 장애·빈 응답일 때
  // 샘플만 지워져 빈 사이트가 커밋·배포되는 것을 막는다.
  const realArrived = freshs.some((f) => !f.draft.isSample);
  if (opts.source === 'real' && okSources.size === 0) {
    log('[sync] 실행된 소스가 없습니다(키 미등록 또는 전부 실패) → 기존 데이터를 그대로 둡니다.');
  }
  const purge = opts.source === 'real' && realArrived ? existingList.filter((g) => g.isSample) : [];
  report.counts.purgedSamples = purge.length;
  const purgeIds = new Set(purge.map((g) => g.id));
  // 저장된 마감일 기준으로 보관 기간을 넘긴 기존 공고 (이번에 정상 수신된 건은 제외 — 재공고로 되살아난 경우)
  const freshIds = new Set(freshs.map((f) => f.id));
  for (const g of existingList) {
    if (stale(g.period) && !freshIds.has(g.id) && !purgeIds.has(g.id)) prunedIds.add(g.id);
  }
  report.counts.prunedClosed = prunedIds.size;
  if (prunedIds.size > 0) log(`[prune] 마감 후 ${opts.closedRetentionDays}일 경과 공고 ${prunedIds.size}건 정리`);
  const missedGrants: Grant[] = [];
  for (const g of existingList) {
    if (seen.has(g.id) || purgeIds.has(g.id) || prunedIds.has(g.id)) continue;
    if (!okSources.has(g.source) || g.lifecycle === 'removed') continue;
    if (truncatedSources.has(g.source)) continue; // 상한에 닿은 실행: 안 보인 공고를 삭제 쪽으로 몰지 않는다
    const next = markMissed(g);
    missedGrants.push(next);
    report.counts.missed++;
    if (next.lifecycle === 'removed') report.counts.removed++;
  }

  // ---------- 5~6. AI 가공 ----------
  const provider = opts.ai !== undefined ? opts.ai : defaultProvider(opts, partial.aiFlag);
  report.ai.provider = provider?.id ?? null;
  const candidates = freshs
    .filter((f) => opts.full || !f.existing || f.existing.enrichedHash !== f.hash)
    .sort((a, b) => comparePriority(aiPriority(a, today), aiPriority(b, today)) || a.id.localeCompare(b.id));
  report.ai.candidates = candidates.length;
  const selected = provider ? candidates.slice(0, opts.maxAi) : [];
  report.ai.deferred = provider ? candidates.length - selected.length : 0;

  type Outcome =
    | { kind: 'ok'; content: Content }
    | { kind: 'ungrounded' }
    | { kind: 'failed' };
  const outcomes = new Map<string, Outcome>();

  const startedAt = opts.now();
  const budgetMs = opts.aiTimeBudgetMin * 60_000;
  let consecutiveRateLimited = 0;
  let stopReason: 'quota' | 'time' | null = null;

  for (let i = 0; i < selected.length; i++) {
    const f = selected[i];
    if (opts.now() - startedAt > budgetMs) {
      stopReason = 'time';
      report.ai.deferred += selected.length - i;
      log(`[ai] 시간 예산(${opts.aiTimeBudgetMin}분)을 초과해 이번 실행의 AI 가공을 중단합니다 (남은 ${selected.length - i}건은 다음 실행으로 이월)`);
      break;
    }
    try {
      let sections = f.draft.sections;
      if (f.adapter.fetchDetail) {
        try {
          const detail = await f.adapter.fetchDetail(f.draft, ctx);
          if (detail) {
            report.ai.detailCalls += detail.apiCalls;
            const merged = { ...sections };
            for (const [k, v] of Object.entries(detail.sections)) if (v) merged[k as keyof typeof merged] = v;
            sections = merged;
          }
        } catch (e) {
          log(`[${f.id}] 상세 조회 실패(목록 정보로 계속): ${(e as Error).message}`);
        }
      }
      const input = toAiInput({ ...f.draft, sections });
      const parsed = AiOutputSchema.safeParse(await provider!.enrich(input));
      if (!parsed.success) throw new Error(`AI 출력 스키마 불일치: ${parsed.error.issues[0]?.message ?? ''}`);
      const grounding = checkGrounding(parsed.data, buildSourceText(input));
      if (!grounding.grounded) {
        report.ai.ungrounded++;
        log(`[${f.id}] grounding 실패 (원문에 없는 숫자: ${grounding.ungrounded.join(', ')}) → 최소 요약 + noindex`);
        outcomes.set(f.id, { kind: 'ungrounded' });
      } else {
        outcomes.set(f.id, { kind: 'ok', content: parsed.data });
      }
      report.ai.processed++;
      consecutiveRateLimited = 0;
    } catch (e) {
      report.ai.failed++;
      log(`[${f.id}] AI 가공 실패: ${(e as Error).message}`);
      outcomes.set(f.id, { kind: 'failed' });
      if (e instanceof RateLimitError) {
        report.ai.rateLimited++;
        if (++consecutiveRateLimited >= 3) {
          stopReason = 'quota';
          const rest = selected.length - i - 1;
          report.ai.deferred += rest;
          log(`[ai] 호출 한도 초과가 계속되어 이번 실행의 AI 가공을 중단합니다 (남은 ${rest}건은 다음 실행으로 이월)`);
          break;
        }
      } else {
        consecutiveRateLimited = 0;
      }
    }
  }
  report.ai.stoppedReason = stopReason;

  // ---------- 최종 Grant 조립 ----------
  const finals: Grant[] = freshs.map((f) => {
    const outcome = outcomes.get(f.id);
    const ex = f.existing;
    let content: Content;
    let ai: Grant['ai'];
    let enrichedHash: string | null;
    if (outcome?.kind === 'ok') {
      content = outcome.content;
      ai = { generated: true, provider: provider!.id, generatedAt: today, grounded: true };
      enrichedHash = f.hash;
    } else if (outcome?.kind === 'ungrounded') {
      content = minimalContent(f.draft);
      ai = { generated: false, provider: provider!.id, generatedAt: null, grounded: false };
      enrichedHash = null;
    } else if (ex && ex.ai.generated) {
      // 이월: 이번에 가공하지 못했지만 이전 AI 결과가 있으면 유지 (원문이 바뀌었으면 enrichedHash 차이로 재가공 대상)
      content = { summary3: ex.summary3, eligibility: ex.eligibility, exclusions: ex.exclusions, documents: ex.documents, howToApply: ex.howToApply, faq: ex.faq };
      ai = ex.ai;
      enrichedHash = ex.enrichedHash;
    } else {
      content = minimalContent(f.draft);
      ai = { generated: false, provider: null, generatedAt: null, grounded: false };
      enrichedHash = null;
    }
    const grant: Grant = {
      ...f.base,
      ...content,
      ai,
      enrichedHash,
      firstSeenAt: ex?.firstSeenAt ?? today,
      lastSeenAt: today,
      missCount: 0,
      verifiedAt: today,
      lifecycle: 'active',
      indexable: ai.generated && ai.grounded && content.eligibility.length > 0,
    };
    return GrantSchema.parse(grant);
  });

  // ---------- 7. 드롭 가드 ----------
  const inScope = (g: Grant) => okSources.has(g.source) && (opts.source === 'mock' || !g.isSample);
  // 정리 대상은 의도적 감소이므로 before/after 양쪽에서 제외
  const before = existingList.filter((g) => inScope(g) && g.lifecycle === 'active' && !prunedIds.has(g.id)).length;
  const missedById = new Map(missedGrants.map((g) => [g.id, g]));
  const finalById = new Map<string, Grant>(finals.map((g) => [g.id, g]));
  const afterAll = existingList
    .filter((g) => !purgeIds.has(g.id) && !prunedIds.has(g.id) && !finalById.has(g.id))
    .map((g) => missedById.get(g.id) ?? g);
  const after = [...finals, ...afterAll].filter((g) => inScope(g) && g.lifecycle === 'active').length;
  report.active = { before, after };
  report.guard = checkDropGuard(before, after);
  if (!report.guard.ok) {
    report.ok = false;
    report.failureReason = `드롭 가드: 활성 공고가 ${before}건 → ${after}건(${(report.guard.dropRatio * 100).toFixed(1)}% 감소)으로 임계(30%)를 초과해 저장을 중단했습니다.`;
    log(`[guard] ${report.failureReason}`);
  }

  // ---------- 저장 ----------
  if (!opts.dryRun) {
    if (report.ok) {
      let written = 0;
      for (const g of [...finals, ...missedGrants]) if (writeGrant(opts.grantsDir, g)) written++;
      for (const g of purge) deleteGrant(opts.grantsDir, g.id);
      for (const id of prunedIds) deleteGrant(opts.grantsDir, id);
      log(`[store] 파일 ${written}건 갱신, 샘플 ${purge.length}건 정리, 마감 경과 ${prunedIds.size}건 삭제`);
    }
    mkdirSync(opts.stateDir, { recursive: true });
    writeFileSync(join(opts.stateDir, 'last-run.json'), stableStringify(report), 'utf8');
  } else {
    log('[dry-run] 파일을 쓰지 않았습니다.');
  }

  log(
    `[done] 신규 ${report.counts.new} / 변경 ${report.counts.changed} / 동일 ${report.counts.unchanged} / 미수신 ${report.counts.missed} / removed ${report.counts.removed} · AI ${report.ai.processed}건(이월 ${report.ai.deferred}, 실패 ${report.ai.failed}, 한도초과 ${report.ai.rateLimited}, grounding 실패 ${report.ai.ungrounded})`,
  );
  return { report, exitCode: report.ok ? 0 : 1 };
}

function finalizeDraft(draft: GrantDraft, adapter: SourceAdapter<any>, id: string, existing: Grant | undefined): Fresh {
  const isSample = draft.isSample;
  const sourceUrl = sanitizeUrl(draft.sourceUrl, { isSample }) ?? fallbackSourceUrl(draft.source);
  const applyUrl = sanitizeUrl(draft.applyUrl, { isSample });
  const base: Fresh['base'] = {
    id,
    source: draft.source,
    sourceId: draft.sourceId,
    sourceUrl,
    applyUrl,
    title: draft.title,
    agency: draft.agency,
    groupKey: groupKey(draft.title, { regionDetail: draft.regionDetail, regions: draft.regions }),
    seriesKey: seriesKey(draft.title, draft.source),
    audiences: draft.audiences,
    regions: draft.regions,
    regionDetail: draft.regionDetail,
    benefitTypes: draft.benefitTypes,
    benefit: { headline: draft.benefit.headline, amountText: draft.benefit.amountText, amountMax: parseAmount(draft.benefit.amountText) },
    period: draft.period,
    sourceHash: '',
    isSample,
  };
  const hash = sourceHash({ ...base, sourceHash: undefined, sections: draft.sections });
  base.sourceHash = hash;
  return { draft, adapter, id, hash, base, existing };
}

// ---------- CLI ----------

function parseArgs(argv: string[]) {
  const get = (name: string) => argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
  const source = (get('source') ?? 'real') as 'mock' | 'real';
  if (source !== 'mock' && source !== 'real') throw new Error(`--source 는 mock 또는 real 이어야 합니다 (받은 값: ${source})`);
  return { source, dryRun: argv.includes('--dry-run'), full: argv.includes('--full'), aiFlag: get('ai') };
}

const isMain = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  try {
    const { exitCode } = await runSync(parseArgs(process.argv.slice(2)));
    process.exit(exitCode);
  } catch (e) {
    console.error(`[sync] 치명적 오류: ${(e as Error).message}`);
    process.exit(1);
  }
}
