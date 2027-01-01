import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { OTHER_SERVICES, OTHER_SERVICES_TITLE } from '../src/lib/other-services';

const PUBLIC_DIR = join(process.cwd(), 'public');

/** WCAG 대비 계산 — 브랜드 글자색이 흰 배경/틴트 위에서 읽히는지(4.5:1 이상) 확인한다. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('other-services 데이터', () => {
  it('4개 서비스가 https 주소와 겹치지 않는 id 를 가진다', () => {
    expect(OTHER_SERVICES_TITLE).toBe('도도넥스트의 다른 서비스');
    expect(OTHER_SERVICES).toHaveLength(4);
    expect(new Set(OTHER_SERVICES.map((s) => s.id)).size).toBe(4);
    expect(new Set(OTHER_SERVICES.map((s) => s.href)).size).toBe(4);
    for (const s of OTHER_SERVICES) {
      expect(new URL(s.href).protocol).toBe('https:');
      expect(s.description.trim().length).toBeGreaterThan(10);
    }
  });

  it('서비스마다 실제 브랜드 로고 파일이 public/images/services/ 에 있다', () => {
    expect(new Set(OTHER_SERVICES.map((s) => s.logo)).size).toBe(4);
    for (const s of OTHER_SERVICES) {
      expect(s.logo).toMatch(/^\/images\/services\/[a-z0-9-]+\.(svg|png)$/);
      const file = join(PUBLIC_DIR, s.logo);
      expect(existsSync(file)).toBe(true);
      expect(statSync(file).size).toBeGreaterThan(200);
      const buf = readFileSync(file);
      if (s.logo.endsWith('.svg')) {
        const txt = buf.toString('utf8');
        expect(txt).toContain('<svg');
        expect(txt).toContain('</svg>');
        expect(txt).toContain('viewBox');
      } else {
        // PNG 시그니처
        expect(buf.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      }
    }
  });

  it('카드마다 서로 다른 브랜드 색을 쓰고 글자 대비가 4.5:1 이상이다', () => {
    for (const s of OTHER_SERVICES) {
      for (const c of [s.brand.accent, s.brand.ink, s.brand.soft]) {
        expect(c).toMatch(/^#[0-9a-f]{6}$/);
      }
      expect(contrast(s.brand.ink, '#ffffff')).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s.brand.ink, s.brand.soft)).toBeGreaterThanOrEqual(4.5);
      // 틴트는 아주 옅은 배경이어야 한다(흰색과 대비 1.5 미만)
      expect(contrast(s.brand.soft, '#ffffff')).toBeLessThan(1.5);
    }
    expect(new Set(OTHER_SERVICES.map((s) => s.brand.accent)).size).toBe(4);
    expect(new Set(OTHER_SERVICES.map((s) => s.brand.soft)).size).toBe(4);
  });
});
