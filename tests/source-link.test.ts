import { describe, expect, it } from 'vitest';
import { gov24DetailUrl, isGov24MainUrl, officialSourceUrl } from '../src/lib/source-link';

const DTL = 'https://www.gov.kr/portal/rcvfvrSvc/dtlEx/490000000280';
const g = (over: Record<string, string | null>) => ({ source: 'gov24', sourceId: '490000000280', sourceUrl: '', applyUrl: null, ...over });

describe('officialSourceUrl', () => {
  it('gov24 portal main → dtlEx', () => {
    expect(officialSourceUrl(g({ sourceUrl: 'https://www.gov.kr/portal/main' }))).toBe(DTL);
    expect(officialSourceUrl(g({ sourceUrl: 'https://www.gov.kr/portal/main/' }))).toBe(DTL);
    expect(officialSourceUrl(g({ sourceUrl: 'https://www.gov.kr/portal/main?a=1' }))).toBe(DTL);
  });
  it('gov24 빈 값 → dtlEx', () => {
    expect(officialSourceUrl(g({ sourceUrl: '' }))).toBe(DTL);
    expect(officialSourceUrl(g({ sourceUrl: null }))).toBe(DTL);
  });
  it('정상 상세 URL 은 유지', () => {
    const url = 'https://www.gov.kr/portal/rcvfvrSvc/dtlEx/111';
    expect(officialSourceUrl(g({ sourceUrl: url }))).toBe(url);
  });
  it('다른 source 는 그대로', () => {
    expect(officialSourceUrl({ source: 'bizinfo', sourceId: 'b1', sourceUrl: 'https://www.gov.kr/portal/main' })).toBe('https://www.gov.kr/portal/main');
    expect(officialSourceUrl({ source: 'bizinfo', sourceId: 'b1', sourceUrl: 'https://www.bizinfo.go.kr/x' })).toBe('https://www.bizinfo.go.kr/x');
  });
  it('수집기 폴백 헬퍼', () => {
    expect(isGov24MainUrl(undefined)).toBe(true);
    expect(isGov24MainUrl('https://www.gov.kr/portal/main')).toBe(true);
    expect(isGov24MainUrl('https://www.gov.kr/portal/rcvfvrSvc/dtlEx/1')).toBe(false);
    expect(gov24DetailUrl('a b')).toBe('https://www.gov.kr/portal/rcvfvrSvc/dtlEx/a%20b');
  });
});
