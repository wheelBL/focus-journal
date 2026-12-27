import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft20Regular, ChevronRight20Regular } from '@fluentui/react-icons';
import { isDateDeadline } from '../core/deadlines';
import { localDate, shiftDate } from '../core/types';
import { isImeComposing } from './ime';
import { elementEntry, recordOperation, withOperationEntry } from './operation-entry';
import { Button, deadlinePayload, deadlineText } from './ui';
import { useDialogAction } from './useDialogAction';

export type QuickDateOption = { label: string; date: string };

export function quickDateOptions(today: string, includeWeekEnd = false): QuickDateOption[] {
  const dow = new Date(`${today}T12:00:00`).getDay(); // 0=Sun..6=Sat
  const nextMondayDelta = dow === 0 ? 1 : 8 - dow;
  const list: QuickDateOption[] = [
    { label: '今天', date: today },
    { label: '明天', date: shiftDate(today, 1) },
  ];
  if (includeWeekEnd) {
    if (dow === 5 || dow === 6) {
      const sunDelta = dow === 5 ? 2 : 1;
      list.push({ label: '本周日', date: shiftDate(today, sunDelta) });
    } else if (dow === 0) {
      list.push({ label: '下周五', date: shiftDate(today, 5) });
    } else {
      list.push({ label: '本周五', date: shiftDate(today, 5 - dow) });
    }
  }
  list.push({ label: '下周一', date: shiftDate(today, nextMondayDelta) });
  return list;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const QUICK_TIMES = ['12:00', '18:00', '23:59'] as const;

function monthDays(year: number, month: number): (string | null)[] {
  const first = new Date(year, month, 1);
  const startOffset = (first.getDay() + 6) % 7; // Monday = 0
  const totalDays = new Date(year, month + 1, 0).getDate();
  const cells: (string | null)[] = Array(startOffset).fill(null);
  for (let d = 1; d <= totalDays; d++) {
    cells.push(`${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function MiniCalendar({
  today,
  selectedDate,
  onPick,
  disabled = false,
}: {
  today: string;
  selectedDate: string | null;
  onPick: (date: string) => void;
  disabled?: boolean;
}) {
  const anchor = selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate) ? selectedDate : today;
  const [cursor, setCursor] = useState(() => ({
    year: Number(anchor.slice(0, 4)),
    month: Number(anchor.slice(5, 7)) - 1,
  }));
  const cells = monthDays(cursor.year, cursor.month);
  const stepMonth = (delta: number) =>
    setCursor(cur => {
      const next = new Date(cur.year, cur.month + delta, 1);
      return { year: next.getFullYear(), month: next.getMonth() };
    });
  return (
    <div className="mini-calendar">
      <div className="mini-calendar-head">
        <button
          type="button"
          className="subtle mini-calendar-nav"
          aria-label="上个月"
          disabled={disabled}
          onClick={() => stepMonth(-1)}
        >
          <ChevronLeft20Regular />
        </button>
        <strong>
          {cursor.year} 年 {cursor.month + 1} 月
        </strong>
        <button
          type="button"
          className="subtle mini-calendar-nav"
          aria-label="下个月"
          disabled={disabled}
          onClick={() => stepMonth(1)}
        >
          <ChevronRight20Regular />
        </button>
      </div>
      <div className="mini-calendar-grid" role="grid" aria-label="选择日期">
        {WEEKDAYS.map(w => (
          <span key={w} className="mini-calendar-weekday" aria-hidden="true">
            {w}
          </span>
        ))}
        {cells.map((date, idx) =>
          date ? (
            <button
              key={date}
              type="button"
              disabled={disabled}
              aria-label={date}
              aria-pressed={selectedDate === date}
              className={`mini-calendar-day ${date === today ? 'is-today' : ''} ${
                selectedDate === date ? 'is-selected' : ''
              }`}
              onClick={() => onPick(date)}
            >
              {Number(date.slice(8, 10))}
            </button>
          ) : (
            <span key={`empty-${idx}`} className="mini-calendar-empty" aria-hidden="true" />
          ),
        )}
      </div>
    </div>
  );
}

export function PlannedDateEditor({
  value,
  label,
  today: todayProp,
  onSave,
  onSelect,
  compactYear,
  empty = '未设置',
}: {
  value: string | null | undefined;
  label: string;
  today?: string;
  onSave: (value: string | null) => Promise<unknown>;
  onSelect?: () => void;
  compactYear?: string;
  empty?: string;
}) {
  const today = todayProp ?? localDate();
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const action = useDialogAction();
  const panel = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const entry = useRef('workspace');
  const close = (cancelled = false) =>
    action.dismiss(() => {
      if (cancelled) recordOperation('item.planned.set', entry.current, 'cancelled');
      setPosition(null);
      trigger.current?.focus();
    });

  useEffect(() => {
    if (!position) return;
    panel.current?.querySelector('button')?.focus();
    const outside = (e: PointerEvent) => {
      if (
        !panel.current?.contains(e.target as Node) &&
        !trigger.current?.contains(e.target as Node)
      )
        action.dismiss(() => setPosition(null));
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [!!position]);

  const commit = async (next: string | null) => {
    if (await action.perform(() => withOperationEntry(entry.current, () => onSave(next || null)))) {
      setPosition(null);
      trigger.current?.focus();
    }
  };

  const display = value
    ? compactYear && value.startsWith(`${compactYear}-`)
      ? value.slice(5)
      : value
    : empty;
  const quicks = quickDateOptions(today, false);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        disabled={action.saving}
        className={`editable-value ${!value ? 'empty-value' : ''}`}
        title={value ? `${label} · ${value} · 点击编辑` : `设置${label}`}
        aria-label={`${label}：${value || '未填写'}`}
        onClick={e => {
          e.stopPropagation();
          onSelect?.();
          entry.current = elementEntry(e.currentTarget);
          const r = e.currentTarget.getBoundingClientRect();
          setPosition({
            left: Math.max(8, Math.min(r.right - 268, window.innerWidth - 276)),
            top: Math.max(8, Math.min(r.bottom + 4, window.innerHeight - 332)),
          });
        }}
      >
        {display}
      </button>
      {position &&
        createPortal(
          <div
            ref={panel}
            className="deadline-popover date-popover"
            role="dialog"
            aria-label={`${label}编辑`}
            aria-busy={action.saving}
            style={position}
            onClick={e => e.stopPropagation()}
            onKeyDown={e => {
              e.stopPropagation();
              if (isImeComposing(e)) return;
              if (e.key === 'Escape') {
                e.preventDefault();
                close(true);
              }
            }}
          >
            <div className="date-quick-pills" role="group" aria-label="快捷日期">
              {quicks.map(q => (
                <button
                  key={q.label}
                  type="button"
                  disabled={action.saving}
                  className={`date-quick-pill ${value === q.date ? 'active' : ''}`}
                  onClick={() => void commit(q.date)}
                >
                  {q.label}
                </button>
              ))}
              {value && (
                <button
                  type="button"
                  disabled={action.saving}
                  className="date-quick-pill clear"
                  onClick={() => void commit(null)}
                >
                  清除
                </button>
              )}
            </div>
            <MiniCalendar
              today={today}
              selectedDate={value ?? null}
              disabled={action.saving}
              onPick={date => void commit(date)}
            />
            {action.error && (
              <p role="alert" className="form-error">
                {action.error}
              </p>
            )}
            {action.saving && (
              <p role="status" className="muted">
                正在保存…
              </p>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}

export function deadlineSummaryText(value: string | null | undefined) {
  return deadlineText(value);
}

export function commitDeadlineDraft(datePart: string, timePart: string, fallbackDate: string) {
  const date = datePart || fallbackDate;
  if (!date) return null;
  return timePart ? deadlinePayload(`${date}T${timePart}`) : date;
}

export { QUICK_TIMES };
