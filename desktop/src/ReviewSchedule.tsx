import React, { useState, useEffect, useRef } from 'react';
import { localDate, shiftDate, type ReviewSchedule as Schedule } from '../core/types';
import { nextReviewDate } from '../core/item-reviews';
import { Button, Field, Modal, useWorkspaceJournal } from './ui';
import { useDialogAction } from './useDialogAction';

export function ReviewScheduleEditor({
  id,
  expanded = false,
  putAside = false,
  onSaved,
  onSavingChange,
}: {
  id: string;
  expanded?: boolean;
  putAside?: boolean;
  onSaved?: () => void;
  onSavingChange?: (saving: boolean) => void;
}) {
  const { data, run, notify, busy } = useWorkspaceJournal(),
    task = data.state.tasks.find(t => t.id === id)!,
    schedule = task.reviewSchedule;
  const [enabled, setEnabled] = useState(putAside || (schedule?.enabled ?? false)),
    [next, setNext] = useState(schedule?.nextDate ?? shiftDate(localDate(data.now), 7)),
    [unit, setUnit] = useState<Schedule['interval']['unit']>(schedule?.interval.unit ?? 'weeks'),
    [count, setCount] = useState(schedule?.interval.count ?? 1),
    [pause, setPause] = useState(putAside),
    action = useDialogAction(),
    active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useEffect(() => {
    setEnabled(putAside || (schedule?.enabled ?? false));
    setNext(schedule?.nextDate ?? shiftDate(localDate(data.now), 7));
    setUnit(schedule?.interval.unit ?? 'weeks');
    setCount(schedule?.interval.count ?? 1);
    setPause(putAside);
  }, [id, JSON.stringify(schedule), putAside]);
  const preview = nextReviewDate(localDate(data.now), {
    unit,
    count: Number.isInteger(count) && count > 0 && count <= 120 ? count : 1,
  });
  const save = async () => {
    if (
      (await action.perform(async () => {
        onSavingChange?.(true);
        try {
          return await run({
            type: 'item-review.configure',
            payload: {
              id,
              enabled,
              nextDate: next,
              interval: { unit, count: unit === 'once' ? 1 : count },
              pause: enabled && pause,
            },
          });
        } finally {
          if (active.current) onSavingChange?.(false);
        }
      })) &&
      active.current
    ) {
      notify(
        enabled && pause
          ? '已暂时放下，按审视日期再看；到期不会自动恢复事项。'
          : '审视安排已保存。',
      );
      onSaved?.();
    }
  };
  const form = (
    <form
      className="review-schedule-form"
      aria-busy={action.saving}
      onSubmit={e => {
        e.preventDefault();
        void save();
      }}
    >
      <fieldset className="dialog-fields" disabled={action.saving}>
        <label className="sound-toggle">
          <input
            type="checkbox"
            aria-label="开启定期审视"
            checked={enabled}
            disabled={task.status !== 'open' || !!task.deletedAt}
            onChange={e => setEnabled(e.target.checked)}
          />
          开启审视安排
        </label>
        <p className="muted">
          回顾日是重新判断安排的日期，不是完成期限。到期只提示重新判断；真实截止仍独立生效。
        </p>
        <p className="muted">
          上次审视：
          {schedule?.lastReviewedAt
            ? new Date(schedule.lastReviewedAt).toLocaleString('zh-CN', { hour12: false })
            : '尚无记录'}
        </p>
        {enabled && (
          <>
            <Field label="下次审视日期">
              <input
                aria-label="下次审视日期"
                required
                type="date"
                value={next}
                onChange={e => setNext(e.target.value)}
              />
            </Field>
            <Field label="审视后的安排">
              <select
                aria-label="审视频率"
                value={unit}
                onChange={e => setUnit(e.target.value as typeof unit)}
              >
                <option value="once">仅这一次</option>
                <option value="days">审视后隔 N 天</option>
                <option value="weeks">审视后隔 N 周</option>
                <option value="months">审视后隔 N 月</option>
              </select>
            </Field>
            {unit !== 'once' && (
              <Field label={`间隔（${unit === 'days' ? '天' : unit === 'weeks' ? '周' : '月'}）`}>
                <input
                  aria-label="审视间隔"
                  type="number"
                  required
                  min={1}
                  max={120}
                  value={count}
                  onChange={e => setCount(Number(e.target.value))}
                />
              </Field>
            )}
            <p className="schedule-preview">
              若今天审视：{preview ? `下一次 ${preview}` : '本次审视后结束安排'}。
              {unit === 'months' ? '目标月份没有同一日时，取该月最后一天。' : ''}
            </p>
            <label className="sound-toggle">
              <input
                type="checkbox"
                aria-label="同时暂停事项"
                checked={pause}
                onChange={e => setPause(e.target.checked)}
              />
              暂时放下：同时暂停此事项
            </label>
            <p className="muted">
              只进入待审视队列，不播放声音、不弹出打断提醒；日期不影响计划开始或截止时间。
            </p>
          </>
        )}
        {task.status !== 'open' && <p>事项已结束，未来审视已停止。重新打开后可自行开启安排。</p>}
        {action.error && (
          <p className="form-error" role="alert">
            {action.error}
          </p>
        )}
        {action.saving && (
          <p role="status" className="muted">
            正在保存审视安排…
          </p>
        )}
        <Button disabled={busy || action.saving} type="submit">
          {pause && enabled ? '暂停并保存审视' : '保存审视安排'}
        </Button>
      </fieldset>
    </form>
  );
  return expanded ? (
    form
  ) : (
    <details className="regular-review-settings">
      <summary
        onClick={e => {
          if (action.saving) e.preventDefault();
        }}
      >
        定期审视
        {schedule?.enabled
          ? ` · ${schedule.nextDate}${schedule.nextDate && schedule.nextDate <= localDate(data.now) ? ' · 需要重新判断' : ''}`
          : ' · 未开启'}
      </summary>
      {form}
      {data.state.itemReviews.some(r => r.itemId === id) && (
        <details className="item-review-history">
          <summary>审视记录</summary>
          {data.state.itemReviews
            .filter(r => r.itemId === id)
            .slice()
            .reverse()
            .slice(0, 10)
            .map(r => (
              <p key={r.id}>
                {localDate(r.reviewedAt)} {r.undoneAt ? '· 已撤销' : '· 已审视'}
                <br />
                {r.note || '未填写说明'}
                <br />
                <small>当次安排：{r.nextDate ?? '结束安排'}</small>
              </p>
            ))}
        </details>
      )}
    </details>
  );
}
export function ReviewScheduleDialog({ id, putAside = false }: { id: string; putAside?: boolean }) {
  const { data, dialog } = useWorkspaceJournal(),
    [saving, setSaving] = useState(false),
    pending = useRef(false);
  const savingChanged = (value: boolean) => {
    pending.current = value;
    setSaving(value);
  };
  return (
    <Modal
      title={`${putAside ? '暂时放下' : '定期审视'} · ${data.state.tasks.find(t => t.id === id)?.title ?? ''}`}
      onClose={() => {
        if (!pending.current) dialog(null);
      }}
      busy={saving}
    >
      <ReviewScheduleEditor
        id={id}
        expanded
        putAside={putAside}
        onSavingChange={savingChanged}
        onSaved={() => dialog(null)}
      />
    </Modal>
  );
}
