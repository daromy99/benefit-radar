// /rss.xml 본문 생성기. astro:content 에 의존하지 않는 순수 함수만 둔다(vitest 대상).
import type { Grant } from './schema';
import { indexableGrantIds } from './dedupe';
import { getStatus } from './status';
import { SITE_DESCRIPTION, SITE_NAME } from './site';

/** 한 피드에 넣는 최대 항목 수 (편집 글 + 최근 지원금). */
export const RSS_ITEM_LIMIT = 50;
/** 항목 설명(description) 최대 글자 수. 공고 요약문이 장문이어도 피드가 비대해지지 않게 자른다. */
const DESCRIPTION_MAX = 300;
const GRANT_CATEGORY = '지원금';
const REFUND_CATEGORY = '숨은 환급금';

export interface RssGuide {
  slug: string;
  data: { title: string; description: string; category: string; publishedAt: string; updatedAt: string };
}

export interface RssRefund {
  slug: string;
  data: { title: string; summary: string; reviewStatus: 'draft' | 'verified'; updatedAt: string };
}

export interface RssInput {
  siteUrl: string;
  /** KST YYYY-MM-DD — 마감된 공고를 거르는 기준 */
  today: string;
  guides?: readonly RssGuide[];
  refunds?: readonly RssRefund[];
  grants?: readonly Grant[];
  limit?: number;
}

interface FeedItem {
  title: string;
  link: string;
  description: string;
  /** YYYY-MM-DD (KST) */
  date: string;
  category?: string;
  /** 같은 날짜일 때 순서: 편집 글 → 환급금 → 지원금 */
  rank: number;
}

/** XML 에서 의미가 있는 문자만 바꾸고, XML 1.0 에 넣을 수 없는 제어문자는 지운다. */
export function escapeXml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** 'YYYY-MM-DD'(KST 날짜) → RFC 822 pubDate. 그날 00:00 UTC(= 09:00 KST)로 고정한다. */
export function rssPubDate(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toUTCString();
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function shorten(text: string, max = DESCRIPTION_MAX): string {
  const flat = oneLine(text);
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

function byNewest(a: FeedItem, b: FeedItem): number {
  if (a.date !== b.date) return b.date.localeCompare(a.date);
  if (a.rank !== b.rank) return a.rank - b.rank;
  return a.title.localeCompare(b.title, 'ko') || a.link.localeCompare(b.link);
}

function contentItems(input: RssInput, base: string): FeedItem[] {
  const guides = (input.guides ?? []).map((g) => ({
    title: oneLine(g.data.title),
    link: `${base}/guides/${g.slug}`,
    description: shorten(g.data.description),
    date: g.data.updatedAt,
    category: g.data.category,
    rank: 0,
  }));
  // 검수 완료(verified) 환급 글만 공개한다 — 초안 페이지는 noindex 라 피드에도 넣지 않는다.
  const refunds = (input.refunds ?? [])
    .filter((r) => r.data.reviewStatus === 'verified')
    .map((r) => ({
      title: oneLine(r.data.title),
      link: `${base}/refunds/${r.slug}`,
      description: shorten(r.data.summary),
      date: r.data.updatedAt,
      category: REFUND_CATEGORY,
      rank: 1,
    }));
  return [...guides, ...refunds];
}

/**
 * 최근에 추가된 공개 지원금. 색인 대상 대표 공고(활성·indexable·비얇음·같은 사업 1장) 중
 * 마감되지 않은 것만 firstSeenAt(새로 들어온 날) 최신순으로 고른다.
 */
function grantItems(input: RssInput, base: string, limit: number): FeedItem[] {
  const grants = input.grants ?? [];
  if (limit <= 0 || grants.length === 0) return [];
  const indexable = indexableGrantIds(grants, input.today);
  return grants
    .filter((g) => !g.isSample && indexable.has(g.id) && getStatus(g.period, input.today) !== 'closed')
    .sort(
      (a, b) =>
        b.firstSeenAt.localeCompare(a.firstSeenAt) ||
        b.verifiedAt.localeCompare(a.verifiedAt) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, limit)
    .map((g) => ({
      title: oneLine(g.title),
      link: `${base}/grants/${g.id}`,
      description: shorten(g.summary3.map(oneLine).find(Boolean) ?? g.benefit.headline),
      date: g.firstSeenAt,
      category: GRANT_CATEGORY,
      rank: 2,
    }));
}

export function buildRssXml(input: RssInput): string {
  const base = input.siteUrl.replace(/\/+$/, '');
  const limit = input.limit ?? RSS_ITEM_LIMIT;

  // 편집 글(가이드·환급)이 먼저 자리를 잡고, 남는 자리를 가장 최근에 추가된 지원금으로 채운다.
  const content = contentItems(input, base).sort(byNewest).slice(0, limit);
  const grants = grantItems(input, base, limit - content.length);
  const items = [...content, ...grants].sort(byNewest).slice(0, limit);

  const newest = items[0]?.date ?? input.today;
  const itemXml = items.map((it) =>
    [
      '    <item>',
      `      <title>${escapeXml(it.title)}</title>`,
      `      <link>${escapeXml(it.link)}</link>`,
      `      <guid isPermaLink="true">${escapeXml(it.link)}</guid>`,
      `      <pubDate>${rssPubDate(it.date)}</pubDate>`,
      ...(it.category ? [`      <category>${escapeXml(it.category)}</category>`] : []),
      `      <description>${escapeXml(it.description)}</description>`,
      '    </item>',
    ].join('\n'),
  );

  const lines = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(SITE_NAME)}</title>`,
    `    <link>${escapeXml(`${base}/`)}</link>`,
    `    <description>${escapeXml(SITE_DESCRIPTION)}</description>`,
    '    <language>ko</language>',
    `    <lastBuildDate>${rssPubDate(newest)}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(`${base}/rss.xml`)}" rel="self" type="application/rss+xml" />`,
    ...itemXml,
    '  </channel>',
    '</rss>',
    '',
  ];
  return lines.join('\n');
}
