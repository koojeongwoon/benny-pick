import type { Intake, PolicySource } from './policySources';
import { bokjiroUrl, governmentUrl, noticeUrl } from './policySources';

const stamp = (seconds: number) => new Date(seconds*1000).toISOString().replace(/[-:]/g, '').slice(0, 15)+'Z';

function escapeText(text: string) {
  return text.replaceAll('\\', '\\\\').replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replaceAll(';', '\\;').replaceAll(',', '\\,');
}

// Fold by UTF-8 octets without splitting a Korean character (RFC 5545).
function fold(line: string) {
  let length = 0, result = '';
  const encoder = new TextEncoder();
  for (const c of line) {
    const width = encoder.encode(c).length;
    if (length + width > 75) {
      result += '\r\n ';
      length = 1;
    }
    result += c;
    length += width;
  }
  return result;
}

export type CalendarPolicy = PolicySource & Intake & {title: string};

// Save the announced opening, never the feed's expiry or an inferred closing time.
// A date without a clock time becomes an all-day calendar note in the KST calendar.
export function applicationCalendar(p: CalendarPolicy, group = '', now = Date.now()/1000) {
  const url = noticeUrl(p) || bokjiroUrl(p) || governmentUrl(p);
  const start = p.startsAt;
  if (!url || p.status !== 'upcoming' || p.validUntil <= now || !start || !Number.isSafeInteger(start)
      || start > 253402214400 || start <= now || p.validUntil > start || /예정|잠정|미정|변동|추후/.test(p.period)) return;
  const local = stamp(start + 9*3600);
  const ymd = local.slice(0,8);
  const dates = p.period.matchAll(/(20\d{2})\s*[./년-]\s*(\d{1,2})\s*[./월-]\s*(\d{1,2})(?!\d)(?:일)?(?:\s+(\d{1,2}):(\d{2}))?/g);
  const match = [...dates].find(m => m[1]+m[2]!.padStart(2,'0')+m[3]!.padStart(2,'0') === ymd);
  if (!match) return;
  const clock = match[4] ? match[4].padStart(2,'0')+match[5] : '';
  if ((clock || '0000') !== local.slice(9,13)) return;
  const summary = '접수 시작 · ' + p.title + (group ? ' · '+group : '');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Benny Pick//Intake//KO', 'BEGIN:VEVENT',
    'UID:'+p.source+'-'+p.id+'-'+start+'@benny-pick.lynply.com', 'DTSTAMP:'+stamp(now),
    clock ? 'DTSTART:'+stamp(start) : 'DTSTART;VALUE=DATE:'+ymd,
    'SUMMARY:'+escapeText(summary),
    'DESCRIPTION:'+escapeText(p.period + ' (한국 시간) · 공고에서 대상과 일정을 다시 확인하세요.'),
    'URL:'+url, 'TRANSP:TRANSPARENT', 'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n')+'\r\n';
}

export function saveCalendar(p: CalendarPolicy, group = '') {
  const text = applicationCalendar(p, group);
  if (!text) return;
  const file = URL.createObjectURL(new Blob([text], { type: 'text/calendar;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = file;
  a.download = 'benny-'+p.source+'-'+p.id+'.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(file), 30000);
}
