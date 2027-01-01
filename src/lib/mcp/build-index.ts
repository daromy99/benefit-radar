// 빌드 타임 경량 검색 인덱스 (순수 함수). 워커는 이 파일들을 정적 에셋으로 읽는다.
import { AUDIENCES, BENEFIT_TYPES, REGIONS } from '../constants';
import type { Grant, Refund } from '../schema';
import { normalizeText, sortGrants } from '../filter';
import { isListed, toIndexItem } from '../grant-index';
import { getStatus } from '../status';
import { officialSourceUrl } from '../source-link';
import { REGION_CODES } from './regions';
import type { Detail, Meta, RefundDoc } from './types';

// 상세 버킷 크기: 검색 결과(≤20건)가 흩어져 있어도 요청당 파싱량이 작도록 나눈다.
// 8건(~14KB): get_grant_detail 용 상세 필드(자격·서류·신청 방법·FAQ)를 함께 담아 건당 ~1.7KB 가 되어도
// 16건(~27KB)으로 불어나지 않게 했다 (64건이면 버킷당 ~108KB → 무료 티어 CPU 10ms 에 근접).
// 파일 수: 공고 1.1만 건 기준 ~1,370개 → 정적 페이지 포함 총 ~1.3만 개 (Workers 버전당 2만 개 한도 이내).
export const BUCKET_SIZE = 8;
const HAY_MAX = 200;
// all.txt 는 디코드 1회(로컬 ~1.2ms/1.85MB) 후 isolate 단위로 재사용된다. 2.5MB 를 넘으면 경고.
const FILE_WARN_BYTES = 2.5 * 1024 * 1024;
const BUCKET_WARN_BYTES = 24 * 1024;

const KIND_CHAR = { fixed: 'f', always: 'a', budget: 'b', unknown: 'u', closed: 'c' } as const;

export interface McpIndexInput {
  grants: Grant[];
  refunds: Array<{ slug: string; data: Refund; body: string }>;
  today: string;
  isSample: boolean;
  siteUrl: string;
}

function mask<T extends string>(all: readonly T[], present: readonly T[]): number {
  let m = 0;
  all.forEach((v, i) => {
    if (present.includes(v)) m |= 1 << i;
  });
  return m;
}

function ymd8(v: string | null): string {
  return v ? v.replaceAll('-', '') : '';
}

/** FNV-1a 32bit (UTF-16 코드 유닛 기준) → 8자리 hex. */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

interface Row {
  rank: number;
  line: string;
  regions: readonly string[];
  endDate: string | null;
  fixedEnd: boolean;
}

/** 공고 ID → rank(36진수) 색인 파일의 16진 1글자 샤드 (idx/id/{shard}.txt, 16개). */
export function idShard(id: string): string {
  return fnv1a(id).slice(0, 1);
}

export function idIndexPath(id: string): string {
  return `idx/id/${idShard(id)}.txt`;
}

