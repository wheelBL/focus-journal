import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { CalendarTimeEntry, type CalendarEntryPresentation } from './CalendarEntry';
import { calendarEntryKey, entryTimes } from './calendar-time';
import type { CalendarEntry } from './calendar-layout';

const batch = 32;
const marker = (target: EventTarget | null) =>
  target instanceof window.Element
    ? (target.closest<HTMLElement>('.calendar-event.calendar-tiny')?.dataset.calendarKey ?? null)
    : null;

/** One stable readout, outside the time grid. The visual bars remain true to their duration. */
export function CalendarShortRecords({
  records,
  grid,
  hourHeight,
  presentation,
}: {
  records: CalendarEntry[];
  grid: RefObject<HTMLDivElement | null>;
  hourHeight: number;
  presentation: CalendarEntryPresentation;
}) {
  const [hovered, setHovered] = useState<string | null>(null),
    [focused, setFocused] = useState<string | null>(null),
    [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(batch),
    list = useRef<HTMLDivElement>(null),
    nextFocus = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (nextFocus.current === null) return;
    const target = list.current?.getElementsByClassName('calendar-compact-entry')[
      nextFocus.current
    ] as HTMLElement | undefined;
    nextFocus.current = null;
    target?.focus();
  }, [limit]);
  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    const over = (event: Event) => setHovered(marker(event.target));
    const out = (event: PointerEvent) => setHovered(marker(event.relatedTarget));
    const focus = (event: FocusEvent) => setFocused(marker(event.target));
    const blur = (event: FocusEvent) => setFocused(marker(event.relatedTarget));
    el.addEventListener('pointerover', over);
    el.addEventListener('pointerout', out);
    el.addEventListener('focusin', focus);
    el.addEventListener('focusout', blur);
    return () => {
      el.removeEventListener('pointerover', over);
      el.removeEventListener('pointerout', out);
      el.removeEventListener('focusin', focus);
      el.removeEventListener('focusout', blur);
    };
  }, [grid]);
  const active = hovered ?? focused,
    linked = active ? records.find(entry => calendarEntryKey(entry) === active) : null;
  const shown = linked ? [linked] : records.slice(0, 2);
  const more = limit < records.length,
    loadMore = (focus: boolean) => {
      if (focus) nextFocus.current = limit;
      setLimit(v => Math.min(records.length, v + batch));
    };
  return (
    <details
      className="calendar-compact-list"
      onToggle={event => {
        setOpen(event.currentTarget.open);
        if (!event.currentTarget.open) setLimit(batch);
      }}
    >
      <summary>
        <span className="calendar-compact-heading">短记录与提醒（{records.length}）</span>
        <span
          className="calendar-compact-preview"
          aria-live="polite"
          data-linked={!!linked || undefined}
        >
          {shown
            .map(entry => `${entryTimes(entry, 'short')} · ${presentation.titleFor(entry)}`)
            .join('　/　')}
        </span>
      </summary>
      {open && (
        <div
          ref={list}
          onScroll={event => {
            const el = event.currentTarget;
            if (more && el.scrollHeight - el.scrollTop - el.clientHeight < 32) loadMore(false);
          }}
        >
          {records.slice(0, limit).map(entry => {
            const key = calendarEntryKey(entry);
            return (
              <CalendarTimeEntry
                key={key}
                entry={entry}
                compact
                hourHeight={hourHeight}
                presentation={presentation}
                highlighted={active === key}
              />
            );
          })}
          {more && (
            <button type="button" className="calendar-more-records" onClick={() => loadMore(true)}>
              显示更多短记录（已显示 {limit} / {records.length}）
            </button>
          )}
        </div>
      )}
    </details>
  );
}
