// 계약 진단 가이드: 실제 프로덕션 빌드 결과물로 사이트맵·메타·링크·구조화 데이터·본문을 검사한다.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GUIDES, guidePath } from '../src/lib/guides';
import { OTHER_SERVICES } from '../src/lib/other-services';

const SITE = 'https://example.com';
const ADSENSE = 'ca-pub-0000000000000000';
const SLUGS = [
  'mvno-discount-end',
  'internet-cancel-vs-keep',
  'ott-free-trial-billing-date',
  'internet-renewal-compare',
  'bundle-discount-loss',
  'rental-contract-end-checklist',
];
const GUIDE_PATHS = SLUGS.map(guidePath);
const ALL_PATHS = ['/', '/about', '/contact', '/privacy', '/terms', '/guides', ...GUIDE_PATHS];

let out = '';
const pages = new Map<string, string>();

beforeAll(() => {
  out = mkdtempSync(join(tmpdir(), 'guides-build-'));
  execFileSync(process.execPath, ['node_modules/astro/bin/astro.mjs', 'build', '--outDir', out], {
    env: { ...process.env, NODE_ENV: 'production', VITEST: '', SITE_ENV: 'production', PUBLIC_SITE_URL: SITE, PUBLIC_ADSENSE_CLIENT: ADSENSE, ASTRO_TELEMETRY_DISABLED: '1' },
    stdio: 'pipe',
  });
  for (const path of ALL_PATHS) pages.set(path, readFileSync(join(out, path === '/' ? 'index.html' : `${path.slice(1)}.html`), 'utf8'));
}, 120_000);

afterAll(() => {
  if (out) rmSync(out, { recursive: true, force: true });
});

const html = (path: string) => pages.get(path)!;
const decode = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const first = (path: string, re: RegExp) => decode(re.exec(html(path))?.[1] ?? '');
const titleOf = (path: string) => first(path, /<title>([^<]*)<\/title>/);
const descriptionOf = (path: string) => first(path, /<meta name="description" content="([^"]*)"/);
const hrefs = (path: string) => [...html(path).matchAll(/<a\s[^>]*?href="([^"]+)"/g)].map((m) => decode(m[1]!));
const jsonLd = (path: string) =>
  [...html(path).matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]!) as Record<string, any>);
