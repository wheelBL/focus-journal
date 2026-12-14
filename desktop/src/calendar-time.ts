import { localDate } from '../core/types';
import type { CalendarEntry } from './calendar-layout';
import { calendarOffsetLabel } from './calendar-selection';

export function calendarEntryKey(entry: CalendarEntry) {
  return (
    entry.kind +
    '|' +
    (entry.kind === 'effort'
      ? entry.session.id + '|' + entry.index
      : entry.task.id + '|' + entry.at)
  );
}
const clockLabel = (time: Date) =>
  String(time.getHours()).padStart(2, '0') + ':' + String(time.getMinutes()).padStart(2, '0');
function repeatedHour(d: Date) {
  const at = d.getTime(),
    offset = d.getTimezoneOffset();
  return [-86_400_000, 86_400_000].some(shift => {
    const other = new Date(at + shift).getTimezoneOffset();
    return (
      other !== offset && new Date(at + (other - offset) * 60_000).getTimezoneOffset() === other
    );
  });
}
type DateStyle = 'time' | 'short' | 'full';
/** A segment occupies both date columns at midnight, but still describes a single real interval. */
export function calendarTimeSpan(start: string, end: string | null, style: DateStyle = 'time') {
  const from = new Date(start),
    to = end ? new Date(end) : null,
    day = localDate(from),
    last = to ? localDate(to) : day,
    crosses = day !== last;
  if (!Number.isFinite(from.getTime()) || (to && !Number.isFinite(to.getTime())))
    return '时间未指定';
  const datePart = (value: string) =>
    style === 'full' || day.slice(0, 4) !== last.slice(0, 4) ? value : value.slice(5);
  const different = !!to && from.getTimezoneOffset() !== to.getTimezoneOffset();
  const time = (d: Date) =>
    clockLabel(d) +
    (different || repeatedHour(d) ? ' (' + calendarOffsetLabel(d.toISOString()) + ')' : '');
  return (
    (style !== 'time' || crosses ? datePart(day) + ' ' : '') +
    time(from) +
    (to ? '–' + (crosses ? datePart(last) + ' ' : '') + time(to) : '')
  );
}
export function entryTimes(entry: CalendarEntry, style: DateStyle = 'time') {
  if (entry.kind === 'effort') {
    const seg = entry.session.segments[entry.index];
    return calendarTimeSpan(seg.start, seg.end, style);
  }
  return calendarTimeSpan(
    entry.at,
    entry.kind === 'plan'
      ? entry.end
      : entry.kind === 'event'
        ? (entry.task.eventEnd ?? null)
        : null,
    style,
  );
}
