import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Cloudflare Workers Static Assets 의 메타파일(_headers·_redirects) 검증.
// 이 파일들은 Worker 코드가 아니라 "배포 설정"이라 단위 테스트가 없으면 조용히 어긋난다.
// (예: Worker 이름·계정 하위 도메인이 바뀌었는데 _headers 를 그대로 두면 옛 주소가 다시 색인된다)

/** 계정 하위 도메인 — 근거: https://hyetaek-radar.hyetaek-radar.workers.dev 이 살아 있다. */
const ACCOUNT = 'hyetaek-radar';

interface Block {
  pattern: string;
  headers: Map<string, string>;
}

/** _headers 를 (패턴, 헤더들) 덩어리로 나눈다. 들여쓴 줄이 직전 패턴의 헤더다. */
function blocks(txt: string): Block[] {
  const out: Block[] = [];
  let cur: Block | null = null;
  for (const raw of txt.split('\n')) {
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue;
    if (/^\s/.test(raw)) {
      const idx = raw.indexOf(':');
      if (cur && idx > 0) cur.headers.set(raw.slice(0, idx).trim().toLowerCase(), raw.slice(idx + 1).trim());
      continue;
    }
    cur = { pattern: raw.trim(), headers: new Map() };
    out.push(cur);
  }
  return out;
}

/**
 * _headers 패턴을 정규식으로 옮긴다.
 * `*` 는 임의 문자열(splat), `:이름` 은 한 라벨(점·슬래시 제외 — Cloudflare 플레이스홀더 규칙).
 * Cloudflare 는 포트·프로토콜을 무시하고 매칭하므로 호스트+경로만 비교한다.
 */
function toRegExp(pattern: string): RegExp {
  let re = '';
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i]!;
    const placeholder = /^:([A-Za-z]\w*)/.exec(pattern.slice(i));
    if (ch === '*') re += '.*';
    else if (placeholder) {
      re += '[^./]+';
      i += placeholder[0].length - 1;
    } else re += ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

const headerBlocks = blocks(readFileSync('public/_headers', 'utf8'));
const wrangler = readFileSync('wrangler.jsonc', 'utf8');
/** wrangler.jsonc 의 첫 `"name"` = Worker 이름 (뒤의 database_name 과 구분). */
const workerName = /"name"\s*:\s*"([^"]+)"/.exec(wrangler)?.[1] ?? '';
const previewYml = readFileSync('.github/workflows/deploy-preview.yml', 'utf8');
const previewName = /--name\s+(\S+)/.exec(previewYml)?.[1] ?? '';

/** 주어진 호스트+경로에 noindex 를 거는 규칙들. */
function noindexRulesFor(url: string): Block[] {
  const target = new URL(url);
  const key = `https://${target.host}${target.pathname}`;
  return headerBlocks.filter((b) => b.headers.get('x-robots-tag')?.includes('noindex') && toRegExp(b.pattern).test(key));
}

describe('public/_headers — workers.dev 색인 가드', () => {
  it('wrangler.jsonc / preview 워크플로의 Worker 이름을 읽어낸다', () => {
    expect(workerName).toBe('benefit-radar');
    expect(previewName).toBe('benefit-radar-preview');
  });

  it.each([
    ['배포 Worker', () => workerName],
    ['프리뷰 Worker', () => previewName],
  ])('%s 의 workers.dev 주소(모든 경로)에 noindex, nofollow 가 걸린다', (_label, name) => {
    for (const path of ['/', '/about', '/grants/some-old-page']) {
      const rules = noindexRulesFor(`https://${name()}.${ACCOUNT}.workers.dev${path}`);
      expect(rules.length, `${name()}${path} 를 덮는 규칙이 없다`).toBeGreaterThan(0);
      expect(rules[0]?.headers.get('x-robots-tag')).toBe('noindex, nofollow');
    }
  });

  it('이름을 바꿔 새로 생긴 workers.dev 주소도 덮는다 (계정 하위 전체)', () => {
    expect(noindexRulesFor(`https://brand-new-worker.${ACCOUNT}.workers.dev/`).length).toBeGreaterThan(0);
  });

  it('본도메인(mybenefitradar.com)에는 noindex 를 걸지 않는다 — 실서비스가 검색에서 빠지면 안 된다', () => {
    for (const url of ['https://mybenefitradar.com/', 'https://www.mybenefitradar.com/about', 'https://mybenefitradar.com/privacy']) {
      expect(noindexRulesFor(url), `${url} 이 noindex 규칙에 걸린다`).toHaveLength(0);
    }
  });

  it('전체 경로(/*)에 noindex 를 거는 규칙은 없다 (본도메인까지 막힌다)', () => {
    for (const b of headerBlocks) {
      if (b.headers.get('x-robots-tag')?.includes('noindex')) expect(b.pattern).not.toBe('/*');
    }
  });
});

