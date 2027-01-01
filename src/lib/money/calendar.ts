// 캘린더 내보내기: 항목마다 독립 일정 3개(D-7 · D-1 · 당일).
//
// 알림(VALARM)은 캘린더 앱마다 무시되는 경우가 있어 보조로만 넣고, 일정 자체를 세 날짜에 나눠 만든다.
// 캘린더는 외부 서비스와 동기화될 수 있으므로 금액과 메모는 일정에 넣지 않는다.
import { addDays } from '../date';
import { TEMPLATES } from './templates';
import type { MoneyItem } from './types';

export const STAGES = [
  { key: 'd7', offset: -7, tag: 'D-7', label: '사전 확인' },
  { key: 'd1', offset: -1, tag: 'D-1', label: '최종 결정' },
  { key: 'd0', offset: 0, tag: '당일', label: '만료 확인' },
] as const;

export type Stage = (typeof STAGES)[number];

export interface CalendarEvent {
  stage: Stage;
  /** YYYY-MM-DD (종일 일정) */
  date: string;
  title: string;
  description: string;
}

export function eventsFor(item: MoneyItem): CalendarEvent[] {
  const t = TEMPLATES[item.kind];
  const action: Record<Stage['key'], string> = {
    d7: t.prepare,
    d1: t.decide,
    d0: '오늘 종료됩니다. 바뀐 요금이나 결제 여부를 확인하세요.',
  };
  return STAGES.map((stage) => ({
    stage,
    date: addDays(item.endDate, stage.offset),
    title: `[${stage.tag} ${stage.label}] ${item.name} · ${t.label}`,
    description: `${action[stage.key]}\n${t.dateLabel}: ${item.endDate}`,
  }));
}

const compact = (ymd: string) => ymd.replaceAll('-', '');

// ---------- .ics (RFC 5545) ----------

/** TEXT 값 이스케이프: 역슬래시 · 세미콜론 · 쉼표 · 줄바꿈. 그 밖의 제어문자는 버린다. */
export function escapeText(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/[\u0000-\u001f\u007f]/g, '');
}

/** 한 줄은 75옥텟까지. 한글이 중간에 잘리지 않게 글자 단위로 접는다. */
export function foldLine(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = '';
  let size = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (size + n > 75) {
      out.push(cur);
      cur = ' ';
      size = 1;
    }
    cur += ch;
    size += n;
  }
  out.push(cur);
  return out.join('\r\n');
}

function utcStamp(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, '');
}

/** 수정할수록 커지는 값. 같은 UID 를 다시 가져오면 캘린더 앱이 옛 일정을 새 내용으로 바꿀 수 있다. */
function sequence(item: MoneyItem): number {
  return Math.max(0, Math.floor((Date.parse(item.updatedAt) - Date.parse(item.createdAt)) / 1000));
}

export function buildIcs(items: readonly MoneyItem[], nowIso: string): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//money-leak-calendar//KO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText('새는돈 캘린더')}`,
  ];
  for (const item of items) {
    for (const ev of eventsFor(item)) {
      lines.push(
        'BEGIN:VEVENT',
        `UID:${item.id}-${ev.stage.key}@mybenefitradar.com`,
        `DTSTAMP:${utcStamp(nowIso)}`,
        `LAST-MODIFIED:${utcStamp(item.updatedAt)}`,
        `SEQUENCE:${sequence(item)}`,
        `DTSTART;VALUE=DATE:${compact(ev.date)}`,
        `DTEND;VALUE=DATE:${compact(addDays(ev.date, 1))}`,
        `SUMMARY:${escapeText(ev.title)}`,
        `DESCRIPTION:${escapeText(ev.description)}`,
        'TRANSP:TRANSPARENT',
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${escapeText(ev.title)}`,
        'TRIGGER:PT9H', // 종일 일정 시작(0시)에서 9시간 뒤 = 그날 오전 9시
        'END:VALARM',
        'END:VEVENT',
      );
    }
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

// ---------- Google 캘린더 ----------

/** 일정 하나를 미리 채운 Google 캘린더 등록 화면 주소. 이용자가 누를 때만 열린다. */
export function googleCalendarUrl(ev: CalendarEvent): string {
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: ev.title,
    dates: `${compact(ev.date)}/${compact(addDays(ev.date, 1))}`,
    details: ev.description,
    ctz: 'Asia/Seoul',
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}