export function buildMcpIndex(input: McpIndexInput): Map<string, string> {
  const { grants, refunds, today, isSample } = input;
  const siteUrl = input.siteUrl.replace(/\/+$/, '');
  const out = new Map<string, string>();

  const corpus = grants.filter((g) => isListed(g) && getStatus(toIndexItem(g).period, today) !== 'closed');
  const byId = new Map(corpus.map((g) => [g.id, g]));
  const sorted = sortGrants(corpus.map(toIndexItem), today);

  const rows: Row[] = [];
  const details: Detail[] = [];
  // get_grant_detail 의 ID 조회용: ID 의 FNV 해시 첫 글자(16색인)로 나눠 id\trank36 줄을 담는다.
  const idShards = new Map<string, string[]>();
  sorted.forEach((it, rank) => {
    const g = byId.get(it.id)!;
    const hay = normalizeText(`${g.title} ${g.agency} ${g.benefit.headline}`).slice(0, HAY_MAX);
    const kind = KIND_CHAR[g.period.kind];
    const line =
      [
        rank.toString(36),
        mask(REGIONS, g.regions).toString(36),
        mask(AUDIENCES, it.audiences).toString(36), // 사이트 필터와 같은 '제목 우선' 대상 (toIndexItem)
        mask(BENEFIT_TYPES, g.benefitTypes).toString(36),
        kind,
        ymd8(g.period.startDate),
        ymd8(g.period.endDate),
      ].join(',') + `\t${hay}`;
    rows.push({
      rank,
      line,
      regions: g.regions,
      endDate: g.period.endDate,
      fixedEnd: g.period.kind === 'fixed' && !!g.period.endDate,
    });
    // 허용 키 목록 — 새 필드를 추가할 때는 개인정보가 아닌지 먼저 확인할 것.
    details.push({
      id: g.id,
      title: g.title,
      agency: g.agency,
      regions: g.regions,
      regionDetail: g.regionDetail,
      audiences: it.audiences,
      benefitTypes: g.benefitTypes,
      amountText: g.benefit.amountText,
      headline: g.benefit.headline.slice(0, 120),
      period: {
        kind: g.period.kind,
        startDate: g.period.startDate,
        endDate: g.period.endDate,
        ...(g.period.noApply ? { noApply: true as const } : {}),
        rawText: g.period.rawText.slice(0, 80),
      },
      officialUrl: g.applyUrl ?? officialSourceUrl(g),
      sourceUrl: officialSourceUrl(g),
      source: g.source,
      summarized: g.indexable,
      verifiedAt: g.verifiedAt,
      summary3: g.summary3,
      eligibility: g.eligibility,
      exclusions: g.exclusions,
      documents: g.documents,
      howToApply: g.howToApply,
      faq: g.faq,
    });
    const shard = idShard(g.id);
    const lines = idShards.get(shard);
    const idLine = `${g.id}\t${rank.toString(36)}`;
    if (lines) lines.push(idLine);
    else idShards.set(shard, [idLine]);
  });

  const join = (rs: Row[]) => rs.map((r) => r.line).join('\n');
  const allTxt = join(rows);
  out.set('idx/all.txt', allTxt);
  for (const region of REGIONS) {
    out.set(`idx/r/${REGION_CODES[region]}.txt`, join(rows.filter((r) => r.regions.includes(region))));
  }
  const deadline = rows
    .filter((r) => r.fixedEnd)
    .sort((a, b) => (a.endDate! < b.endDate! ? -1 : a.endDate! > b.endDate! ? 1 : a.rank - b.rank));
  out.set('idx/deadline.txt', join(deadline));

  const buckets = Math.ceil(details.length / BUCKET_SIZE);
  for (let n = 0; n < buckets; n++) {
    out.set(`d/${n}.json`, JSON.stringify(details.slice(n * BUCKET_SIZE, (n + 1) * BUCKET_SIZE)));
  }

  // ID 색인 16개 파일은 빈 샤드도 만들어 둔다 (조회 시 404 예외 처리 없이 "없음"으로 판정).
  for (const h of '0123456789abcdef') {
    out.set(`idx/id/${h}.txt`, (idShards.get(h) ?? []).join('\n'));
  }

  const refundDocs: RefundDoc[] = refunds
    .filter((r) => r.data.reviewStatus === 'verified')
    .sort((a, b) => a.data.order - b.data.order)
    .map((r) => ({
      slug: r.slug,
      title: r.data.title,
      summary: r.data.summary,
      agency: r.data.agency,
      officialName: r.data.officialName,
      officialUrl: r.data.officialUrl,
      howTo: r.data.howTo,
      eligibility: r.data.eligibility,
      cautions: r.data.cautions,
      updatedAt: r.data.updatedAt,
      body: r.body.trim(),
    }));
  out.set('refunds.json', JSON.stringify(refundDocs));

  const meta: Meta = {
    version: fnv1a(allTxt),
    builtAt: today,
    siteUrl,
    isSample,
    total: details.length,
    bucketSize: BUCKET_SIZE,
    buckets,
    regionCodes: REGION_CODES,
    dict: { regions: REGIONS, audiences: AUDIENCES, types: BENEFIT_TYPES },
    refundSlugs: refundDocs.map((r) => r.slug),
  };
  out.set('meta.json', JSON.stringify(meta));

  // 빌드를 멈추면 일일 배포가 중단되므로 경고만 남긴다.
  for (const [path, content] of out) {
    const bytes = new TextEncoder().encode(content).length;
    const limit = path.startsWith('d/') ? BUCKET_WARN_BYTES : FILE_WARN_BYTES;
    if (bytes > limit) console.warn(`[mcp-data] ${path} 크기 초과: ${bytes}B > ${limit}B`);
  }
  return out;
}
