import { isImeComposing } from './ime';
import { symbols } from './TaskSymbols';
import { withOperationEntry, elementEntry, recordOperation } from './operation-entry';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button, deadlineInputValue, deadlinePayload, deadlineText } from './ui';
import { useDialogAction } from './useDialogAction';
import { localDate } from '../core/types';
import {
  MiniCalendar,
  QUICK_TIMES,
  commitDeadlineDraft,
  quickDateOptions,
} from './DatePickerPopover';

export { PlannedDateEditor, quickDateOptions } from './DatePickerPopover';

export function DeadlineFields({
  value,
  onChange,
  label = '截止时间',
  today: todayProp,
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  today?: string;
}) {
  const today = todayProp ?? localDate();
  const datePart = value ? value.slice(0, 10) : '';
  const timePart = value.includes('T') ? value.slice(11, 16) : '';
  const [showTime, setShowTime] = useState(value.includes('T'));
  const quicks = quickDateOptions(today, true);

  useEffect(() => {
    if (value.includes('T')) setShowTime(true);
    else if (!value) setShowTime(false);
  }, [value]);

  const setDate = (nextDate: string) => {
    if (!nextDate) {
      onChange('');
      return;
    }
    onChange(showTime && timePart ? `${nextDate}T${timePart}` : nextDate);
  };

  const setTime = (nextTime: string) => {
    const baseDate = datePart || today;
    if (!nextTime) {
      onChange(baseDate);
      setShowTime(false);
      return;
    }
    onChange(`${baseDate}T${nextTime}`);
  };

  return (
    <div className="deadline-fields">
      <div className="date-quick-pills" role="group" aria-label="快捷截止日期">
        {quicks.map(q => (
          <button
            key={q.label}
            type="button"
            className={`date-quick-pill ${datePart === q.date && !timePart ? 'active' : ''}`}
            onClick={() => onChange(showTime && timePart ? `${q.date}T${timePart}` : q.date)}
          >
            {q.label}
          </button>
        ))}
        {value && (
          <button
            type="button"
            className="date-quick-pill clear"
            onClick={() => {
              setShowTime(false);
              onChange('');
            }}
          >
            清除
          </button>
        )}
      </div>
      <label className="field">
        <span>{label}</span>
        <input
          aria-label={label}
          type="date"
          value={datePart}
          onChange={e => setDate(e.target.value)}
        />
      </label>
      {!showTime ? (
        <div className="deadline-time-toggle">
          <Button
            type="button"
            subtle
            onClick={() => {
              setShowTime(true);
              if (!datePart) onChange(`${today}T18:00`);
              else if (!timePart) onChange(`${datePart}T18:00`);
            }}
          >
            + 添加时间
          </Button>
        </div>
      ) : (
        <div className="deadline-time-row">
          <div className="date-quick-pills" role="group" aria-label="常用截止时刻">
            {QUICK_TIMES.map(t => (
              <button
                key={t}
                type="button"
                className={`date-quick-pill ${timePart === t ? 'active' : ''}`}
                onClick={() => setTime(t)}
              >
                {t}
              </button>
            ))}
          </div>
          <div className="deadline-time-input-row">
            <input
              aria-label={`${label}时刻`}
              type="time"
              value={timePart}
              onChange={e => setTime(e.target.value)}
            />
            <Button
              type="button"
              subtle
              onClick={() => {
                setShowTime(false);
                if (datePart) onChange(datePart);
              }}
            >
              移除时间
            </Button>
          </div>
        </div>
      )}
      <small className="deadline-help">
        {!timePart
          ? datePart
            ? `${datePart} 当天结束前完成（含当天）。`
            : '选择哪一天，就在那天结束前完成；可留空。'
          : `最晚在该时刻完成；按本机时区 ${Intl.DateTimeFormat().resolvedOptions().timeZone} 显示，可留空。`}
      </small>
    </div>
  );
}

