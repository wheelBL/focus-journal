import { shiftDate } from '../core/types';
import { minuteInput, selectionRange } from './calendar-selection';
import { calendarTimeSpan } from './calendar-time';

const minute = 60_000;
export const regularCalendarTicks = Array.from({ length: 24 }, (_, hour) => ({
  minute: hour * 60,
  label: String(hour).padStart(2, '0') + ':00',
  full: String(hour).padStart(2, '0') + ':00',
}));
/** One scale for drawing, hit testing, keyboard navigation and the clock marker. */
export function calendarDayAxis(day: string) {
  const start = Date.parse(day + 'T00:00'),
    end = Date.parse(shiftDate(day, 1) + 'T00:00'),
    length = (end - start) / minute || 1440;
  const special = length !== 1440;
  let ticks = regularCalendarTicks;
  if (special) {
    ticks = [];
    const counts = new Map<string, number>();
    for (let i = 0; i < length; i += 15) {
      const d = new Date(start + i * minute);
      if (
        i &&
        d.getMinutes() !== 0 &&
        d.getTimezoneOffset() === new Date(d.getTime() - 15 * minute).getTimezoneOffset()
      )
        continue;
      const text =
        String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      ticks.push({ minute: i, label: text, full: calendarTimeSpan(d.toISOString(), null) });
      counts.set(text, (counts.get(text) ?? 0) + 1);
    }
    const seen = new Set<string>();
    for (const tick of ticks)
      if ((counts.get(tick.label) ?? 0) > 1) {
        const text = tick.label;
        tick.label += seen.has(text) ? ' ②' : ' ①';
        seen.add(text);
      }
  }
  return { day, start, length, special, ticks };
}
export type CalendarDayAxis = ReturnType<typeof calendarDayAxis>;
export function axisTime(axis: CalendarDayAxis, elapsed: number) {
  return axis.special
    ? new Date(axis.start + elapsed * minute).toISOString()
    : minuteInput(axis.day, elapsed);
}
export function axisLabel(axis: CalendarDayAxis, time: string) {
  return axis.special ? calendarTimeSpan(time, null) : time.slice(11);
}
export function axisRange(axis: CalendarDayAxis, anchor: number, edge: number) {
  if (!axis.special) return selectionRange(axis.day, anchor, edge);
  const from = Math.min(anchor, edge),
    to = Math.min(axis.length, Math.max(anchor, edge) + (anchor === edge ? 15 : 0));
  return { from, to, start: axisTime(axis, from), end: axisTime(axis, to) };
}