describe('public/_redirects', () => {
  const txt = readFileSync('public/_redirects', 'utf8');

  it('/sitemap.xml 을 /sitemap-index.xml 로 301 한다 (404 대신)', () => {
    const line = txt
      .split('\n')
      .map((l) => l.trim())
      .find((l) => l.startsWith('/sitemap.xml '));
    expect(line).toBe('/sitemap.xml /sitemap-index.xml 301');
  });

  it('사이트맵 말고는 리다이렉트가 없다 — 삭제된 /grants/* 를 홈으로 보내지 않는다 (soft 404 방지)', () => {
    const rules = txt.split('\n').filter((l) => l.trim() && !l.startsWith('#'));
    expect(rules).toEqual(['/sitemap.xml /sitemap-index.xml 301']);
  });

  it('없는 경로는 404 로 응답하도록 설정돼 있다 (SPA 폴백 아님)', () => {
    expect(wrangler).toContain('"not_found_handling": "404-page"');
  });

  it('리다이렉트 대상이 사이트맵 통합이 실제로 만드는 경로다', () => {
    // 대상이 없는 파일이면 301 → 404 로 끝난다. @astrojs/sitemap 기본 산출물은 sitemap-index.xml.
    const astro = readFileSync('astro.config.mjs', 'utf8');
    expect(astro).toContain('sitemap({');
    expect(txt).toContain('/sitemap-index.xml');
  });
});

describe('public/favicon.ico — 네이버 서치어드바이저 파비콘', () => {
  // 사이트 진단은 <link rel="icon"> 과 무관하게 /favicon.ico 를 직접 요청한다.
  // 이전에는 public/favicon.svg 만 있어 /favicon.ico 가 404 로 잡혔다 (2026-12-20).
  const ico = readFileSync('public/favicon.ico');

  it('16·32·48 멀티사이즈 ICO 다', () => {
    expect(ico.readUInt16LE(0), 'reserved').toBe(0);
    expect(ico.readUInt16LE(2), 'type=icon').toBe(1);
    const count = ico.readUInt16LE(4);
    expect(count).toBe(3);
    const sizes: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const off = 6 + i * 16;
      const width = ico.readUInt8(off);
      const height = ico.readUInt8(off + 1);
      const bpp = ico.readUInt16LE(off + 6);
      const bytes = ico.readUInt32LE(off + 8);
      const dataOff = ico.readUInt32LE(off + 12);
      expect(bpp, '32-bit').toBe(32);
      expect(dataOff + bytes, '파일 범위 안').toBeLessThanOrEqual(ico.length);
      expect(ico.subarray(dataOff, dataOff + 4).toString('hex'), 'PNG 서명').toBe('89504e47');
      sizes.push(`${width}x${height}`);
    }
    expect(sizes.sort()).toEqual(['16x16', '32x32', '48x48']);
  });

  it('head 가 /favicon.ico 와 /favicon.svg 를 모두 가리킨다', () => {
    const layout = readFileSync('src/layouts/BaseLayout.astro', 'utf8');
    expect(layout).toContain('<link rel="icon" href="/favicon.ico" sizes="any" />');
    expect(layout).toContain('<link rel="icon" href="/favicon.svg" type="image/svg+xml" />');
  });
});

describe('public/ads.txt', () => {
  it('기존 애드센스 판매자 정보를 유지한다', () => {
    expect(readFileSync('public/ads.txt', 'utf8').trim()).toBe('google.com, pub-3917540873579229, DIRECT, f08c47fec0942fa0');
  });
});
