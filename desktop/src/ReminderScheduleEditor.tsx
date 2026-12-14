import React, { useRef, useState } from 'react';
import { editorKeys } from './content-actions';
import type { Recurrence, Task } from '../core/types';
import { localDate } from '../core/types';
import { isReminder, isEvent } from '../core/item-kind';
import { reminderTime } from '../core/item-reminders';
import { localDay, validateRecurrence } from '../core/recurrence';
import { Button, Field, localDateTimeInput, useWorkspaceJournal } from './ui';
import { useContentDraft, useContentMounted } from './content-page-state';

export function ReminderRuleFields({
  value,
  onChange,
  at,
  allowCompletion = false,
}: {
  value: Recurrence | null;
  onChange: (rule: Recurrence | null) => void;
  at: string;
  allowCompletion?: boolean;
}) {
  const base = at.slice(0, 10) || localDate(),
    initial: Recurrence = {
      mode: 'calendar',
      unit: 'day',
      interval: 1,
      anchor: base,
      weekdays: [new Date(`${base}T12:00`).getDay()],
      until: null,
    },
    rule = value ?? initial;
  const change = (part: Partial<Recurrence>) => onChange({ ...rule, ...part });
  return (
    <div className="content-repeat">
      <label className="check-field">
        <input
          type="checkbox"
          aria-label="重复提醒"
          checked={!!value}
          onChange={e => onChange(e.target.checked ? initial : null)}
        />
        重复提醒
      </label>
      {value && (
        <>
          <div className="form-grid">
            {allowCompletion && (
              <Field label="重复方式">
                <select
                  aria-label="重复方式"
                  value={rule.mode}
                  onChange={e => change({ mode: e.target.value as Recurrence['mode'] })}
                >
                  <option value="calendar">按固定日历</option>
                  <option value="completion">完成后间隔</option>
                </select>
              </Field>
            )}
            <Field label="间隔">
              <input
                aria-label="提醒重复间隔"
                type="number"
                min="1"
                max="365"
                value={rule.interval}
                onChange={e => change({ interval: Number(e.target.value) })}
              />
            </Field>
            <Field label="周期">
              <select
                aria-label="提醒重复周期"
                value={rule.unit}
                onChange={e => change({ unit: e.target.value as Recurrence['unit'] })}
              >
                <option value="day">天</option>
                <option value="week">周</option>
                <option value="month">月</option>
                <option value="year">年</option>
              </select>
            </Field>
          </div>
          {rule.mode === 'calendar' && rule.unit === 'week' && (
            <fieldset className="recurrence-weekdays">
              <legend>重复在</legend>
              {[1, 2, 3, 4, 5, 6, 0].map(d => (
                <label key={d}>
                  <input
                    type="checkbox"
                    aria-label={`提醒每周${['日', '一', '二', '三', '四', '五', '六'][d]}`}
                    checked={rule.weekdays.includes(d)}
                    onChange={e =>
                      change({
                        weekdays: e.target.checked
                          ? [...rule.weekdays, d]
                          : rule.weekdays.filter(v => v !== d),
                      })
                    }
                  />
                  <span>{['日', '一', '二', '三', '四', '五', '六'][d]}</span>
                </label>
              ))}
            </fieldset>
          )}
          <Field label="重复结束日期（可选）">
            <input
              type="date"
              aria-label="提醒重复结束日期"
              value={rule.until ?? ''}
              onChange={e => change({ until: e.target.value || null })}
            />
          </Field>
          <small className="muted">
            {rule.mode === 'completion'
              ? '完成任务后按间隔生成下一项；确认提醒不会完成任务。'
              : '按固定日历安排；确认提醒不会完成任务或停止计时。'}
          </small>
        </>
      )}
    </div>
  );
}
export function normalizeReminderRule(
  rule: Recurrence | null,
  at: string,
  previousAt?: string | null,
) {
  return rule
    ? validateRecurrence({
        ...rule,
        anchor: previousAt && localDay(previousAt) === localDay(at) ? rule.anchor : localDay(at),
      })
    : null;
}
export function ReminderScheduleEditor({
  task,
  onClose,
  onSaved,
}: {
  task: Task;
  onClose?: () => void;
  onSaved?: () => void;
}) {
  const { data, run, busy } = useWorkspaceJournal(),
    key = `journal.reminder-draft.${data.dataPath}.${task.id}`;
  const sourceRule = task.ownership
    ? null
    : isReminder(task) || isEvent(task)
      ? (task.recurrence ?? null)
      : ((task as Task & { reminderRecurrence?: Recurrence | null }).reminderRecurrence ?? null);
  const [draft, setDraft, markSaved, conflict] = useContentDraft(
      key,
      { at: localDateTimeInput(reminderTime(task)), rule: sourceRule },
      ['at', 'rule'],
    ),
    [saving, setSaving] = useState(false),
    [error, setError] = useState(''),
    mounted = useContentMounted(),
    pending = useRef(false);
  const save = async () => {
    if (pending.current || busy) return;
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      if (!draft.at || !Number.isFinite(Date.parse(draft.at)))
        throw Error('请选择有效的提醒时间。');
      const rule = normalizeReminderRule(
        draft.rule,
        isEvent(task) ? (task.eventAt ?? draft.at) : draft.at,
        isEvent(task) ? null : reminderTime(task),
      );
      const result = await run({
        type: isReminder(task) ? 'reminder.update' : 'reminder.schedule',
        payload: { id: task.id, at: new Date(draft.at).toISOString(), rule },
      });
      const saved = result.state.tasks.find(t => t.id === task.id);
      if (saved)
        markSaved({
          at: localDateTimeInput(reminderTime(saved)),
          rule: saved.ownership
            ? null
            : isReminder(saved) || isEvent(saved)
              ? (saved.recurrence ?? null)
              : (saved.reminderRecurrence ?? null),
        });
      if (mounted.current) onSaved?.();
    } catch (e) {
      if (mounted.current) setError((e as Error).message);
    } finally {
      pending.current = false;
      if (mounted.current) setSaving(false);
    }
  };
  return (
    <form
      className="content-schedule-editor"
      aria-label="编辑提醒安排"
      aria-busy={saving}
      onSubmit={e => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={e =>
        editorKeys(
          e,
          onClose
            ? () => {
                if (!pending.current) onClose();
              }
            : undefined,
        )
      }
    >
      <fieldset disabled={saving}>
        {conflict && (
          <p className="content-retained" role="status">
            提醒安排已在别处修改。你的草稿仍保留；保存将应用当前编辑内容。
          </p>
        )}
        <Field label="提醒时间">
          <input
            type="datetime-local"
            aria-label="提醒时间"
            required
            value={draft.at}
            onChange={e => setDraft({ ...draft, at: e.target.value })}
          />
        </Field>
        {!task.ownership && (
          <ReminderRuleFields
            value={draft.rule}
            at={draft.at}
            onChange={rule => setDraft({ ...draft, rule })}
          />
        )}
        {task.ownership && (
          <p className="muted">跟进提醒按本次时间安排，暂不重复；原任务安排仍保留。</p>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <Button type="submit" primary disabled={saving || busy || !draft.at}>
            {saving ? '正在保存…' : '保存提醒安排'}
          </Button>
          {onClose && (
            <Button type="button" subtle disabled={saving} onClick={onClose}>
              返回
            </Button>
          )}
        </div>
      </fieldset>
    </form>
  );
}
