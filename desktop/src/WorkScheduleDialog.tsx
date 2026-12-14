import { WeekdayPicker } from './WeekdayPicker';
import { useState } from 'react';
import { localDate, shiftDate, type Task, type WorkRhythm } from '../core/types';
import { nextPlannedWorkDay, rhythmOn, workPlanFor } from '../core/work-plan';
import { useDialogAction } from './useDialogAction';
import { useItemActions } from './useItemActions';
import { Button, Field, Modal, dateLabel, timeText, useWorkspaceJournal } from './ui';

export function slotLabel(date: string, time: string | null, minutes: number, today: string) {
  const day = date === today ? '今天' : dateLabel(date);
  if (!time) return day + ' · ' + minutes + ' 分钟';
  const end = new Date(Date.parse(time) + minutes * 60000);
  return (
    day +
    ' ' +
    timeText(time) +
    '–' +
    (localDate(end) === date ? '' : '次日 ') +
    timeText(end.toISOString())
  );
}

export function WorkRhythmDialog({ id, initialDate }: { id: string; initialDate?: string }) {
  const { data, dialog } = useWorkspaceJournal();
  const task = data.state.tasks.find(item => item.id === id);
  const [weekly, setWeekly] = useState(!initialDate);
  if (!task)
    return (
      <Modal title="安排时间" onClose={() => dialog(null)}>
        任务已经变更，请重新打开。
      </Modal>
    );
  return weekly || !initialDate ? (
    <WeeklyEditor task={task} startDate={initialDate} />
  ) : (
    <OneDayEditor task={task} date={initialDate} onWeekly={() => setWeekly(true)} />
  );
}

