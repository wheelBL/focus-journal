import { useId, useMemo, useRef, useState } from 'react';
import { ParallelStart } from './ParallelStart';
import { Play20Filled, CheckmarkSquare20Regular } from '@fluentui/react-icons';
import { symbols } from './TaskSymbols';
import {
  availableToPlan,
  directActualMs,
  nextPlannedWorkDay,
  planActualMs,
  rhythmOn,
  shorterRhythm,
  workPlanFor,
  workRows,
} from '../core/work-plan';
import { outlineIndex, type OutlineIndex } from '../core/outline';
import { blockedReason } from '../core/item-state';
import {
  latestEndedSession,
  localDate,
  sessionMsOnDate,
  shiftDate,
  type Task,
  type WorkRhythm,
} from '../core/types';
import { useHandSession } from './hand-session';
import { useItemActions } from './useItemActions';
export { WorkRhythmDialog } from './WorkScheduleDialog';
import { Button, dateLabel, minuteText, timeText, useWorkspaceJournal } from './ui';
import { useDisclosureMotion } from './motion';
import './work-plan.css';

export function TodayChoice({ task, compact = false }: { task: Task; compact?: boolean }) {
  const { data, run, busy } = useWorkspaceJournal(),
    today = localDate(data.now);
  return (
    <TodayChoiceButton
      task={task}
      today={today}
      compact={compact}
      disabled={busy}
      onChange={selected =>
        void run({ type: 'work-day.choose', payload: { id: task.id, selected } }).catch(() => {})
      }
    />
  );
}

export function TodayChoiceButton({
  task,
  today,
  compact,
  disabled,
  onChange,
}: {
  task: Task;
  today: string;
  compact?: boolean;
  disabled: boolean;
  onChange: (selected: boolean) => void;
}) {
  const selected = !!workPlanFor(task, today),
    label = selected ? '取消今天做' : '今天做';
  return (
    <button
      type="button"
      className={`today-choice ${compact ? 'compact' : ''}`}
      aria-pressed={selected}
      aria-label={`${label} ${task.title}`}
      title={label}
      disabled={disabled}
      onClick={event => {
        event.stopPropagation();
        onChange(!selected);
      }}
    >
      {compact ? <symbols.today data-symbol="today" aria-hidden="true" /> : label}
    </button>
  );
}

export function NextStep({ task }: { task: Task }) {
  const { data } = useWorkspaceJournal();
  const previous = useMemo(
    () =>
      !task.nextAction
        ? latestEndedSession(data.state.sessions, s => s.taskId === task.id)
        : undefined,
    [data.state.sessions, task.id, task.nextAction],
  );
  const text = task.nextAction || previous?.summary || task.description;
  if (!text) return null;
  return (
    <small className="work-next-step" title={text}>
      <span>{task.nextAction ? '下一步' : previous?.summary ? '上次进展' : '任务说明'}</span> {text}
    </small>
  );
}

