import { describe, expect, it } from 'vitest';
import { checkDropGuard, isOfficialUrl, sanitizeUrl, assertNoSampleInProduction, SampleInProductionError } from '../scripts/lib/guards';
import { checkGrounding, extractNumbers } from '../scripts/ai/grounding';
import { markMissed, stableStringify } from '../scripts/lib/store';
import type { Grant } from '../src/lib/schema';

describe('drop guard', () => {
  it('30% 초과 감소만 실패', () => {
    expect(checkDropGuard(100, 70).ok).toBe(true);
    expect(checkDropGuard(100, 69).ok).toBe(false);
    expect(checkDropGuard(100, 120).ok).toBe(true);
  });
  it('표본이 작거나 비어 있으면 통과', () => {
    expect(checkDropGuard(5, 0).ok).toBe(true);
    expect(checkDropGuard(0, 0).ok).toBe(true);
  });
});

describe('URL 화이트리스트', () => {
  it('공식 도메인 https 만 통과', () => {
    expect(isOfficialUrl('https://www.bizinfo.go.kr/a')).toBe(true);
    expect(isOfficialUrl('https://www.k-startup.go.kr/')).toBe(true);
    expect(isOfficialUrl('https://www.smartchoice.or.kr/')).toBe(true);
    expect(isOfficialUrl('http://www.bizinfo.go.kr/a')).toBe(false);
  });
  it('유사 도메인·자격증명·잘못된 값 차단', () => {
    expect(isOfficialUrl('https://go.kr.evil.com/')).toBe(false);
    expect(isOfficialUrl('https://evilgo.kr/')).toBe(false);
    expect(isOfficialUrl('https://www.bizinfo.go.kr@evil.com/')).toBe(false);
    expect(isOfficialUrl('https://user:pw@www.gov.go.kr/')).toBe(false);
    expect(isOfficialUrl('javascript:alert(1)')).toBe(false);
    expect(isOfficialUrl(null)).toBe(false);
  });
  it('example.com 은 샘플에서만 허용', () => {
    expect(isOfficialUrl('https://www.example.com/sample/1')).toBe(false);
    expect(isOfficialUrl('https://www.example.com/sample/1', { isSample: true })).toBe(true);
    expect(sanitizeUrl('https://www.example.com/x')).toBeNull();
  });
});

describe('샘플-프로덕션 가드', () => {
  it('production + 샘플이면 throw, 그 외 통과', () => {
    const g = [{ isSample: false }, { isSample: true }];
    expect(() => assertNoSampleInProduction(g, 'production')).toThrow(SampleInProductionError);
    expect(() => assertNoSampleInProduction(g, 'development')).not.toThrow();
    expect(() => assertNoSampleInProduction(g, undefined)).not.toThrow();
    expect(() => assertNoSampleInProduction([{ isSample: false }], 'production')).not.toThrow();
  });
});

describe('grounding', () => {
  const out = (a: string) => ({ summary3: [a, 'b', 'c'], eligibility: [], exclusions: [], documents: [], howToApply: [], faq: [] });
  it('원문에 있는 숫자(콤마·0 패딩 차이 포함)는 통과', () => {
    expect(extractNumbers('3,000만원 03월')).toEqual(['3000', '3']);
    expect(checkGrounding(out('최대 3000만원, 3월'), '지원 최대 3,000만원, 2026.03.01').grounded).toBe(true);
  });
  it('원문에 없는 숫자는 실패', () => {
    const r = checkGrounding(out('최대 500만원'), '지원 최대 300만원');
    expect(r.grounded).toBe(false);
    expect(r.ungrounded).toEqual(['500']);
  });
});

describe('store', () => {
  it('stableStringify: 키 정렬 + 끝 개행', () => {
    expect(stableStringify({ b: 1, a: { d: 1, c: 2 } })).toBe('{\n  "a": {\n    "c": 2,\n    "d": 1\n  },\n  "b": 1\n}\n');
  });
  it('markMissed: 3회째에 removed', () => {
    let g = { missCount: 0, lifecycle: 'active' } as Grant;
    g = markMissed(g);
    g = markMissed(g);
    expect(g.lifecycle).toBe('active');
    g = markMissed(g);
    expect(g).toMatchObject({ missCount: 3, lifecycle: 'removed' });
  });
});