function OneDayEditor({
  task,
  date,
  onWeekly,
}: {
  task: Task;
  date: string;
  onWeekly: () => void;
}) {
  const { data, dialog, notify, run } = useWorkspaceJournal();
  const today = localDate(data.now),
    plan = workPlanFor(task, date);
  const [minutes, setMinutes] = useState(String(plan?.minutes ?? ''));
  const [time, setTime] = useState(plan?.time ? timeText(plan.time) : '');
  const { perform, dismiss, saving, error } = useDialogAction();
  const requestItemAction = useItemActions();
  const close = () => dismiss(() => dialog(null));
  const recurring = !!rhythmOn(task, date);
  const past = date < today;
  const save = async (action: 'edit' | 'skip' | 'reset') => {
    const saved = await perform(async () => {
      const result = await run({
        type: 'work-day.edit',
        payload: { id: task.id, date, action, minutes: Number(minutes), time: time || null },
      });
      const message =
        action === 'skip'
          ? (date === today ? '已跳过今天' : '已跳过这次') + '，其他日期不变'
          : action === 'reset'
            ? '已恢复每周安排'
            : '已修改这一次，其他日期不变';
      notify(
        message,
        undefined,
        result.undoReceipt
          ? { type: 'history.undo', payload: { receipt: result.undoReceipt } }
          : undefined,
      );
    });
    if (saved) dialog(null);
  };
  const finish = async () => {
    // Parent impact and active timers use the same confirmation policy as the outline.
    const ok = await perform(async () => {
      const changed = await requestItemAction(task.id, 'done');
      if (changed) dialog(null);
    });
    if (!ok) return;
  };
  const automatic = workPlanFor({ ...task, workDays: undefined }, date);
  return (
    <Modal title={past ? '当时的安排' : '仅修改这一次'} busy={saving} onClose={close}>
      <form
        onSubmit={event => {
          event.preventDefault();
          void save('edit');
        }}
      >
        <fieldset disabled={saving} className="dialog-fields">
          <p className="dialog-task-title">{task.title}</p>
          <p className="muted">
            {plan
              ? slotLabel(date, plan.time, plan.minutes, today)
              : '这次安排已经变化，请重新打开。'}
          </p>
          {!past && plan && (
            <>
              <div className="form-grid">
                <Field label="本次时长（分钟）">
                  <input
                    aria-label="本次时长（分钟）"
                    required
                    type="number"
                    min="1"
                    max="720"
                    step="1"
                    value={minutes}
                    onChange={e => setMinutes(e.target.value)}
                  />
                </Field>
                <Field label="开始时刻（可选）">
                  <input
                    aria-label="本次开始时刻"
                    type="time"
                    value={time}
                    onChange={e => setTime(e.target.value)}
                  />
                </Field>
              </div>
              <div className="actions plan-alternatives">
                <Button type="button" subtle onClick={() => void save('skip')}>
                  {date === today ? '今天跳过' : '跳过这一次'}
                </Button>
                {automatic && plan.custom && (
                  <Button type="button" subtle onClick={() => void save('reset')}>
                    恢复每周安排
                  </Button>
                )}
                <Button type="button" subtle onClick={onWeekly}>
                  {recurring ? '修改每周安排' : '设为每周安排'}
                </Button>
              </div>
              {recurring && (
                <details className="finish-whole">
                  <summary>任务已全部结束？</summary>
                  <p>整项完成后，今后的安排也会停止。已记录的时间保留。</p>
                  <Button type="button" onClick={() => void finish()}>
                    完成整个任务
                  </Button>
                </details>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
        </fieldset>
        <footer className="modal-actions">
          <Button type="button" subtle onClick={close} disabled={saving}>
            {past ? '关闭' : '取消'}
          </Button>
          {!past && plan && (
            <Button type="submit" primary disabled={saving || !minutes}>
              仅保存这一次
            </Button>
          )}
        </footer>
      </form>
    </Modal>
  );
}

function WeeklyEditor({ task, startDate }: { task: Task; startDate?: string }) {
  const { data, run, dialog, notify } = useWorkspaceJournal(),
    today = localDate(data.now);
  const from = startDate ?? today,
    prior = rhythmOn(task, from);
  const laterChanges = task.workRhythm?.filter(change => change.from > from) ?? [];
  const [weekdays, setWeekdays] = useState(prior?.weekdays ?? [1, 3, 5]);
  const [minutes, setMinutes] = useState(
    String(prior?.minutes ?? data.state.settings.targetMinutes),
  );
  const [time, setTime] = useState(prior?.time ?? '');
  const [until, setUntil] = useState(prior?.until ?? '');
  const { perform, dismiss, saving, error } = useDialogAction();
  const close = () => dismiss(() => dialog(null));
  const proposed = { weekdays, minutes: Number(minutes), time: time || null, until: until || null };
  const preview = { ...task, workRhythm: [{ from, rule: proposed }, ...laterChanges] };
  const next =
    weekdays.length && proposed.minutes >= 1 && proposed.minutes <= 720
      ? nextPlannedWorkDay(preview, from)
      : null;
  const later = next ? nextPlannedWorkDay(preview, shiftDate(next.date, 1)) : null;
  const save = async (rule: WorkRhythm | null) => {
    if (
      await perform(async () => {
        const result = await run({ type: 'work-rhythm.set', payload: { id: task.id, rule, from } });
        notify(
          rule ? '已保存每周安排' : '已停止后续安排',
          undefined,
          result.undoReceipt
            ? { type: 'history.undo', payload: { receipt: result.undoReceipt } }
            : undefined,
        );
      })
    )
      dialog(null);
  };
  return (
    <Modal title="安排时间" onClose={close} busy={saving}>
      <form
        onSubmit={event => {
          event.preventDefault();
          void save(proposed);
        }}
      >
        <fieldset disabled={saving} className="dialog-fields">
          <p className="dialog-task-title">{task.title}</p>
          {from !== today && (
            <p className="muted">从 {dateLabel(from)} 起生效，此前的安排保持不变。</p>
          )}
          {laterChanges.length > 0 && (
            <p className="muted">
              另有从 {dateLabel(laterChanges[0].from)} 起生效的安排。停止后续安排会一并取消。
            </p>
          )}
          <WeekdayPicker days={weekdays} onChange={setWeekdays} />
          <Field label="每次几分钟">
            <input
              aria-label="每次几分钟"
              required
              type="number"
              min="1"
              max="720"
              value={minutes}
              onChange={e => setMinutes(e.target.value)}
            />
          </Field>
          <details open={prior?.time || prior?.until ? true : undefined}>
            <summary>固定时刻或结束日期</summary>
            <div className="form-grid">
              <Field label="固定开始时刻">
                <input
                  aria-label="固定开始时刻"
                  type="time"
                  value={time}
                  onChange={e => setTime(e.target.value)}
                />
              </Field>
              <Field label="安排到哪一天">
                <input
                  aria-label="安排到哪一天"
                  type="date"
                  min={from}
                  value={until}
                  onChange={e => setUntil(e.target.value)}
                />
              </Field>
            </div>
          </details>
          <div className="schedule-preview" role="status">
            {next ? (
              <>
                {slotLabel(next.date, next.time, next.minutes, today)}
                {next.custom ? '（仅本次）' : ''}
                {later && (
                  <small>下次 · {slotLabel(later.date, later.time, later.minutes, today)}</small>
                )}
              </>
            ) : weekdays.length ? (
              '近期没有可安排的日期，请检查时长、截止和结束日期。'
            ) : (
              '请选择要安排的日子。'
            )}
          </div>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
        </fieldset>
        <footer className="modal-actions">
          {(prior || laterChanges.length > 0) && (
            <Button type="button" subtle disabled={saving} onClick={() => void save(null)}>
              停止后续安排
            </Button>
          )}
          <Button type="submit" primary disabled={saving || !weekdays.length || !minutes}>
            保存安排
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
