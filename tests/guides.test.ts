import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { GuideSchema } from '../src/lib/schema';
import { guideCharCount, matchByKeywords, relatedGuides, sortGuides } from '../src/lib/guides';

const DIR = join(process.cwd(), 'src/content/guides');
const MIN_COUNT = 15;
const MIN_CHARS = 1500; // 공백 제외. 요구사항은 1,500~2,500자 이상.

function load() {
  return readdirSync(DIR)
    .filter((f) => f.endsWith('.md'))
    .map((f) => {
      const raw = readFileSync(join(DIR, f), 'utf8').replace(/^﻿/, '').replace(/\r\n/g, '\n');
      const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
      if (!m) throw new Error(`${f}: 프런트매터가 없습니다`);
      return { id: f.replace(/\.md$/, ''), file: f, data: GuideSchema.parse(parse(m[1])), body: m[2] };
    });
}

function section(body: string, headingRe: RegExp): string {
  const parts = body.split(/^(?=## )/m);
  return parts.find((p) => headingRe.test(p.split('\n')[0])) ?? '';
}

const guides = load();
const refundSlugs = new Set(readdirSync(join(process.cwd(), 'src/content/refunds')).filter((f) => f.endsWith('.md')).map((f) => f.replace(/\.md$/, '')));
const guideSlugs = new Set(guides.map((g) => g.id));
const STATIC_ROUTES = new Set(['/', '/refunds', '/guides', '/about', '/contact', '/privacy', '/terms', '/saved', '/regions', '/targets', '/targets/youth', '/targets/parent', '/targets/business', '/targets/founder']);

function internalLinks(text: string): string[] {
  return [...text.matchAll(/\]\((\/[^)\s#?]*)[^)]*\)/g)].map((m) => m[1].replace(/\/$/, '') || '/');
}

function routeExists(href: string): boolean {
  if (STATIC_ROUTES.has(href)) return true;
  const m = href.match(/^\/(refunds|guides)\/([^/]+)$/);
  if (m) return (m[1] === 'refunds' ? refundSlugs : guideSlugs).has(m[2]);
  return false;
}

describe('지원금 가이드 콘텐츠', () => {
  it(`초기 ${MIN_COUNT}편 이상이다`, () => {
    expect(guides.length).toBeGreaterThanOrEqual(MIN_COUNT);
  });

  it('slug 는 소문자·숫자·하이픈이다', () => {
    for (const g of guides) expect(g.id, g.file).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('제목·order 가 중복되지 않는다', () => {
    expect(new Set(guides.map((g) => g.data.title)).size).toBe(guides.length);
    expect(new Set(guides.map((g) => g.data.order)).size).toBe(guides.length);
  });

  for (const g of load()) {
    describe(g.file, () => {
      it(`공백 제외 ${MIN_CHARS}자 이상 (현재 ${guideCharCount(g.data, g.body)}자)`, () => {
        expect(guideCharCount(g.data, g.body)).toBeGreaterThanOrEqual(MIN_CHARS);
      });

      it('필수 구성(함정 3가지·체크리스트·적용 예시)을 갖춘다', () => {
        const traps = section(g.body, /함정|탈락/);
        expect(traps, '자격 함정·탈락 사유 섹션').not.toBe('');
        expect((traps.match(/^### /gm) ?? []).length, '함정 소제목(###)은 정확히 3개').toBe(3);
        const checklist = section(g.body, /체크리스트/);
        expect(checklist, '체크리스트 섹션').not.toBe('');
        expect((checklist.match(/^\s*[-*] /gm) ?? []).length, '체크리스트 항목 5개 이상').toBeGreaterThanOrEqual(5);
        expect(section(g.body, /예시|사례/), '적용 예시 섹션').not.toBe('');
      });

      it('본문에 내부 링크가 있고 모두 실제 경로를 가리킨다', () => {
        const links = [...internalLinks(g.body), ...g.data.related.map((r) => r.href)];
        expect(internalLinks(g.body).length, '본문 내부 링크').toBeGreaterThanOrEqual(1);
        for (const l of links) expect(routeExists(l), `${l} 경로가 없습니다`).toBe(true);
      });

      it('본문에 H1·외부 스크립트·자기 자신 링크가 없다', () => {
        expect(g.body).not.toMatch(/^# /m);
        expect(g.body).not.toMatch(/<script/i);
        expect(internalLinks(g.body)).not.toContain(`/guides/${g.id}`);
      });
    });
  }
});

describe('guides 유틸', () => {
  const mk = (id: string, category: string, order: number) => ({ id, data: { category, order } as never });
  it('sortGuides 는 order 순', () => {
    expect(sortGuides([mk('b', 'x', 2), mk('a', 'x', 1)]).map((g) => g.id)).toEqual(['a', 'b']);
  });
  it('relatedGuides 는 같은 카테고리를 우선하고 자기 자신을 뺀다', () => {
    const all = [mk('a', 'x', 1), mk('b', 'y', 2), mk('c', 'x', 3), mk('d', 'z', 4)];
    expect(relatedGuides(all, all[0], 2).map((g) => g.id)).toEqual(['c', 'b']);
  });
  it('matchByKeywords 는 공백·대소문자를 무시한다', () => {
    const items = [{ title: '청년 월세 지원' }, { title: '소상공인 정책자금' }];
    expect(matchByKeywords(items, ['청년월세']).map((i) => i.title)).toEqual(['청년 월세 지원']);
    expect(matchByKeywords(items, [])).toEqual([]);
  });
});
