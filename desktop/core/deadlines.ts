import { shiftDate } from './types';

// A YYYY-MM-DD deadline means inclusive of that local day (strictly before the next day's midnight).
// ISO timestamps retain the existing precise-time meaning. Never store a fake time for a date.
export const isDateDeadline = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);
export function deadlineBoundary(value: string): number {
  return Date.parse(isDateDeadline(value) ? `${shiftDate(value, 1)}T00:00:00` : value);
}
// Use the last eligible millisecond for date comparisons: an inclusive date deadline
// expires at 23:59:59.999 of that local day.
export function deadlineTime(value: string): number {
  return deadlineBoundary(value) - (isDateDeadline(value) ? 1 : 0);
}
export function isDeadlineOverdue(value: string | null | undefined, now: string): boolean {
  return !!value && Date.parse(now) > deadlineTime(value);
}
export function compareDeadlines(
  a: string | null | undefined,
  b: string | null | undefined,
): number {
  return a && b ? deadlineTime(a) - deadlineTime(b) : a ? -1 : b ? 1 : 0;
}
