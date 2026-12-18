import { describe, expect, it } from 'vitest';
import { isThinGrant, grantContentLength } from '../src/lib/thin';

describe('isThinGrant', () => {
  it('합계 200자 미만이면 얇은 페이지', () => {
    expect(isThinGrant({ summary3: ['가', '나', '다'], eligibility: [], documents: [] })).toBe(true);
  });
  it('합계 200자 이상이면 통과', () => {
    const long = '가'.repeat(100);
    const g = { summary3: [long], eligibility: [long], documents: [] };
    expect(grantContentLength(g)).toBe(200);
    expect(isThinGrant(g)).toBe(false);
  });
});
