import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '..');
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

describe('패밀리 마퀴 — 푸터 위 도도넥스트 무료 도구 띠', () => {
  const src = read('src/components/FamilyMarquee.astro');
  // 화면에 나가는 문구만 보도록 주석을 뗀다(주석에는 '제휴·파트너·후원을 쓰지 않는다'는 안내가 있다).
  const code = src.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const layout = read('src/layouts/BaseLayout.astro');

  it('표기는 사실대로: 제휴·파트너·후원 표현과 가격 문구를 쓰지 않는다', () => {
    for (const word of ['제휴', '파트너', '후원']) expect(code).not.toContain(word);
    expect(code).toContain('도도넥스트가 만든 무료 도구');
    expect(code).not.toMatch(/\d[\d,]*원|₩\s*\d/);
  });

  it('자매 서비스 5곳으로 가는 링크를 담고, 지금 사이트(이 사이트)는 뺀다', () => {
    for (const href of [
      'https://myautorecipe.com',
      'https://getaicard.com',
      'https://haruread.com',
      'https://pocketkorea.com',
      'https://dodonext.com/play',
    ]) {
      expect(src).toContain(href);
    }
    expect(src).not.toContain('mybenefitradar.com');
    expect(src).not.toContain('혜택레이더');
  });

  it('접근성: nav 랜드마크 · aria-label · 새 탭 noopener · 중복 벌은 aria-hidden/tabindex=-1', () => {
    expect(src).toContain('<nav class="family-marquee" aria-label={label}>');
    expect(src).toContain('target="_blank"');
    expect(src).toContain('rel="noopener"');
    expect(src).toContain('aria-hidden={silent ? \'true\' : undefined}');
    expect(src).toContain('tabindex={silent ? -1 : undefined}');
  });

  it('애니메이션: CSS @keyframes 만 쓰고, 마우스 호버·키보드 포커스에만 멈추고, 손으로 밀 수 있고, reduced-motion 대체를 둔다', () => {
    expect(src).toContain('@keyframes family-marquee-scroll');
    expect(src).toContain('animation: family-marquee-scroll');
    // 터치 탭 뒤에는 :hover·:focus-within 이 남으므로, 멈춤은 마우스 호버·키보드 포커스에만 건다
    const pause = src.match(/@media \(hover: hover\) and \(pointer: fine\) \{[\s\S]*?\n\s*\}\n\s*\}/)?.[0] ?? '';
    expect(pause).toContain('.family-marquee:hover .family-marquee__group');
    expect(pause).toContain('.family-marquee:has(:focus-visible) .family-marquee__group');
    expect(pause.match(/animation-play-state: paused/g)).toHaveLength(2);
    expect(src.match(/animation-play-state: paused/g)).toHaveLength(2);
    expect(src).not.toContain('.family-marquee:focus-within');
    // 손가락으로 옆으로 밀 수 있고(스크롤바는 숨김), 스크롤 범위는 흐름과 무관하게 고정된다
    expect(src).toContain('overflow-x: auto;');
    expect(src).toContain('scrollbar-width: none;');
    expect(src).toContain('::-webkit-scrollbar');
    expect(src).toContain('overflow: clip;');
    expect(src).toContain('@media (prefers-reduced-motion: reduce)');
    expect(src).toContain('animation: none');
    expect(src).toContain('flex-wrap: wrap');
  });

  it('외부 JS·CSS 없이 자체 완결: script·원격 스타일시트·@import 가 없다', () => {
    expect(src).not.toContain('<script');
    expect(src).not.toContain('cdn.');
    expect(src).not.toContain('@import');
    expect(src).toContain('<style>');
  });

  it('BaseLayout 이 본문과 푸터 사이, 푸터 바로 위에 마퀴를 둔다', () => {
    expect(layout).toContain("import FamilyMarquee from '../components/FamilyMarquee.astro';");
    const marqueeAt = layout.indexOf('<FamilyMarquee />');
    const footerAt = layout.indexOf('<Footer />');
    expect(marqueeAt).toBeGreaterThan(-1);
    expect(footerAt).toBeGreaterThan(marqueeAt);
    expect(layout.slice(marqueeAt + '<FamilyMarquee />'.length, footerAt).trim()).toBe('');
  });

  it('푸터의 위쪽 여백은 마퀴가 대신 갖고, 푸터는 마퀴 바로 밑에 붙는다', () => {
    const footer = read('src/components/Footer.astro');
    expect(footer).toContain('<footer class="border-t border-line bg-surface">');
    expect(footer).not.toContain('<footer class="mt-12');
    expect(src).toContain('margin-top: 3rem;');
  });
});
