import React, { useEffect, useMemo, useState } from 'react';
import { taskToNoteImpact } from '../core/item-kind';
import { branchIds, outlineIndex, outlinePath } from '../core/outline';
import { triageQueues, type TriageQueueKind } from '../core/triage';
import { localDate, shiftDate, type Snapshot, type Task } from '../core/types';
import { MiniCalendar, quickDateOptions } from './DatePickerPopover';
import { isImeComposing } from './ime';
import { Button, Modal, deadlinePayload, deadlineText, timeText, useWorkspaceJournal } from './ui';
import { isDateDeadline } from '../core/deadlines';
import { useDialogAction } from './useDialogAction';

const QUEUE_LABELS: Record<TriageQueueKind, string> = {
  overdue: '逾期',
  unstarted: '长期未启动',
  unplanned: '待规划',
};

function itemMeta(task: Task, queue: TriageQueueKind, now: string): string {
  const parts: string[] = [];
  if (task.dueAt) parts.push(`原定 ${deadlineText(task.dueAt)}`);
  else if (task.plannedDate) parts.push(`计划开始 ${task.plannedDate}`);
  const ageDays = Math.max(
    0,
    Math.floor((Date.parse(now) - Date.parse(task.createdAt)) / 86400000),
  );
  if (queue === 'unstarted' || (!task.startedAt && ageDays >= 7)) {
    parts.push(`创建 ${ageDays} 天 · 尚未开始`);
  } else if (queue === 'unplanned') {
    parts.push('尚未设置计划或截止');
  }
  return parts.join(' · ') || '待重新整理';
}

