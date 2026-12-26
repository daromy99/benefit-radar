import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildRssXml, escapeXml, rssPubDate, RSS_ITEM_LIMIT, type RssGuide, type RssRefund } from '../src/lib/rss';
import type { Grant } from '../src/lib/schema';

const TODAY = '2026-12-26';
const SITE = 'https://example.test';

function grant(over: Partial<Grant> = {}): Grant {
  const id = over.id ?? 'gov24-1';
  const long = '가'.repeat(80);
  return {
    id,
    source: 'gov24',
    sourceId: id,
    sourceUrl: 'https://example.com/1',
    applyUrl: null,
    title: '청년 월세 지원',
    agency: '국토부',
    groupKey: `g-${id}`,
    seriesKey: null,
    audiences: ['youth'],
    regions: ['전국'],
    regionDetail: null,
    benefitTypes: ['cash'],
    benefit: { headline: '월세 지원', amountText: null, amountMax: null },
    period: { kind: 'always', startDate: null, endDate: null, rawText: '상시' },
    summary3: [`요약 ${id}`, long, long],
    eligibility: [long],
    exclusions: [],
    documents: [],
    howToApply: [],
    faq: [],
    ai: { generated: true, provider: null, generatedAt: null, grounded: true },
    sourceHash: 'h',
    enrichedHash: null,
    firstSeenAt: TODAY,
    lastSeenAt: TODAY,
    missCount: 0,
    verifiedAt: TODAY,
    lifecycle: 'active',
    isSample: false,
    indexable: true,
    ...over,
  };
}

function guide(slug: string, over: Partial<RssGuide['data']> = {}): RssGuide {
  return {
    slug,
    data: {
      title: `가이드 ${slug}`,
      description: `가이드 설명 ${slug}`,
      category: '세금·환급',
      publishedAt: '2026-11-01',
      updatedAt: '2026-11-20',
      ...over,
    },
  };
}

function refund(slug: string, over: Partial<RssRefund['data']> = {}): RssRefund {
  return {
    slug,
    data: { title: `환급 ${slug}`, summary: `환급 요약 ${slug}`, reviewStatus: 'verified', updatedAt: '2026-11-15', ...over },
  };
}

interface ParsedItem {
  title: string;
  link: string;
  guid: string;
  pubDate: string;
  category: string | null;
  description: string;
}

function itemsOf(xml: string): ParsedItem[] {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
    const body = m[1]!;
    const pick = (tag: string) => new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(body)?.[1] ?? '';
    return {
      title: pick('title'),
      link: pick('link'),
      guid: pick('guid'),
      pubDate: pick('pubDate'),
      category: body.includes('<category>') ? pick('category') : null,
      description: pick('description'),
    };
  });
}

describe('/rss.xml — RSS 2.0 문서', () => {
  it('채널 정보와 항목을 표준 RSS 2.0 골격으로 만든다', () => {
    const xml = buildRssXml({
      siteUrl: `${SITE}/`,
      today: TODAY,
      guides: [guide('g1', { updatedAt: '2026-12-10', title: '생활 가이드' })],
      refunds: [refund('r1', { updatedAt: '2026-12-05' })],
      grants: [grant({ id: 'gov24-1', firstSeenAt: '2026-12-20', title: '청년 월세 지원' })],
    });

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">');
    expect(xml).toContain('<title>혜택레이더</title>');
    expect(xml).toContain(`<link>${SITE}/</link>`);
    expect(xml).toContain('<language>ko</language>');
    expect(xml).toContain(`<atom:link href="${SITE}/rss.xml" rel="self" type="application/rss+xml" />`);
    expect(xml.trimEnd().endsWith('</rss>')).toBe(true);

    const items = itemsOf(xml);
    expect(items.map((i) => i.link)).toEqual([
      `${SITE}/grants/gov24-1`,
      `${SITE}/guides/g1`,
      `${SITE}/refunds/r1`,
    ]);
    expect(items[0]!.guid).toBe(`${SITE}/grants/gov24-1`);
    expect(items[0]!.category).toBe('지원금');
    expect(items[1]!.category).toBe('세금·환급');
    expect(items[2]!.category).toBe('숨은 환급금');
    expect(items[0]!.description).toBe('요약 gov24-1');
    // lastBuildDate 는 가장 최신 항목의 날짜
    expect(xml).toContain(`<lastBuildDate>${rssPubDate('2026-12-20')}</lastBuildDate>`);
  });

  it('pubDate 는 RFC 822 형식 GMT 로, 날짜는 KST 그날 00:00 UTC 로 고정한다', () => {
    expect(rssPubDate('2026-12-20')).toBe('Sun, 20 Dec 2026 00:00:00 GMT');
    const xml = buildRssXml({ siteUrl: SITE, today: TODAY, guides: [guide('g1', { updatedAt: '2026-12-10' })] });
    expect(itemsOf(xml)[0]!.pubDate).toBe('Thu, 10 Dec 2026 00:00:00 GMT');
  });

  it('항목이 없어도 유효한 채널을 만든다 (lastBuildDate 는 기준일)', () => {
    const xml = buildRssXml({ siteUrl: SITE, today: TODAY });
    expect(itemsOf(xml)).toHaveLength(0);
    expect(xml).toContain(`<lastBuildDate>${rssPubDate(TODAY)}</lastBuildDate>`);
    expect(xml).toContain('<channel>');
  });
});

