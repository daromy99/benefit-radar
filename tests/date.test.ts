import { describe, expect, it } from 'vitest';
import { addDays, addMonths, diffDays, isValidYmd, todayKST } from '../src/lib/date';

describe('date (KST)', () => {
  it('addMonths 는 없는 날을 말일로 맞춘다', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2027-12-15', 14)).toBe('2029-02-15');
    expect(addMonths('2027-01-31', 0)).toBe('2027-01-31');
  });
  it('todayKST 는 UTC 15시에 날짜가 바뀐다', () => {
    expect(todayKST(new Date('2026-11-27T14:59:59Z'))).toBe('2026-11-27');
    expect(todayKST(new Date('2026-11-27T15:00:00Z'))).toBe('2026-11-28');
    expect(todayKST(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01');
  });
  it('diffDays / addDays 는 월·연 경계를 넘어도 정확하다', () => {
    expect(diffDays('2026-12-31', '2027-01-01')).toBe(1);
    expect(diffDays('2026-03-01', '2026-02-28')).toBe(-1);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
  it('isValidYmd', () => {
    expect(isValidYmd('2026-02-29')).toBe(false);
    expect(isValidYmd('2028-02-29')).toBe(true);
    expect(isValidYmd('2026-13-01')).toBe(false);
  });
});