export function TriageDialog({ initialQueue = 'overdue' }: { initialQueue?: TriageQueueKind }) {
  const { data, run, dialog, notify } = useWorkspaceJournal();
  const today = localDate(data.now);
  const index = useMemo(() => outlineIndex(data.state), [data.state]);
  const queues = useMemo(
    () => triageQueues(data.state, data.now, index),
    [data.state, data.now, index],
  );
  const [queue, setQueue] = useState<TriageQueueKind>(initialQueue);
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [handledCount, setHandledCount] = useState(0);
  const [rescheduling, setRescheduling] = useState(false);
  const [confirmBatch, setConfirmBatch] = useState(false);
  const [confirmingNote, setConfirmingNote] = useState(false);
  const [confirmingPause, setConfirmingPause] = useState(false);
  const [stepDraft, setStepDraft] = useState('');
  const action = useDialogAction();

  const items = queues[queue];
  const visible = useMemo(() => items.filter(t => !skippedIds.includes(t.id)), [items, skippedIds]);
  const current = visible[0] ?? null;
  const totalInRun = handledCount + visible.length;
  const runningBranchTimers = useMemo(
    () =>
      current
        ? data.timers.filter(
            timer =>
              timer.taskId !== null &&
              !timer.paused &&
              branchIds(index, current.id).has(timer.taskId),
          )
        : [],
    [current, data.timers, index],
  );
  const batchRunningTimers = useMemo(() => {
    const ids = new Set(visible.flatMap(task => [...branchIds(index, task.id)]));
    return data.timers.filter(
      timer => timer.taskId !== null && !timer.paused && ids.has(timer.taskId),
    );
  }, [data.timers, index, visible]);

  useEffect(() => {
    setStepDraft(current?.nextAction ?? '');
    setRescheduling(false);
    setConfirmBatch(false);
    setConfirmingNote(false);
    setConfirmingPause(false);
  }, [current?.id]);

  const close = () => action.dismiss(() => dialog(null));

  const perform = async (fn: () => Promise<Snapshot>, undoText?: string) => {
    let result: Snapshot | undefined;
    if (
      await action.perform(async () => {
        result = await fn();
      })
    ) {
      setHandledCount(c => c + 1);
      setRescheduling(false);
      if (undoText && result?.undoReceipt) {
        notify(`${undoText}，可撤销`, undefined, {
          type: 'history.undo',
          payload: { receipt: result.undoReceipt },
        });
      }
    }
  };

  const doToday = (task: Task) =>
    perform(
      () => run({ type: 'work-day.choose', payload: { id: task.id, date: today, selected: true } }),
      '已加入今天做',
    );

  const doReschedule = (task: Task, date: string) =>
    perform(() => {
      if (!task.dueAt) return run({ type: 'task.plan', payload: { id: task.id, date } });
      // A day-only deadline stays day-only. If the user had chosen an exact
      // time, moving it to another day keeps that local time instead of
      // silently changing the precision of the deadline.
      const value = isDateDeadline(task.dueAt)
        ? date
        : deadlinePayload(`${date}T${timeText(task.dueAt)}`);
      return run({ type: 'outline.patch', payload: { id: task.id, field: 'dueAt', value } });
    }, '已调整日期');

  const doPlanOnly = (task: Task) =>
    perform(
      () => run({ type: 'task.plan', payload: { id: task.id, date: today, dueAt: null } }),
      '已改为计划开始',
    );

  const doPutAside = (task: Task, confirmed = false) => {
    const running = data.timers.filter(
      timer =>
        timer.taskId !== null && !timer.paused && branchIds(index, task.id).has(timer.taskId),
    );
    if (running.length > 0 && !confirmed) {
      setConfirmingPause(true);
      return;
    }
    setConfirmingPause(false);
    return perform(
      () =>
        run({
          type: 'item-review.configure',
          payload: {
            id: task.id,
            enabled: true,
            nextDate: shiftDate(today, 14),
            interval: { unit: 'weeks', count: 2 },
            pause: true,
          },
        }),
      '已放到稍后审视',
    );
  };

  const doConvertNote = (task: Task, confirmed = false) => {
    const impact = taskToNoteImpact(data.state, task.id);
    if (impact.blocked) return;
    if (impact.arrangements.length > 0 && !confirmed) {
      setConfirmingNote(true);
      return;
    }
    setConfirmingNote(false);
    return perform(
      () =>
        run({
          type: 'outline.patch',
          payload: {
            id: task.id,
            field: 'itemType',
            value: 'note',
            clearArrangements: impact.arrangements.length > 0,
          },
        }),
      '已转为笔记',
    );
  };

  const doCancel = (task: Task) =>
    perform(
      () => run({ type: 'item.change', payload: { id: task.id, action: 'cancel' } }),
      '已标记为不做',
    );

  const doBatchPutAside = async () => {
    if (!visible.length) return;
    const targets = [...visible];
    let result: Awaited<ReturnType<typeof run>> | undefined;
    const ok = await action.perform(async () => {
      result = await run({
        type: 'item-review.batch-configure',
        payload: {
          ids: targets.map(task => task.id),
          enabled: true,
          nextDate: shiftDate(today, 14),
          interval: { unit: 'weeks', count: 2 },
          pause: true,
        },
      });
    });
    if (ok) {
      setHandledCount(c => c + targets.length);
      setConfirmBatch(false);
      if (result?.undoReceipt)
        notify('已将剩余事项放到稍后审视，可撤销', undefined, {
          type: 'history.undo',
          payload: { receipt: result.undoReceipt },
        });
    }
  };

  const saveStep = async () => {
    if (!current) return;
    const trimmed = stepDraft.trim();
    if (trimmed === (current.nextAction ?? '')) return;
    await action.perform(() =>
      run({
        type: 'outline.patch',
        payload: { id: current.id, field: 'nextAction', value: trimmed },
      }),
    );
  };

  const noteImpact = current ? taskToNoteImpact(data.state, current.id) : null;
  const pathText = current
    ? outlinePath(index, current.id)
        .slice(0, -1)
        .map(n => n.title)
        .join(' › ')
    : '';
  const quicks = quickDateOptions(today, true);

  return (
    <Modal title="整理队列" onClose={close} busy={action.saving} wide>
      <div
        className="triage-dialog"
        onKeyDown={e => {
          if (!current || action.saving || isImeComposing(e)) return;
          const tag = (e.target as HTMLElement | null)?.tagName;
          if (tag === 'INPUT' || tag === 'TEXTAREA') return;
          if (e.key === '1') {
            e.preventDefault();
            void doToday(current);
          } else if (e.key === '2') {
            e.preventDefault();
            setRescheduling(r => !r);
          } else if (e.key === '3' && current.dueAt) {
            e.preventDefault();
            void doPlanOnly(current);
          } else if (e.key === '4') {
            e.preventDefault();
            void doPutAside(current);
          } else if (e.key === '5' && noteImpact && !noteImpact.blocked) {
            e.preventDefault();
            void doConvertNote(current);
          } else if (e.key === '6') {
            e.preventDefault();
            void doCancel(current);
          }
        }}
      >
        <div className="triage-tabs" role="tablist" aria-label="待整理队列">
          {(['overdue', 'unstarted', 'unplanned'] as const).map(kind => (
            <button
              key={kind}
              type="button"
              role="tab"
              aria-selected={queue === kind}
              disabled={action.saving}
              className={`triage-tab ${queue === kind ? 'active' : ''}`}
              onClick={() => {
                setQueue(kind);
                setSkippedIds([]);
                setHandledCount(0);
                setRescheduling(false);
                setConfirmBatch(false);
                setConfirmingNote(false);
                setConfirmingPause(false);
              }}
            >
              {QUEUE_LABELS[kind]} ({queues[kind].length})
            </button>
          ))}
        </div>

        <div className="triage-progress">
          <span>
            {current
              ? `已处理 ${handledCount} · 剩余 ${visible.length}`
              : totalInRun > 0
                ? `已完成本轮 ${totalInRun} 项整理`
                : '当前队列为空'}
          </span>
          <div className="triage-progress-track" aria-hidden="true">
            <div
              className="triage-progress-fill"
              style={{
                width: `${totalInRun > 0 ? Math.round((handledCount / totalInRun) * 100) : 100}%`,
              }}
            />
          </div>
          {visible.length >= 2 &&
            (!confirmBatch ? (
              <Button subtle disabled={action.saving} onClick={() => setConfirmBatch(true)}>
                其余全部先放一放
              </Button>
            ) : (
              <>
                {batchRunningTimers.length > 0 && (
                  <p className="triage-warning" role="alert">
                    这会同时暂停 {batchRunningTimers.length} 个正在计时的事项，确认后仍可撤销。
                  </p>
                )}
                <Button primary disabled={action.saving} onClick={() => void doBatchPutAside()}>
                  确认暂停并 2 周后再看 ({visible.length})
                </Button>
                <Button subtle disabled={action.saving} onClick={() => setConfirmBatch(false)}>
                  取消
                </Button>
              </>
            ))}
        </div>

        {current ? (
          <div className="triage-card">
            {pathText && <div className="triage-path">{pathText}</div>}
            <h3 className="triage-title">{current.title}</h3>
            <div className="triage-meta">{itemMeta(current, queue, data.now)}</div>

            <input
              type="text"
              className="icebreaker-step"
              aria-label="最小第一步"
              placeholder="有点难开工？写一个 5 分钟能做完的小动作，回车保存…"
              value={stepDraft}
              disabled={action.saving}
              onChange={e => setStepDraft(e.target.value)}
              onBlur={() => void saveStep()}
              onKeyDown={e => {
                if (e.key === 'Enter' && !isImeComposing(e)) {
                  e.preventDefault();
                  void saveStep();
                }
              }}
            />

            {rescheduling && (
              <div className="triage-reschedule">
                <div className="date-quick-pills" role="group" aria-label="快捷改期">
                  {quicks.map(q => (
                    <button
                      key={q.label}
                      type="button"
                      disabled={action.saving}
                      className="date-quick-pill"
                      onClick={() => void doReschedule(current, q.date)}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
                <MiniCalendar
                  today={today}
                  selectedDate={current.dueAt?.slice(0, 10) ?? current.plannedDate ?? null}
                  disabled={action.saving}
                  onPick={picked => void doReschedule(current, picked)}
                />
              </div>
            )}

            <div className="triage-actions">
              <Button primary disabled={action.saving} onClick={() => void doToday(current)}>
                1 今天做
              </Button>
              <Button disabled={action.saving} onClick={() => setRescheduling(r => !r)}>
                2 改期…
              </Button>
              {current.dueAt && (
                <Button disabled={action.saving} onClick={() => void doPlanOnly(current)}>
                  3 改为计划开始
                </Button>
              )}
              <Button disabled={action.saving} onClick={() => void doPutAside(current)}>
                4 先放一放
              </Button>
              <Button
                disabled={action.saving || !!noteImpact?.blocked}
                title={noteImpact?.blocked ?? '保留文字、标签与子项，转为普通笔记'}
                onClick={() => void doConvertNote(current)}
              >
                5 转笔记
              </Button>
              <Button subtle disabled={action.saving} onClick={() => void doCancel(current)}>
                6 不做了
              </Button>
              <Button
                subtle
                disabled={action.saving}
                onClick={() => setSkippedIds(prev => [...prev, current.id])}
              >
                跳过
              </Button>
            </div>
            {confirmingPause && (
              <div className="triage-confirmation" role="alert">
                <p className="triage-warning">
                  此事项下有 {runningBranchTimers.length}{' '}
                  个正在计时的事项。放一放会先暂停计时，之后可以撤销。
                </p>
                <div className="triage-actions">
                  <Button
                    primary
                    disabled={action.saving}
                    onClick={() => void doPutAside(current, true)}
                  >
                    确认暂停计时并放一放
                  </Button>
                  <Button subtle disabled={action.saving} onClick={() => setConfirmingPause(false)}>
                    取消
                  </Button>
                </div>
              </div>
            )}
            {confirmingNote && noteImpact && (
              <div className="triage-confirmation" role="alert">
                <p className="triage-warning">
                  转为笔记会清除 {noteImpact.arrangements.join('、')}
                  ，文字、标签、层级和子项会保留。
                </p>
                <div className="triage-actions">
                  <Button
                    primary
                    disabled={action.saving}
                    onClick={() => void doConvertNote(current, true)}
                  >
                    确认清理安排并转为笔记
                  </Button>
                  <Button subtle disabled={action.saving} onClick={() => setConfirmingNote(false)}>
                    取消
                  </Button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="triage-card">
            <p>队列已清空，现在只需专注眼前的事。</p>
            <div>
              <Button primary onClick={close}>
                完成
              </Button>
            </div>
          </div>
        )}

        {action.error && (
          <p className="form-error" role="alert">
            {action.error}
          </p>
        )}
      </div>
    </Modal>
  );
}
