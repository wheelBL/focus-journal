import { calendarSessionIdentity } from './calendar-colors';
import { minuteText } from './ui';
import { localDate } from '../core/types';
import { createPortal } from 'react-dom';
import React, { memo, useState, useId, useRef } from 'react';
import type { CalendarEntry } from './calendar-layout';
import { calendarEntryKey, entryTimes } from './calendar-time';
import type { useCalendarActions } from './CalendarActions';

export type CalendarEntryActions = ReturnType<typeof useCalendarActions>['entries'];
export type CalendarEntryPresentation = {
  colorStyle: (id: string | null) => React.CSSProperties;
  titleFor: (entry: CalendarEntry) => string;
  actions: CalendarEntryActions;
  openItem: (id: string) => void;
  openPlan?: (id: string, date: string) => void;
};
export function entryType(entry: CalendarEntry) {
  return entry.kind === 'effort'
    ? entry.session.manual
      ? '补记投入'
      : '计时投入'
    : entry.kind === 'reminder'
      ? '提醒'
      : entry.kind === 'plan'
        ? '安排时间'
        : '事件';
}
// Stable presentation and immutable historical entries keep ticking timers from repainting weeks of history.
export const CalendarTimeEntry = memo(function CalendarTimeEntry({
  entry,
  hourHeight,
  presentation,
  compact = false,
  highlighted = false,
}: {
  entry: CalendarEntry;
  hourHeight: number;
  presentation: CalendarEntryPresentation;
  compact?: boolean;
  highlighted?: boolean;
}) {
  const [hovered, setHovered] = useState(false),
    [focused, setFocused] = useState(false),
    readoutId = useId(),
    button = useRef<HTMLButtonElement>(null);
  const { actions, colorStyle, titleFor, openItem, openPlan } = presentation,
    isEffort = entry.kind === 'effort';
  const id = isEffort ? entry.session.id : entry.task.id,
    itemId = isEffort ? entry.session.taskId : entry.task.id;
  const title = titleFor(entry),
    time = entryTimes(entry, compact ? 'short' : 'time'),
    height = (entry.height * hourHeight) / 48,
    tiny = height < 18,
    type = entryType(entry);
  const classes = `calendar-item-color ${compact ? 'calendar-compact-entry' : 'calendar-event'} ${!compact && tiny ? 'calendar-tiny' : ''} ${entry.kind === 'reminder' ? 'calendar-reminder' : ''} ${entry.kind === 'event' ? 'calendar-scheduled-event' : entry.kind === 'plan' ? 'calendar-plan' : ''} ${isEffort && entry.session.manual ? 'manual' : ''} ${itemId === null && !(isEffort && entry.session.handEntryId) ? 'unassigned' : ''}`;
  const geometry = compact
    ? {}
    : {
        top: (entry.top * hourHeight) / 48,
        height: Math.max(entry.kind === 'reminder' ? 2 : 1, height),
        left: `calc(${(entry.lane / entry.lanes) * 100}% + 3px)`,
        width: `calc(${100 / entry.lanes}% - 6px)`,
        right: 'auto',
      };
  const readout = !compact && tiny && (hovered || focused);
  const bounds = readout ? button.current?.getBoundingClientRect() : null;
  return (
    <>
      <button
        ref={button}
        className={classes}
        style={{
          ...colorStyle(isEffort ? calendarSessionIdentity(entry.session) : itemId),
          ...geometry,
        }}
        data-session-id={isEffort ? id : undefined}
        data-hand-entry-id={isEffort ? entry.session.handEntryId : undefined}
        data-item-id={itemId ?? undefined}
        data-calendar-kind={entry.kind}
        data-calendar-key={calendarEntryKey(entry)}
        data-highlighted={highlighted || undefined}
        aria-describedby={!compact && tiny && readout ? readoutId : undefined}
        onPointerEnter={() => setHovered(true)}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        {...(entry.kind === 'plan' ? {} : actions.entryProps(entry.kind, id))}
        title={`${type} · ${title} · ${time}${entry.kind === 'plan' ? '' : ' · 右键操作'}`}
        aria-label={`${title}，${type} ${time}`}
        onClick={() =>
          isEffort
            ? actions.showRecord(id)
            : entry.kind === 'plan' && openPlan
              ? openPlan(id, localDate(entry.at))
              : openItem(id)
        }
      >
        <strong>
          {entry.kind === 'event' ? '○ ' : ''}
          {title}
        </strong>
        {compact || height > 35 ? (
          <span>
            {compact ? type + ' · ' : ''}
            {time}
          </span>
        ) : (
          !tiny && <span className="calendar-inline-time">{time}</span>
        )}
      </button>
      {!compact &&
        tiny &&
        readout &&
        bounds &&
        createPortal(
          <span
            id={readoutId}
            role="tooltip"
            style={{
              position: 'fixed',
              left: Math.max(8, Math.min(bounds.left, window.innerWidth - 320)),
              top: Math.max(8, bounds.top - 50),
              maxWidth: 320,
              zIndex: 2000,
              pointerEvents: 'none',
              padding: '6px 10px',
              borderRadius: 6,
              color: 'var(--ink, #222)',
              background: 'var(--surface, #fff)',
              boxShadow: '0 2px 12px #0003',
              fontSize: 12,
            }}
          >
            {title} · {type} · {time}
            {isEffort ? ' · ' + minuteText(entry.session.segments[entry.index].durationMs) : ''}
          </span>,
          document.body,
        )}
    </>
  );
});