export function DeadlineEditor({
  value,
  label,
  today: todayProp,
  onSave,
  onSelect,
  compactYear,
}: {
  value: string | null | undefined;
  label: string;
  today?: string;
  onSave: (value: string | null) => Promise<unknown>;
  onSelect?: () => void;
  compactYear?: string;
}) {
  const today = todayProp ?? localDate();
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null);
  const [draft, setDraft] = useState('');
  const [showTime, setShowTime] = useState(false);
  const [timeDraft, setTimeDraft] = useState('18:00');
  const action = useDialogAction();
  const panel = useRef<HTMLFormElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const entry = useRef('workspace');
  const initial = useRef('');

  const close = (cancelled = false) =>
    action.dismiss(() => {
      if (cancelled && draft !== initial.current)
        recordOperation(
          draft ? 'item.deadline.set' : 'item.deadline.clear',
          entry.current,
          'cancelled',
        );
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

  const commitValue = async (next: string | null) => {
    if (await action.perform(() => withOperationEntry(entry.current, () => onSave(next)))) {
      setPosition(null);
      trigger.current?.focus();
    }
  };

  const display = deadlineText(value);
  const rowDate = !value
    ? null
    : compactYear && display.startsWith(compactYear + '-')
      ? display.slice(5)
      : display;
  const quicks = quickDateOptions(today, true);
  const activeDate = draft ? draft.slice(0, 10) : '';

  return (
    <>
      <button
        ref={trigger}
        type="button"
        disabled={action.saving}
        className={`editable-value ${!value ? 'empty-value' : ''}`}
        title={value ? `截止时间 · ${display} · 点击编辑` : '设置截止时间'}
        aria-label={`${label}：${display}`}
        onClick={e => {
          e.stopPropagation();
          onSelect?.();
          entry.current = elementEntry(e.currentTarget);
          initial.current = deadlineInputValue(value);
          setDraft(initial.current);
          const hasTime = initial.current.includes('T');
          setShowTime(hasTime);
          setTimeDraft(hasTime ? initial.current.slice(11, 16) : '18:00');
          const r = e.currentTarget.getBoundingClientRect();
          setPosition({
            left: Math.max(8, Math.min(r.right - 276, window.innerWidth - 284)),
            top: Math.max(8, Math.min(r.bottom + 4, window.innerHeight - 390)),
          });
        }}
      >
        {compactYear ? (
          <>
            <symbols.deadline data-symbol="deadline" aria-hidden="true" />
            {rowDate}
          </>
        ) : (
          display
        )}
      </button>
      {position &&
        createPortal(
          <form
            ref={panel}
            className="deadline-popover date-popover"
            role="dialog"
            aria-label={`${label}编辑`}
            aria-busy={action.saving}
            style={position}
            onClick={e => e.stopPropagation()}
            onKeyDown={e => {
              e.stopPropagation();
              if (isImeComposing(e)) {
                if (e.key === 'Enter') e.preventDefault();
                return;
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                close(true);
              }
            }}
            onSubmit={e => {
              e.preventDefault();
              e.stopPropagation();
              const next = showTime
                ? commitDeadlineDraft(activeDate, timeDraft, today)
                : deadlinePayload(activeDate);
              void commitValue(next);
            }}
          >
            <div className="date-quick-pills" role="group" aria-label="快捷截止日期">
              {quicks.map(q => (
                <button
                  key={q.label}
                  type="button"
                  disabled={action.saving}
                  className={`date-quick-pill ${activeDate === q.date && !showTime ? 'active' : ''}`}
                  onClick={() => void commitValue(q.date)}
                >
                  {q.label}
                </button>
              ))}
              {value && (
                <button
                  type="button"
                  disabled={action.saving}
                  className="date-quick-pill clear"
                  onClick={() => void commitValue(null)}
                >
                  清除
                </button>
              )}
            </div>
            <MiniCalendar
              today={today}
              selectedDate={activeDate || null}
              disabled={action.saving}
              onPick={picked => {
                if (showTime && timeDraft) {
                  void commitValue(commitDeadlineDraft(picked, timeDraft, today));
                } else {
                  void commitValue(picked);
                }
              }}
            />
            {!showTime ? (
              <div className="deadline-time-toggle">
                <Button
                  type="button"
                  subtle
                  disabled={action.saving}
                  onClick={() => {
                    setShowTime(true);
                    if (!activeDate) setDraft(today);
                  }}
                >
                  + 添加时间
                </Button>
              </div>
            ) : (
              <div className="deadline-time-row">
                <div className="date-quick-pills" role="group" aria-label="常用截止时刻">
                  {QUICK_TIMES.map(t => (
                    <button
                      key={t}
                      type="button"
                      disabled={action.saving}
                      className={`date-quick-pill ${timeDraft === t ? 'active' : ''}`}
                      onClick={() => void commitValue(commitDeadlineDraft(activeDate, t, today))}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                <div className="deadline-time-input-row">
                  <input
                    aria-label="截止时刻"
                    type="time"
                    value={timeDraft}
                    disabled={action.saving}
                    onChange={e => setTimeDraft(e.target.value)}
                  />
                  <Button
                    type="button"
                    subtle
                    disabled={action.saving}
                    onClick={() => {
                      setShowTime(false);
                      if (activeDate) void commitValue(activeDate);
                    }}
                  >
                    移除时间
                  </Button>
                  <Button primary type="submit" disabled={action.saving}>
                    确定
                  </Button>
                </div>
              </div>
            )}
            {action.error && (
              <p role="alert" className="form-error">
                {action.error}
              </p>
            )}
            {action.saving && (
              <p role="status" className="muted">
                正在保存截止时间…
              </p>
            )}
          </form>,
          document.body,
        )}
    </>
  );
}
