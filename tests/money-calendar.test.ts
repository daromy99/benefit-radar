import { describe, expect, it } from 'vitest';
import { buildIcs, escapeText, eventsFor, foldLine, googleCalendarUrl } from '../src/lib/money/calendar';
import { LEAK_KINDS } from '../src/lib/money/types';
import { NOW, money } from './money-helpers';

/** 접힌 줄을 펴서 VEVENT 별 속성으로 읽는다 (VALARM 안쪽은 제외). */
function parseEvents(ics: string): Array<Record<string, string>> {
  const body = ics.replace(/\r\n /g, '').replace(/BEGIN:VALARM[\s\S]*?END:VALARM\r\n/g, '');
  return body
    .split('BEGIN:VEVENT\r\n')
    .slice(1)
    .map((block) =>
      Object.fromEntries(
        block
          .split('END:VEVENT')[0]!
          .trim()
          .split('\r\n')
          .map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1)]),
      ),
    );
}

const dates = (endDate: string) => eventsFor(money({ endDate })).map((e) => e.date);

describe('항목마다 독립 일정 3개', () => {
  it('D-7 · D-1 · 당일', () => {
    expect(eventsFor(money()).map((e) => [e.stage.tag, e.stage.label, e.date])).toEqual([
      ['D-7', '사전 확인', '2027-03-13'],
      ['D-1', '최종 결정', '2027-03-19'],
      ['당일', '만료 확인', '2027-03-20'],
    ]);
  });
  it('월·연도·윤년 경계', () => {
    expect(dates('2027-03-01')).toEqual(['2027-02-22', '2027-02-28', '2027-03-01']);
    expect(dates('2028-03-01')).toEqual(['2028-02-23', '2028-02-29', '2028-03-01']);
    expect(dates('2027-01-01')).toEqual(['2026-12-25', '2026-12-31', '2027-01-01']);
    expect(dates('2027-01-05')).toEqual(['2026-12-29', '2027-01-04', '2027-01-05']);
  });
});

describe('.ics', () => {
  it('항목 2개면 VEVENT 6개, UID 는 모두 다르다', () => {
    const events = parseEvents(buildIcs([money(), money({ id: 'def456' })], NOW));
    expect(events).toHaveLength(6);
    expect(new Set(events.map((e) => e.UID)).size).toBe(6);
  });
  it('종일 일정이고 DTEND 는 다음 날이다 (12월 31일 → 1월 1일)', () => {
    const last = parseEvents(buildIcs([money({ endDate: '2027-12-31' })], NOW))[2]!;
    expect(last['DTSTART;VALUE=DATE']).toBe('20271231');
    expect(last['DTEND;VALUE=DATE']).toBe('20280101');
  });
  it('필수 속성과 CRLF 줄바꿈을 지킨다', () => {
    const ics = buildIcs([money()], NOW);
    expect(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:')).toBe(true);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
    expect(parseEvents(ics)[0]!.DTSTAMP).toBe('20270101T030000Z');
  });
  it('보조 알림(VALARM)도 일정마다 하나씩 넣는다', () => {
    expect(buildIcs([money()], NOW).match(/TRIGGER:PT9H/g)).toHaveLength(3);
  });
  it('특수문자를 이스케이프한다', () => {
    expect(escapeText('a,b;c\\d\r\ne\nf\u0007')).toBe('a\\,b\\;c\\\\d\\ne\\nf');
    const summary = parseEvents(buildIcs([money({ name: '인터넷;TV, 결합\\특가' })], NOW))[0]!.SUMMARY;
    expect(summary).toBe('[D-7 사전 확인] 인터넷\\;TV\\, 결합\\\\특가 · 알뜰폰 할인 종료');
  });
  it('이름에 줄바꿈을 넣어도 새 속성이 끼어들지 못한다', () => {
    const ics = buildIcs([money({ name: 'x\r\nEND:VEVENT\r\nATTENDEE:evil' })], NOW);
    expect(ics).not.toMatch(/^ATTENDEE/m);
    expect(parseEvents(ics)).toHaveLength(3);
  });
  it('모든 줄이 75옥텟 이하이고, 펴면 원래 글자가 그대로다', () => {
    const name = '아주긴서비스이름😀'.repeat(6);
    const ics = buildIcs([money({ name })], NOW);
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(parseEvents(ics)[0]!.SUMMARY).toContain(name);
    expect(foldLine('a'.repeat(75))).not.toContain('\r\n');
  });
  it('수정하면 UID 는 같고 SEQUENCE 가 커진다', () => {
    const before = parseEvents(buildIcs([money()], NOW))[0]!;
    const after = parseEvents(buildIcs([money({ endDate: '2027-04-01', updatedAt: '2027-01-02T03:00:00.000Z' })], NOW))[0]!;
    expect(after.UID).toBe(before.UID);
    expect(Number(after.SEQUENCE)).toBeGreaterThan(Number(before.SEQUENCE));
  });
});

describe('Google 캘린더 URL', () => {
  it('일정 하나의 제목·날짜·시간대를 채운다', () => {
    const url = new URL(googleCalendarUrl(eventsFor(money({ endDate: '2027-01-01' }))[1]!));
    expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(url.searchParams.get('action')).toBe('TEMPLATE');
    expect(url.searchParams.get('dates')).toBe('20261231/20270101');
    expect(url.searchParams.get('text')).toBe('[D-1 최종 결정] 알뜰폰 7GB · 알뜰폰 할인 종료');
    expect(url.searchParams.get('ctz')).toBe('Asia/Seoul');
  });
  it('이름에 &, #, = 가 있어도 다른 파라미터를 바꾸지 못한다', () => {
    const name = 'A&dates=19990101/19990102#x+y 100%';
    const url = new URL(googleCalendarUrl(eventsFor(money({ name }))[2]!));
    expect(url.searchParams.getAll('dates')).toEqual(['20270320/20270321']);
    expect(url.searchParams.get('text')).toContain(name);
    expect(url.hash).toBe('');
  });
});

describe('캘린더로 나가는 내용', () => {
  it.each(LEAK_KINDS)('%s: 금액과 메모는 .ics 와 Google URL 어디에도 없다', (kind) => {
    const item = money({ kind, memo: '비밀메모', currentFee: 12_345, afterFee: 67_890 });
    const out = [buildIcs([item], NOW), ...eventsFor(item).map(googleCalendarUrl)].map(decodeURIComponent).join('\n');
    for (const secret of ['비밀메모', '12345', '12,345', '67890', '67,890']) expect(out).not.toContain(secret);
  });
});
