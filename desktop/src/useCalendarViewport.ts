import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { readLocal, writeLocal } from './workspace-state';

type TimedMode = 'day' | 'week';
type Mode = TimedMode | 'month';
type Positions = Partial<Record<TimedMode, number>>;
const key = 'journal.calendar.scroll-hours';
const bounded = (hour: number) => Math.max(0, Math.min(24, hour));

function readPositions(): Positions {
  const saved = readLocal<Positions | null>(key, null),
    result: Positions = {};
  for (const mode of ['day', 'week'] as const) {
    const value = saved?.[mode];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 24)
      result[mode] = value;
  }
  return result;
}

/** A helpful first position is a suggestion. Only deliberate scrolling or “Now” becomes a preference. */
export function useCalendarViewport(
  ref: RefObject<HTMLDivElement | null>,
  mode: Mode,
  hourHeight: number,
  rangeStart: string,
  initialHour: number,
) {
  const positions = useRef<Positions | null>(null);
  if (!positions.current) positions.current = readPositions();
  const current = useRef({ mode, hourHeight, initialHour });
  current.current = { mode, hourHeight, initialHour };
  const placement = useRef<{ mode: TimedMode; rangeStart: string; hour: number } | null>(null);
  const programmed = useRef<{ el: HTMLDivElement; top: number } | null>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null),
    dirty = useRef(false);
  const flush = useCallback(() => {
    if (pending.current !== null) clearTimeout(pending.current);
    pending.current = null;
    if (dirty.current) {
      writeLocal(key, positions.current);
      dirty.current = false;
    }
  }, []);
  const saveSoon = useCallback(() => {
    dirty.current = true;
    if (pending.current !== null) clearTimeout(pending.current);
    pending.current = setTimeout(flush, 200);
  }, [flush]);
  const position = useCallback((el: HTMLDivElement, hour: number, scale: number) => {
    el.scrollTop = hour * scale;
    // The browser may clamp or round this value. Its subsequent scroll event is not a user action.
    programmed.current = { el, top: el.scrollTop };
  }, []);
  useLayoutEffect(() => {
    if (mode === 'month' || !ref.current) return;
    const previous = placement.current;
    const hour =
      positions.current![mode] ??
      (previous?.mode === mode && previous.rangeStart === rangeStart
        ? previous.hour
        : current.current.initialHour);
    position(ref.current, hour, hourHeight);
    placement.current = { mode, rangeStart, hour };
  }, [mode, rangeStart, hourHeight, ref, position]);
  const onScroll = useCallback(() => {
    const { mode, hourHeight } = current.current,
      el = ref.current;
    if (mode === 'month' || !el || el.closest('[hidden],[inert]')) return;
    if (programmed.current?.el === el && Math.abs(el.scrollTop - programmed.current.top) < 0.5)
      return;
    programmed.current = null;
    const hour = bounded(el.scrollTop / hourHeight);
    if (positions.current![mode] !== hour) {
      positions.current![mode] = hour;
      saveSoon();
    }
  }, [ref, saveSoon]);
  const jumpToHour = useCallback(
    (hour: number, target?: TimedMode) => {
      const active = target ?? (current.current.mode === 'month' ? 'day' : current.current.mode);
      positions.current![active] = bounded(hour);
      if (current.current.mode === active && ref.current)
        position(ref.current, bounded(hour), current.current.hourHeight);
      saveSoon();
    },
    [ref, position, saveSoon],
  );
  useEffect(() => {
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [flush]);
  return { onScroll, jumpToHour };
}