export function TodayWorkPlan({
  rows,
  index,
}: {
  rows: ReturnType<typeof workRows>;
  index: OutlineIndex;
}) {
  const { data, dialog, run, busy, date, notify } = useWorkspaceJournal();
  const requestItemAction = useItemActions();
  const actuals = useMemo(() => {
    const planned = new Set(rows.map(row => row.task.id));
    return new Map(
      rows.map(({ task }) => {
        const total = planActualMs(data.state, task.id, date, index);
        let parent = task.parentId;
        while (parent && !planned.has(parent)) parent = index.nodes.get(parent)?.parentId ?? null;
        return [
          task.id,
          {
            total,
            child: Math.max(0, total - directActualMs(data.state, task.id, date, index)),
            parent,
          },
        ];
      }),
    );
  }, [rows, data.state, date, index]);
  if (!rows.length) return null;
  const switching = data.timers.some(timer => !timer.paused);
  const wrap = async (task: Task, closed: boolean) => {
    const result = await run({
      type: 'work-day.edit',
      payload: { id: task.id, date, action: closed ? 'reopen' : 'close' },
    });
    const next = nextPlannedWorkDay(task, shiftDate(date, 1));
    notify(
      closed
        ? '今天可以继续了'
        : '今天已收尾' + (next ? ' · 下次' + dateLabel(next.date) : '，任务仍保留'),
      undefined,
      result.undoReceipt
        ? { type: 'history.undo', payload: { receipt: result.undoReceipt } }
        : undefined,
    );
  };
  return (
    <section className="work-plan-panel" aria-label="今天做">
      <h2>
        <CheckmarkSquare20Regular aria-hidden="true" />
        今天做
      </h2>
      <ul className="work-plan-list">
        {rows.map(({ task, minutes, time, closed, custom }) => {
          const { total, child, parent } = actuals.get(task.id)!;
          const done = task.status === 'done',
            routine = !!rhythmOn(task, date) && !done;
          const reason = !done && blockedReason(index, task.id);
          const waiting = task.dependencyPlan?.predecessors
            .map(edge => index.nodes.get(edge.id)?.record as Task | undefined)
            .find(t => t && t.status !== 'done');
          const command = { type: 'focus.start', payload: { taskId: task.id, skipEstimate: true } };
          const showEditor = () => dialog({ type: 'work-rhythm', initialDate: date, id: task.id });
          const achieved = total >= minutes * 60000;
          const wrapLabel = closed ? '继续今天的安排' : '今天到这里';
          return (
            <li
              key={task.id}
              className={
                'work-plan-row today-plan-row' +
                (parent ? ' planned-child' : '') +
                (done || closed ? ' is-complete' : '')
              }
            >
              {routine ? (
                <span
                  role="img"
                  aria-label={
                    closed
                      ? '今天已收尾'
                      : achieved
                        ? '已达到今日时长'
                        : '已做 ' + minuteText(total)
                  }
                  className={'work-day-ring' + (achieved ? ' achieved' : '')}
                  style={
                    {
                      '--portion': Math.min(1, total / (minutes * 60000)) * 360 + 'deg',
                    } as React.CSSProperties
                  }
                >
                  <span>{closed ? '✓' : ''}</span>
                </span>
              ) : (
                <input
                  type="checkbox"
                  checked={done}
                  aria-label={'完成 ' + task.title}
                  disabled={busy}
                  onChange={() =>
                    void requestItemAction(task.id, done ? 'reopen' : 'done').catch(() => {})
                  }
                />
              )}
              <div className="work-plan-title">
                <button
                  type="button"
                  title={parent ? '属于 ' + index.nodes.get(parent)?.title : task.title}
                  className="task-link"
                  onClick={() => dialog({ type: 'detail', id: task.id })}
                >
                  {task.title}
                </button>
                {waiting && !closed ? (
                  <small className="work-wait">等「{waiting.title}」完成后再开始，也可提前做</small>
                ) : (
                  <NextStep task={task} />
                )}
                {reason && <small>{reason}</small>}
              </div>
              <button
                type="button"
                className="work-plan-time day-slot-link"
                disabled={done}
                aria-label={'调整当天安排 ' + task.title}
                title="修改这一次的时长或时间"
                onClick={showEditor}
              >
                {closed ? (
                  '今天已收尾'
                ) : (
                  <>
                    {time && <time dateTime={time}>{timeText(time)} · </time>}
                    {total > 0 ? minuteText(total) + ' / ' : ''}
                    {minutes} 分钟
                  </>
                )}
                {(child > 0 || routine || custom) && (
                  <small>
                    {[
                      child > 0 ? '含子项 ' + minuteText(child) : '',
                      custom ? '仅本次' : routine ? (achieved ? '今日已达成' : '每周安排') : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                )}
              </button>
              <div className="work-plan-actions" inert={done}>
                {!closed && (
                  <>
                    <Button
                      subtle
                      className="action-start"
                      title={switching ? '切换计时到这项任务' : '开始计时'}
                      aria-label={(switching ? '切换到 ' : '开始 ') + task.title}
                      disabled={busy || !!reason}
                      onClick={() => void run(command).catch(() => {})}
                    >
                      <Play20Filled />
                      <span>{switching ? '切换' : '开始'}</span>
                    </Button>
                    {switching && (
                      <ParallelStart
                        command={command}
                        disabled={!!reason}
                        label={'并行计时 ' + task.title}
                      />
                    )}
                  </>
                )}
                {routine ? (
                  <Button
                    subtle
                    className="day-wrap"
                    aria-label={wrapLabel + ' ' + task.title}
                    disabled={busy}
                    onClick={() => void wrap(task, closed).catch(() => {})}
                  >
                    {wrapLabel}
                  </Button>
                ) : (
                  <TodayChoice task={task} compact />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Yesterday({ index }: { index: OutlineIndex }) {
  const { data, date, dialog, run, busy } = useWorkspaceJournal(),
    hand = useHandSession(data.dataPath);
  const yesterday = shiftDate(date, -1),
    id = useId(),
    trigger = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const present = useDisclosureMotion(panel, open);
  const toggle = () => {
    if (open && panel.current?.contains(document.activeElement))
      trigger.current?.focus({ preventScroll: true });
    setOpen(!open);
  };
  const outcome = useMemo(() => {
    const planned = workRows(data.state, yesterday, index, 'history');
    const work = new Map<
      string,
      { id: string; task?: Task; handId?: string; ms: number; closed?: boolean; completed: boolean }
    >();
    for (const row of planned) {
      const { task } = row;
      const completed = !!task.completedAt && localDate(task.completedAt) === yesterday;
      work.set(task.id, {
        id: task.id,
        task,
        ms: planActualMs(data.state, task.id, yesterday, index),
        closed: row.closed,
        completed,
      });
    }
    const plannedIds = new Set(work.keys());
    for (const record of data.state.sessions) {
      const ms = sessionMsOnDate(record, yesterday);
      if (ms <= 0) continue;
      const node = record.taskId ? index.nodes.get(record.taskId) : undefined;
      let parent = node?.parentId,
        contained = false;
      while (parent) {
        if (plannedIds.has(parent)) {
          contained = true;
          break;
        }
        parent = index.nodes.get(parent)?.parentId ?? null;
      }
      if (contained || (record.taskId && plannedIds.has(record.taskId))) continue;
      const id =
        record.taskId ?? (record.handEntryId ? `hand:${record.handEntryId}` : 'unassigned');
      const existing = work.get(id);
      if (existing) existing.ms += ms;
      else
        work.set(id, {
          id,
          task: node?.record as Task | undefined,
          handId: record.handEntryId,
          ms,
          completed: false,
        });
    }
    return [...work.values()];
  }, [data.state, yesterday, index]);
  if (!outcome.length) return null;
  const advanced = outcome.filter(item => item.ms > 0 || item.completed).length;
  const closed = outcome.filter(item => item.closed && !item.ms && !item.completed).length;
  const missing = outcome.length - advanced - closed;
  const summary = [
    advanced && `推进 ${advanced} 项`,
    closed && `${closed} 项已收尾`,
    missing && `${missing} 项暂无记录`,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <section className="yesterday-panel">
      <button type="button" ref={trigger} onClick={toggle} aria-expanded={open} aria-controls={id}>
        <strong>昨天</strong>
        <span>{summary}</span>
      </button>
      <div id={id} ref={panel} className="yesterday-content" inert={!open} hidden={!present}>
        <ul className="work-plan-list">
          {outcome.map(item => {
            const label =
              item.task?.title ??
              hand.list?.entries.find(entry => entry.id === item.handId)?.text ??
              hand.list?.formerTitles?.find(entry => entry.id === item.handId)?.text ??
              (item.handId ? '手头记录' : '未关联事项');
            const available = item.task && availableToPlan(item.task, index),
              already = !!item.task && !!workPlanFor(item.task, date);
            return (
              <li key={item.id} className="work-plan-row">
                <div>
                  {item.task ? (
                    <button
                      type="button"
                      className="task-link"
                      onClick={() => dialog({ type: 'detail', id: item.task!.id })}
                    >
                      {label}
                    </button>
                  ) : (
                    <strong>{label}</strong>
                  )}
                  <small>
                    {item.completed
                      ? '已完成'
                      : item.ms > 0
                        ? minuteText(item.ms)
                        : item.closed
                          ? '已收尾'
                          : '暂无记录'}
                  </small>
                  {item.task && !item.completed && <NextStep task={item.task} />}
                </div>
                {available && (
                  <div className="actions">
                    <Button
                      subtle
                      aria-pressed={already}
                      aria-disabled={busy}
                      onClick={() => {
                        if (!busy)
                          void run({
                            type: 'work-day.choose',
                            payload: { id: item.task!.id, selected: !already },
                          }).catch(() => {});
                      }}
                    >
                      {already ? '取消今天做' : '排到今天'}
                    </Button>
                    <Button
                      subtle
                      onClick={() =>
                        dialog({ type: 'manual', taskId: item.task!.id, initialDate: yesterday })
                      }
                    >
                      补记
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

export function WorkRhythmEntry({ task }: { task: Task }) {
  const { data, dialog } = useWorkspaceJournal(),
    rule = rhythmOn(task, localDate(data.now));
  return (
    <Button subtle onClick={() => dialog({ type: 'work-rhythm', id: task.id })}>
      {rule ? `每周 ${rule.weekdays.length} 次 · 每次 ${rule.minutes} 分钟` : '安排时间'}
    </Button>
  );
}

export function RhythmSuggestion({ task }: { task: Task }) {
  const { data, run, busy, notify } = useWorkspaceJournal();
  const date = localDate(data.now);
  const proposal = useMemo(() => shorterRhythm(data.state, task, date), [data.state, task, date]);
  const tomorrow = shiftDate(date, 1),
    nextRule = rhythmOn(task, tomorrow);
  if (
    !proposal ||
    !nextRule ||
    (nextRule.until && nextRule.until < tomorrow) ||
    proposal.minutes >= nextRule.minutes
  )
    return null;
  return (
    <span className="work-rhythm-suggestion">
      最近每次约 {proposal.observed} 分钟{' '}
      <Button
        subtle
        disabled={busy}
        onClick={() =>
          void run({
            type: 'work-rhythm.set',
            payload: {
              id: task.id,
              afterToday: true,
              rule: { ...nextRule, minutes: proposal.minutes },
            },
          })
            .then(({ undoReceipt }) =>
              notify(
                '下次按新的时长安排',
                undefined,
                undoReceipt
                  ? { type: 'history.undo', payload: { receipt: undoReceipt } }
                  : undefined,
              ),
            )
            .catch(() => {})
        }
      >
        下次改为 {proposal.minutes} 分钟
      </Button>
    </span>
  );
}
