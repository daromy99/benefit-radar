import { describe, expect, it } from 'vitest';
import { addDays, diffDays, formatDotted, isValidYmd, todayKST } from '../src/lib/date';
import { getStatus, getStatusView } from '../src/lib/status';

const T = '2026-11-28';
const fixed = (startDate: string | null, endDate: string | null) => ({ kind: 'fixed' as const, startDate, endDate });

describe('date (KST)', () => {
  it('UTC 15:00 이후는 KST 다음 날', () => {
    expect(todayKST(new Date('2026-11-27T14:59:59Z'))).toBe('2026-11-27');
    expect(todayKST(new Date('2026-11-27T15:00:00Z'))).toBe('2026-11-28');
    expect(todayKST(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01-01');
  });
  it('diffDays / addDays 는 월·연 경계를 넘어도 정확', () => {
    expect(diffDays('2026-11-28', '2026-12-05')).toBe(7);
    expect(diffDays('2026-12-31', '2027-01-01')).toBe(1);
    expect(diffDays('2026-03-01', '2026-02-28')).toBe(-1);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
  it('isValidYmd', () => {
    expect(isValidYmd('2026-02-29')).toBe(false);
    expect(isValidYmd('2028-02-29')).toBe(true);
    expect(isValidYmd('2026-13-01')).toBe(false);
  });
  it('formatDotted', () => expect(formatDotted('2026-11-28')).toBe('2026.11.28'));
});

describe('getStatus', () => {
  it('D-0 (오늘 마감)은 마감임박이며 "오늘 마감"', () => {
    expect(getStatus(fixed('2026-11-01', T), T)).toBe('closing');
    expect(getStatusView(fixed('2026-11-01', T), T).text).toBe('오늘 마감');
    expect(getStatusView(fixed('2026-11-01', T), T).dDay).toBe('D-Day');
  });
  it('D-7 은 임박(포함), D-8 은 접수중', () => {
    expect(getStatus(fixed(null, addDays(T, 7)), T)).toBe('closing');
    expect(getStatus(fixed(null, addDays(T, 8)), T)).toBe('open');
    expect(getStatusView(fixed(null, addDays(T, 8)), T).text).toBe('접수중 D-8');
  });
  it('어제 마감은 closed', () => {
    expect(getStatus(fixed('2026-10-01', addDays(T, -1)), T)).toBe('closed');
    expect(getStatusView(fixed('2026-10-01', addDays(T, -1)), T).text).toBe('마감됨');
  });
  it('시작 전은 upcoming, 시작일 당일은 open', () => {
    expect(getStatus(fixed(addDays(T, 1), addDays(T, 30)), T)).toBe('upcoming');
    expect(getStatus(fixed(T, addDays(T, 30)), T)).toBe('open');
  });
  it('상시·예산·미정', () => {
    const p = { startDate: null, endDate: null };
    expect(getStatus({ kind: 'always', ...p }, T)).toBe('always');
    expect(getStatus({ kind: 'budget', ...p }, T)).toBe('budget');
    expect(getStatus({ kind: 'unknown', ...p }, T)).toBe('unknown');
    expect(getStatus(fixed(null, null), T)).toBe('unknown');
  });
});

describe('신청 불필요 배지', () => {
  const always = { kind: 'always' as const, startDate: null, endDate: null };
  it('상시 + noApply 는 배지에 "신청 불필요"가 함께 보인다', () => {
    expect(getStatusView({ ...always, noApply: true }, T)).toMatchObject({ status: 'always', text: '상시 · 신청 불필요', noApply: true });
    expect(getStatusView(always, T)).toMatchObject({ text: '상시', noApply: false });
  });
  it('상태(필터·정렬)는 일반 상시와 동일하다', () => {
    expect(getStatus({ ...always, noApply: true }, T)).toBe('always');
  });
  it('접수중 D-Day 문구는 바꾸지 않는다', () => {
    expect(getStatusView({ ...fixed('2026-11-01', '2026-12-10'), noApply: true }, T).text).toBe('접수중 D-12');
  });
});