/** 본문(도구 안내·출처·면책 문구 제외)의 글자. 공백은 하나로 친다. */
const bodyText = (path: string) => {
  const body = /data-guide-body[^>]*>([\s\S]*?)<section class="panel/.exec(html(path))?.[1] ?? '';
  return decode(body.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
};

describe('사이트맵', () => {
  it('허브와 가이드 6편을 포함해 정확히 12개 주소를 싣는다', () => {
    const files = readdirSync(out).filter((f) => /^sitemap-\d+\.xml$/.test(f));
    const urls = files.flatMap((f) => [...readFileSync(join(out, f), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!.replace(/\/$/, '')));
    expect(urls.sort()).toEqual(ALL_PATHS.map((p) => `${SITE}${p}`.replace(/\/$/, '')).sort());
  });
});

describe('가이드 목록', () => {
  it('요청한 6편이 순서대로 있다', () => {
    expect(GUIDES.map((g) => g.slug)).toEqual(SLUGS);
  });

  it('허브·메인 하단에서 6편 모두, 헤더·푸터에서 허브로 갈 수 있다', () => {
    for (const path of ['/', '/guides']) expect(hrefs(path)).toEqual(expect.arrayContaining(GUIDE_PATHS));
    for (const path of ALL_PATHS) {
      const [header] = /<header class="border-b[\s\S]*?<\/header>/.exec(html(path)) ?? [''];
      const [footer] = /<footer[\s\S]*?<\/footer>/.exec(html(path)) ?? [''];
      expect(header, `${path} 헤더`).toContain('href="/guides"');
      expect(footer, `${path} 푸터`).toContain('계약 진단 가이드');
    }
  });
});

describe('메타', () => {
  it('제목과 설명이 페이지마다 다르고 길이가 알맞다', () => {
    const paths = ['/guides', ...GUIDE_PATHS];
    expect(new Set(ALL_PATHS.map(titleOf)).size).toBe(ALL_PATHS.length);
    expect(new Set(ALL_PATHS.map(descriptionOf)).size).toBe(ALL_PATHS.length);
    for (const path of paths) {
      expect(titleOf(path).length, titleOf(path)).toBeLessThanOrEqual(60);
      expect(descriptionOf(path).length, descriptionOf(path)).toBeGreaterThanOrEqual(50);
      expect(descriptionOf(path).length, descriptionOf(path)).toBeLessThanOrEqual(160);
    }
  });

  it.each(['/guides', ...GUIDE_PATHS])('%s: canonical·색인 허용·h1 하나', (path) => {
    expect(first(path, /<link rel="canonical" href="([^"]*)"/)).toBe(`${SITE}${path}`);
    expect(first(path, /<meta name="robots" content="([^"]*)"/)).toMatch(/^index, follow/);
    expect(html(path).match(/<h1[\s>]/g)).toHaveLength(1);
  });

  it('모든 페이지가 AdSense 스크립트와 비동기 Pretendard 를 유지한다', () => {
    for (const path of ALL_PATHS) {
      expect(html(path)).toContain(`adsbygoogle.js?client=${ADSENSE}`);
      expect(html(path)).toMatch(/rel="preload" as="style" href="[^"]*pretendard[^"]*" onload="this\.onload=null;this\.rel='stylesheet'"/);
    }
  });
});

describe('구조화 데이터', () => {
  it.each(SLUGS)('%s: Article 과 BreadcrumbList 가 화면 내용과 같다', (slug) => {
    const path = guidePath(slug);
    const guide = GUIDES.find((g) => g.slug === slug)!;
    const lds = jsonLd(path);
    const article = lds.find((l) => l['@type'] === 'Article')!;
    expect(article).toMatchObject({ headline: guide.title, mainEntityOfPage: `${SITE}${path}`, dateModified: guide.last_verified });
    expect(Date.parse(article.dateModified)).toBeGreaterThanOrEqual(Date.parse(article.datePublished));
    expect(first(path, /<h1[^>]*>([^<]*)<\/h1>/)).toBe(guide.title);

    const crumbs = lds.find((l) => l['@type'] === 'BreadcrumbList')!;
    expect(crumbs.itemListElement.map((i: any) => [i.position, i.item])).toEqual([
      [1, `${SITE}/`],
      [2, `${SITE}/guides`],
      [3, `${SITE}${path}`],
    ]);
  });
});

describe('본문', () => {
  it.each(SLUGS)('%s: 체크리스트·예시 계산·실수·출처·확인일·면책·도구 연결을 갖춘다', (slug) => {
    const path = guidePath(slug);
    const text = bodyText(path);
    expect(text.length).toBeGreaterThanOrEqual(1500);
    expect(text.length).toBeLessThanOrEqual(2500);
    expect(html(path).match(/type="checkbox"/g)!.length).toBeGreaterThanOrEqual(4);
    expect(text).toContain('예시');
    expect(text).toContain('자주 하는 실수');
    expect(html(path)).toContain('<time datetime="2027-01-02">2027년 1월 2일</time>');
    expect(html(path)).toContain('출처와 공식 확인 경로');
    expect(html(path)).toContain('특정 회사의 요금이 아닙니다');
    expect(hrefs(path).some((h) => /^\/#(compare|sms|register)$/.test(h))).toBe(true);
  });

  it('긴 문장을 여러 글에서 되풀이하지 않는다', () => {
    const seen = new Map<string, string>();
    for (const path of GUIDE_PATHS) {
      for (const raw of bodyText(path).split(/(?<=[.?])\s/)) {
        const sentence = raw.trim();
        if (sentence.length < 25) continue;
        expect(seen.get(sentence), `${path}: ${sentence}`).toBeUndefined();
        seen.set(sentence, path);
      }
    }
  });

  it('입력값을 보내는 form 이나 추가 스크립트가 없다', () => {
    for (const path of ['/guides', ...GUIDE_PATHS]) {
      expect(html(path)).not.toMatch(/<form[\s>]/);
      expect(html(path)).not.toMatch(/<script type="module"/);
    }
  });
});

describe('링크', () => {
  it('내부 링크와 앵커가 모두 실제로 있다', () => {
    for (const path of ALL_PATHS) {
      for (const href of hrefs(path).filter((h) => h.startsWith('/') || h.startsWith('#'))) {
        const url = new URL(href, `${SITE}${path}`);
        const file = url.pathname === '/' ? 'index.html' : `${url.pathname.slice(1)}.html`;
        expect(existsSync(join(out, file)), `${path} → ${href}`).toBe(true);
        if (url.hash) expect(readFileSync(join(out, file), 'utf8'), `${path} → ${href}`).toContain(`id="${url.hash.slice(1)}"`);
      }
    }
  });

  it('출처는 https 링크이고 새 창으로 열린다', () => {
    for (const guide of GUIDES) {
      const links = guide.sources.filter((s) => s.href);
      expect(links.length, guide.slug).toBeGreaterThanOrEqual(2);
      expect(new Set(links.map((s) => s.href)).size).toBe(links.length);
      for (const { href } of links) expect(new URL(href!).protocol).toBe('https:');
    }
    for (const path of GUIDE_PATHS) {
      for (const [tag] of html(path).matchAll(/<a\s[^>]*href="https:[^>]*>/g)) expect(tag).toMatch(/target="_blank"[^>]*rel="noopener"|rel="noopener"[^>]*target="_blank"/);
    }
  });
});

describe('도도넥스트의 다른 서비스 배너', () => {
  const expected: Array<[string, string]> = [
    ['https://getaicard.com', 'GetAICard'],
    ['https://haruread.com', '하루리드'],
    ['https://pocketkorea.com/foreign-friendly', '포켓코리아'],
    ['https://dodonext.com/play', '도도넥스트 /play'],
  ];

  it('홈 하단(가이드 목록 아래, 푸터 위)에 4개 카드가 새 창 링크로 있다', () => {
    const home = html('/');
    const section = /<section[^>]*data-other-services[\s\S]*?<\/section>/.exec(home)?.[0] ?? '';
    expect(section).toContain('도도넥스트의 다른 서비스');
    const tags = [...section.matchAll(/<a\s[^>]*>/g)].map((m) => m[0]);
    expect(tags).toHaveLength(4);
    for (const [href, name] of expected) {
      expect(section).toContain(`href="${href}"`);
      expect(section).toContain(name);
    }
    for (const tag of tags) {
      expect(tag).toMatch(/target="_blank"/);
      expect(tag).toMatch(/rel="noopener"/);
    }
    expect(home.indexOf('data-other-services')).toBeGreaterThan(home.indexOf('data-guides'));
    expect(home.indexOf('data-other-services')).toBeLessThan(home.indexOf('<footer'));
  });

  it('4개 카드가 각 서비스의 실제 로고 이미지와 고유 브랜드 색을 입는다', () => {
    const home = html('/');
    const section = /<section[^>]*data-other-services[\s\S]*?<\/section>/.exec(home)?.[0] ?? '';
    // 예전 공통 초록 타일(글자 마크)은 사라지고 실제 로고 <img> 4개가 남는다
    expect(section).not.toContain('service-card__mark');
    expect(section.match(/<img\s[^>]*class="service-card__logo"/g)).toHaveLength(4);
    for (const s of OTHER_SERVICES) {
      expect(section).toContain(`src="${s.logo}"`);
      expect(section).toContain(`--svc-accent:${s.brand.accent}`);
      expect(section).toContain(`--svc-ink:${s.brand.ink}`);
      expect(section).toContain(`--svc-soft:${s.brand.soft}`);
      // 로고 파일이 빌드 결과물에 실제로 함께 나온다
      expect(existsSync(join(out, s.logo.slice(1)))).toBe(true);
    }
    expect(new Set(OTHER_SERVICES.map((s) => s.brand.accent)).size).toBe(4);
  });

  it('/guides 하단 한 줄에도 4개 링크가 새 창으로 있다', () => {
    const hub = html('/guides');
    const line = /<p[^>]*data-other-services-line[\s\S]*?<\/p>/.exec(hub)?.[0] ?? '';
    const tags = [...line.matchAll(/<a\s[^>]*>/g)].map((m) => m[0]);
    expect(tags).toHaveLength(4);
    for (const [href] of expected) expect(line).toContain(`href="${href}"`);
    for (const tag of tags) {
      expect(tag).toMatch(/target="_blank"/);
      expect(tag).toMatch(/rel="noopener"/);
    }
  });

  it('광고·색인 설정은 그대로다', () => {
    const home = html('/');
    expect(home).toContain(`adsbygoogle.js?client=${ADSENSE}`);
    expect(home).toMatch(/<meta name="robots" content="index, follow/);
    expect(readFileSync(join(out, 'ads.txt'), 'utf8')).toContain('pub-3917540873579229');
  });
});