describe('/rss.xml — 공개 항목 선별', () => {
  it('draft 환급금·비색인·삭제·샘플·마감·중복 변형 공고는 넣지 않는다', () => {
    const xml = buildRssXml({
      siteUrl: SITE,
      today: TODAY,
      refunds: [refund('ok'), refund('draft', { reviewStatus: 'draft' })],
      grants: [
        grant({ id: 'ok-1', title: '정상공고' }),
        grant({ id: 'ni-1', title: '비색인공고', indexable: false }),
        grant({ id: 'rm-1', title: '삭제공고', lifecycle: 'removed' }),
        grant({ id: 'sm-1', title: '샘플공고', isSample: true }),
        grant({ id: 'thin-1', title: '얇은공고', summary3: ['짧음', '짧음', '짧음'], eligibility: [] }),
        grant({ id: 'cl-1', title: '마감공고', period: { kind: 'fixed', startDate: '2026-01-01', endDate: '2026-02-01', rawText: '' } }),
        grant({ id: 'dup-a', title: '대표공고', groupKey: 'same-group' }),
        grant({ id: 'dup-b', title: '지역변형공고', groupKey: 'same-group', regionDetail: '마포구' }),
      ],
    });
    const titles = itemsOf(xml).map((i) => i.title);
    expect(titles).toContain('정상공고');
    expect(titles).toContain('대표공고');
    expect(titles).toContain('환급 ok');
    for (const hidden of ['비색인공고', '삭제공고', '샘플공고', '얇은공고', '마감공고', '지역변형공고', '환급 draft']) {
      expect(titles, hidden).not.toContain(hidden);
    }
  });

  it('최신순으로 정렬하고, 같은 날짜면 가이드 → 환급 → 지원금 순으로 둔다', () => {
    const xml = buildRssXml({
      siteUrl: SITE,
      today: TODAY,
      guides: [guide('g', { updatedAt: '2026-12-01', title: '같은날 가이드' })],
      refunds: [refund('r', { updatedAt: '2026-12-01', title: '같은날 환급' })],
      grants: [
        grant({ id: 'same', firstSeenAt: '2026-12-01', title: '같은날 공고' }),
        grant({ id: 'newer', firstSeenAt: '2026-12-15', title: '최신 공고' }),
        grant({ id: 'older', firstSeenAt: '2026-11-01', title: '오래된 공고' }),
      ],
    });
    expect(itemsOf(xml).map((i) => i.title)).toEqual(['최신 공고', '같은날 가이드', '같은날 환급', '같은날 공고', '오래된 공고']);
  });

  it(`총 ${RSS_ITEM_LIMIT}건을 넘지 않고, 남는 자리는 가장 최근에 추가된 지원금으로 채운다`, () => {
    const grants = Array.from({ length: 60 }, (_, i) => {
      const date = new Date(Date.UTC(2026, 11, 26) - i * 86400000).toISOString().slice(0, 10);
      return grant({ id: `g-${i}`, title: `공고 ${i}`, firstSeenAt: date });
    });
    const xml = buildRssXml({
      siteUrl: SITE,
      today: TODAY,
      guides: [guide('g1'), guide('g2')],
      refunds: [refund('r1')],
      grants,
    });
    const items = itemsOf(xml);
    expect(items).toHaveLength(RSS_ITEM_LIMIT);
    // 편집 글 3건 + 지원금 47건. 가장 오래된 공고(11월)는 밀려난다.
    expect(items.filter((i) => i.link.includes('/grants/'))).toHaveLength(RSS_ITEM_LIMIT - 3);
    expect(items.filter((i) => i.link.includes('/guides/'))).toHaveLength(2);
    expect(items.some((i) => i.title === '공고 46')).toBe(true);
    expect(items.some((i) => i.title === '공고 47')).toBe(false);
    expect(items.some((i) => i.title === '공고 59')).toBe(false);
    // 날짜 내림차순
    const times = items.map((i) => Date.parse(i.pubDate));
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  it('limit 로 항목 수를 줄일 수 있다', () => {
    const xml = buildRssXml({
      siteUrl: SITE,
      today: TODAY,
      limit: 2,
      guides: [guide('g1', { updatedAt: '2026-12-03' }), guide('g2', { updatedAt: '2026-12-02' }), guide('g3', { updatedAt: '2026-12-01' })],
    });
    expect(itemsOf(xml).map((i) => i.link)).toEqual([`${SITE}/guides/g1`, `${SITE}/guides/g2`]);
  });

  it('설명은 공백을 정리하고 300자에서 자른다', () => {
    const xml = buildRssXml({
      siteUrl: SITE,
      today: TODAY,
      guides: [guide('long', { description: `${'가 '.repeat(200)}끝` })],
    });
    const desc = itemsOf(xml)[0]!.description;
    expect(desc.length).toBeLessThanOrEqual(300);
    expect(desc.endsWith('…')).toBe(true);
    expect(desc).not.toContain('  ');
  });
});

describe('/rss.xml — XML 이스케이프', () => {
  it('& < > " \' 를 엔티티로 바꾸고 제어문자는 지운다', () => {
    expect(escapeXml(`A & B <tag> "q" 'x'`)).toBe('A &amp; B &lt;tag&gt; &quot;q&quot; &apos;x&apos;');
    expect(escapeXml('a\u0007b\u0000c')).toBe('abc');
    expect(escapeXml('줄\n바꿈\t탭')).toBe('줄\n바꿈\t탭');
  });

  it('제목·설명·링크에 특수문자가 있어도 엔티티 밖의 & 가 없다', () => {
    const xml = buildRssXml({
      siteUrl: SITE,
      today: TODAY,
      guides: [guide('a&b', { title: `A & B <script> "따옴표" '홑'`, description: 'x < y & z > w\u0007' })],
      grants: [grant({ id: 'x&y', title: '공고 &< >' })],
    });
    expect(xml).not.toMatch(/&(?!(amp|lt|gt|quot|apos);)/);
    expect(xml).toContain('A &amp; B &lt;script&gt; &quot;따옴표&quot; &apos;홑&apos;');
    expect(xml).toContain(escapeXml('x < y & z > w'));
    expect(xml).toContain(`<link>${SITE}/guides/a&amp;b</link>`);
    expect(xml).not.toContain('\u0007');
  });
});

describe('/rss.xml — 연결(링크 태그·헤더)', () => {
  it('<head> 에 RSS alternate 링크가 있다', () => {
    const layout = readFileSync('src/layouts/BaseLayout.astro', 'utf8');
    expect(layout).toContain('<link rel="alternate" type="application/rss+xml"');
    expect(layout).toContain("absoluteUrl('/rss.xml')");
  });

  it('public/_headers 가 /rss.xml 을 application/rss+xml 로 내보낸다', () => {
    // _headers: 들여쓴 줄은 직전 패턴의 헤더다(블록 사이에 빈 줄이 없을 수도 있다).
    const headers = new Map<string, string[]>();
    let pattern: string | null = null;
    for (const raw of readFileSync('public/_headers', 'utf8').split('\n')) {
      if (!raw.trim() || raw.trimStart().startsWith('#')) continue;
      if (/^\s/.test(raw)) {
        if (pattern) headers.get(pattern)?.push(raw.trim());
      } else {
        pattern = raw.trim();
        headers.set(pattern, []);
      }
    }
    expect(headers.get('/rss.xml')).toContain('Content-Type: application/rss+xml; charset=utf-8');
  });
});
