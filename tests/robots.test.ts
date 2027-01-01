import { describe, expect, it } from 'vitest';
import { AI_CRAWLERS, DISALLOWED_PATHS, buildRobots } from '../src/lib/robots';

/** robots.txt 를 빈 줄 기준 그룹으로 나눈다 (주석 줄 제외). */
function groups(txt: string): string[][] {
  return txt
    .trim()
    .split(/\n\s*\n/)
    .map((g) => g.split('\n').filter((l) => l && !l.startsWith('#')));
}

describe('buildRobots', () => {
  const txt = buildRobots('https://example.com/');

  it('주요 AI 크롤러를 정확한 이름으로 명시한다', () => {
    for (const ua of ['GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'PerplexityBot', 'Google-Extended', 'ClaudeBot', 'Yeti']) {
      expect(txt).toContain(`\nUser-agent: ${ua}\n`);
    }
    expect(AI_CRAWLERS.length).toBe(new Set(AI_CRAWLERS).size);
  });

  it('모든 user-agent 그룹이 Allow: / 와 공통 Disallow 를 갖는다', () => {
    const uaGroups = groups(txt).filter((g) => g[0]?.startsWith('User-agent:'));
    expect(uaGroups.length).toBe(2);
    for (const g of uaGroups) {
      expect(g).toContain('Allow: /');
      for (const p of DISALLOWED_PATHS) expect(g).toContain(`Disallow: ${p}`);
      // 사이트 전체를 막는 규칙이 없어야 한다
      expect(g).not.toContain('Disallow: /');
    }
  });

  it('검색·AI 크롤러가 메인과 안내 페이지를 읽을 수 있다', () => {
    const named = groups(txt).find((g) => g.includes('User-agent: GPTBot'))!;
    const fallback = groups(txt).find((g) => g.includes('User-agent: *'))!;
    for (const ua of ['GPTBot', 'OAI-SearchBot', 'PerplexityBot', 'Googlebot']) {
      const group = named.includes(`User-agent: ${ua}`) ? named : fallback;
      const disallowed = group.filter((l) => l.startsWith('Disallow: ')).map((l) => l.slice('Disallow: '.length));
      for (const path of ['/', '/about', '/privacy', '/terms', '/contact']) {
        expect(disallowed.some((d) => path.startsWith(d)), `${ua} ${path}`).toBe(false);
      }
    }
  });

  it('사이트맵 주소는 끝 슬래시 없이 만든다', () => {
    expect(txt).toContain('Sitemap: https://example.com/sitemap-index.xml\n');
  });
});
