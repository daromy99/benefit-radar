// 인덱스 텍스트 스캔 기반 검색. 전체를 파싱/split 하지 않고 indexOf 로 후보 줄만 확인한다.
import { AUDIENCES, BENEFIT_TYPES, REGIONS } from '../constants';
import type { Audience, BenefitType, PeriodKind, Region } from '../constants';
import { addDays } from '../date';
import { normalizeText } from '../filter';
import { getStatus } from '../status';
import { idIndexPath } from './build-index';
import { REGION_CODES } from './regions';
import type { Store } from './store';
import type { Detail } from './types';

export interface IndexRecord {
  rank: number;
  reg: number;
  aud: number;
  type: number;
  kind: PeriodKind;
  start: string | null;
  end: string | null;
  hay: string;
}

const KIND_FROM_CHAR: Record<string, PeriodKind> = { f: 'fixed', a: 'always', b: 'budget', u: 'unknown', c: 'closed' };

function dateFrom8(s: string | undefined): string | null {
  if (!s || s.length !== 8) return null;
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

export function parseLine(line: string): IndexRecord {
  const tab = line.indexOf('\t');
  const head = (tab < 0 ? line : line.slice(0, tab)).split(',');
  return {
    rank: parseInt(head[0], 36),
    reg: parseInt(head[1], 36),
    aud: parseInt(head[2], 36),
    type: parseInt(head[3], 36),
    kind: KIND_FROM_CHAR[head[4]] ?? 'unknown',
    start: dateFrom8(head[5]),
    end: dateFrom8(head[6]),
    hay: tab < 0 ? '' : line.slice(tab + 1),
  };
}

export interface SearchParams {
  keyword?: string;
  category?: Audience | BenefitType;
  region?: Region;
  deadlineBefore?: string;
  limit: number;
}

export type RankedDetail = Detail & { rank: number };

interface Matcher {
  tokens: string[];
  /** indexOf 점프에 쓰는 가장 긴 토큰 */
  anchor: string | null;
  audBit: number;
  typeBit: number;
  regBits: number;
  deadlineBefore: string | null;
  today: string;
}

function buildMatcher(p: SearchParams, today: string): Matcher {
  const tokens = (p.keyword ?? '').split(/\s+/).map(normalizeText).filter(Boolean);
  let anchor: string | null = null;
  for (const t of tokens) if (anchor === null || t.length > anchor.length) anchor = t;
  let audBit = 0;
  let typeBit = 0;
  if (p.category) {
    const ai = (AUDIENCES as readonly string[]).indexOf(p.category);
    if (ai >= 0) audBit = 1 << ai;
    else typeBit = 1 << (BENEFIT_TYPES as readonly string[]).indexOf(p.category);
  }
  let regBits = 0;
  if (p.region) {
    const nationwide = 1 << REGIONS.indexOf('전국');
    regBits = p.region === '전국' ? nationwide : nationwide | (1 << REGIONS.indexOf(p.region));
  }
  return { tokens, anchor, audBit, typeBit, regBits, deadlineBefore: p.deadlineBefore ?? null, today };
}

function matches(m: Matcher, r: IndexRecord): boolean {
  if (m.audBit && !(r.aud & m.audBit)) return false;
  if (m.typeBit && !(r.type & m.typeBit)) return false;
  if (m.regBits && !(r.reg & m.regBits)) return false;
  if (m.deadlineBefore && !(r.kind === 'fixed' && r.end && r.end <= m.deadlineBefore)) return false;
  if (getStatus({ kind: r.kind, startDate: r.start, endDate: r.end }, m.today) === 'closed') return false;
  for (const t of m.tokens) if (!r.hay.includes(t)) return false;
  return true;
}

/** 텍스트를 줄 단위로 스캔하며 조건에 맞는 레코드를 순서대로 내보낸다 (소비자가 멈추면 스캔도 멈춘다). */
function* scan(text: string, m: Matcher): Generator<IndexRecord> {
  const n = text.length;
  let pos = 0;
  while (pos < n) {
    let lineStart = pos;
    let lineEnd: number;
    if (m.anchor) {
      let searchFrom = pos;
      let found = false;
      while (searchFrom < n) {
        const hit = text.indexOf(m.anchor, searchFrom);
        if (hit < 0) return;
        lineStart = hit === 0 ? 0 : text.lastIndexOf('\n', hit - 1) + 1;
        const tab = text.indexOf('\t', lineStart);
        if (tab < 0 || hit < tab) {
          // 접두(숫자·마스크) 영역에서 걸린 가짜 히트 → 탭 이후부터 다시 찾는다.
          if (tab < 0) return;
          searchFrom = tab + 1;
          continue;
        }
        found = true;
        break;
      }
      if (!found) return;
    }
    lineEnd = text.indexOf('\n', lineStart);
    if (lineEnd < 0) lineEnd = n;
    const rec = parseLine(text.slice(lineStart, lineEnd));
    if (matches(m, rec)) yield rec;
    pos = lineEnd + 1;
  }
}

function takeFirst(it: Iterator<IndexRecord>, count: number): IndexRecord[] {
  const out: IndexRecord[] = [];
  while (out.length < count) {
    const n = it.next();
    if (n.done) break;
    out.push(n.value);
  }
  return out;
}

/** rank 오름차순으로 정렬된 두 스트림을 병합 (중복 rank 제거). */
function* mergeByRank(a: Iterator<IndexRecord>, b: Iterator<IndexRecord>): Generator<IndexRecord> {
  let x = a.next();
  let y = b.next();
  while (!x.done || !y.done) {
    if (x.done) {
      yield y.value as IndexRecord;
      y = b.next();
    } else if (y.done) {
      yield x.value;
      x = a.next();
    } else if (x.value.rank === y.value.rank) {
      yield x.value;
      x = a.next();
      y = b.next();
    } else if (x.value.rank < y.value.rank) {
      yield x.value;
      x = a.next();
    } else {
      yield y.value;
      y = b.next();
    }
  }
}

async function hydrate(store: Store, ranks: number[]): Promise<RankedDetail[]> {
  const meta = await store.meta();
  const size = meta.bucketSize;
  const ids = [...new Set(ranks.map((r) => Math.floor(r / size)))];
  const buckets = new Map<number, Detail[]>();
  await Promise.all(ids.map(async (n) => buckets.set(n, await store.bucket(n))));
  const out: RankedDetail[] = [];
  for (const rank of ranks) {
    const d = buckets.get(Math.floor(rank / size))?.[rank % size];
    if (d) out.push({ ...d, rank });
  }
  return out;
}

export async function searchBenefits(
  store: Store,
  params: SearchParams,
  today: string,
): Promise<{ items: RankedDetail[]; hasMore: boolean }> {
  const m = buildMatcher(params, today);
  const want = params.limit + 1;
  let ranks: number[];

  if (params.deadlineBefore) {
    const text = await store.text('idx/deadline.txt');
    ranks = [...scan(text, m)].map((r) => r.rank).sort((a, b) => a - b).slice(0, want);
  } else if (params.region) {
    const nation = await store.text(`idx/r/${REGION_CODES['전국']}.txt`);
    if (params.region === '전국') {
      ranks = takeFirst(scan(nation, m), want).map((r) => r.rank);
    } else {
      const local = await store.text(`idx/r/${REGION_CODES[params.region]}.txt`);
      ranks = takeFirst(mergeByRank(scan(local, m), scan(nation, m)), want).map((r) => r.rank);
    }
  } else {
    const all = await store.text('idx/all.txt');
    ranks = takeFirst(scan(all, m), want).map((r) => r.rank);
  }

  const hasMore = ranks.length > params.limit;
  const items = await hydrate(store, ranks.slice(0, params.limit));
  return { items, hasMore };
}

/** 오늘부터 days 일 이내 마감되는 신청 가능 공고 (마감 빠른 순, 최대 50건). */
export async function listUrgentDeadlines(store: Store, days: number, today: string): Promise<RankedDetail[]> {
  const text = await store.text('idx/deadline.txt');
  const last = addDays(today, days);
  const ranks: number[] = [];
  let pos = 0;
  const n = text.length;
  while (pos < n && ranks.length < 50) {
    let end = text.indexOf('\n', pos);
    if (end < 0) end = n;
    const rec = parseLine(text.slice(pos, end));
    pos = end + 1;
    if (!rec.end) continue;
    if (rec.end < today) continue;
    if (rec.end > last) break; // 마감일 오름차순 파일이므로 이후는 모두 범위 밖
    if (rec.start && rec.start > today) continue;
    ranks.push(rec.rank);
  }
  return hydrate(store, ranks);
}

/** 공고 ID 로 상세를 찾는다 (idx/id/{shard}.txt → rank → d 버킷). 마감·미등록 공고는 null. */
export async function findGrantById(store: Store, id: string): Promise<RankedDetail | null> {
  let text: string;
  try {
    text = await store.text(idIndexPath(id));
  } catch {
    return null;
  }
  let rank: number | null = null;
  for (const line of text.split('\n')) {
    const tab = line.indexOf('\t');
    if (tab < 0 || line.slice(0, tab) !== id) continue;
    const parsed = parseInt(line.slice(tab + 1), 36);
    if (Number.isInteger(parsed) && parsed >= 0) rank = parsed;
    break;
  }
  if (rank === null) return null;
  const [detail] = await hydrate(store, [rank]);
  return detail && detail.id === id ? detail : null;
}

/**
 * 공고 제목으로 상세를 찾는다. 검색 인덱스(hay)에서 먼저 후보를 좁힌 뒤, 실제 title 에
 * 모든 검색어(정규화)가 들어 있는 첫 공고를 반환한다 (hay 의 기관·요약에만 걸린 후보는 버림).
 */
export async function findGrantByTitle(
  store: Store,
  title: string,
  today: string,
  maxCandidates = 20,
): Promise<RankedDetail | null> {
  const tokens = title.split(/\s+/).map(normalizeText).filter(Boolean);
  if (!tokens.length) return null;
  const m = buildMatcher({ keyword: title, limit: 1 }, today);
  const all = await store.text('idx/all.txt');
  const ranks: number[] = [];
  for (const rec of scan(all, m)) {
    ranks.push(rec.rank);
    if (ranks.length >= maxCandidates) break;
  }
  if (!ranks.length) return null;
  const items = await hydrate(store, ranks);
  for (const d of items) {
    const hay = normalizeText(d.title);
    if (tokens.every((t) => hay.includes(t))) return d;
  }
  return null;
}
