import { localDate, shiftDate } from '../core/types';

// Round to the nearest grid line: fractional layout pixels must not turn 08:00 into 07:45.
export function slotMinute(y: number, height: number, length = 1440, includeEnd = false) {
  return Math.max(
    0,
    Math.min(
      length - (includeEnd ? 0 : 15),
      Math.round(((y / Math.max(height, 1)) * length) / 15) * 15,
    ),
  );
}
export function minuteInput(day: string, minute: number) {
  if (minute >= 1440) return `${shiftDate(day, 1)}T00:00`;
  return `${day}T${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}
export function selectionRange(day: string, anchor: number, edge: number) {
  const from = Math.min(anchor, edge),
    to = Math.min(1440, Math.max(anchor, edge) + (anchor === edge ? 15 : 0));
  return { from, to, start: minuteInput(day, from), end: minuteInput(day, to) };
}

function localMinute(d: Date) {
  return `${localDate(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Toolbar defaults are instants. Rounding wall-clock fields in a repeated hour can move time back an hour. */
export function defaultCalendarInstants(day: string, now: string, intent: 'reminder' | 'effort') {
  const minute = 60_000,
    current = Math.floor(Date.parse(now) / minute) * minute;
  const start =
    day !== localDate(now)
      ? Date.parse(`${day}T09:00`)
      : intent === 'effort'
        ? current - 30 * minute
        : current + (15 - (new Date(current).getMinutes() % 15)) * minute;
  return { start: new Date(start).toISOString(), end: new Date(start + 30 * minute).toISOString() };
}
/** Local labels are useful for display only. Never reparse these as the user's chosen instants. */
export function defaultCalendarRange(day: string, now: string, intent: 'reminder' | 'effort') {
  const { start, end } = defaultCalendarInstants(day, now, intent);
  return { start: localMinute(new Date(start)), end: localMinute(new Date(end)) };
}

/** datetime-local has no offset. Find both occurrences on a fall-back day, including half-hour changes. */
export function calendarInputTime(raw: string, previous?: string | null) {
  const parsed = Date.parse(raw),
    exact = /(?:Z|[+-]\d\d:\d\d)$/i.test(raw);
  if (!Number.isFinite(parsed)) return { local: raw, iso: null, choices: [] as string[] };
  const base = new Date(parsed),
    local = exact ? localMinute(base) : raw;
  const offset = base.getTimezoneOffset(),
    day = 86_400_000;
  const offsets = new Set([
    offset,
    new Date(parsed - day).getTimezoneOffset(),
    new Date(parsed + day).getTimezoneOffset(),
  ]);
  const choices = [...offsets]
    .map(o => new Date(parsed + (o - offset) * 60_000))
    .filter(d => localMinute(d) === local)
    .sort((a, b) => a.getTime() - b.getTime())
    .map(d => d.toISOString());
  const priorOffset = previous ? new Date(previous).getTimezoneOffset() : undefined;
  const iso = exact
    ? base.toISOString()
    : (choices.find(s => new Date(s).getTimezoneOffset() === priorOffset) ?? choices[0] ?? null);
  return { local, iso, choices };
}
export function calendarOffsetLabel(iso: string) {
  const minutes = -new Date(iso).getTimezoneOffset(),
    abs = Math.abs(minutes);
  return `UTC${minutes < 0 ? '-' : '+'}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
}
