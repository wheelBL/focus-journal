import { rhythmOn } from '../core/work-plan';
import { ParallelStart } from './ParallelStart';
import React, { useMemo } from 'react';
import { Circle20Regular, Play20Filled, Timer20Regular } from '@fluentui/react-icons';
import { FocusControls } from './FocusControls';
import { isDailyFocus } from '../core/daily-focus';
import { blockedReason, estimateProgress } from '../core/item-state';
import { outlinePath, type OutlineIndex } from '../core/outline';
import { isDeadlineOverdue } from '../core/deadlines';
import { localDate, taskMs, type Session, type Task } from '../core/types';
import { useLiveJournal, Button, minuteText, deadlineText } from './ui';
function swallow(p: Promise<unknown>) {
  void p.catch(() => {});
}
export function TaskCard({
  task,
  index,
  previousSession,
}: {
  task: Task;
  index: OutlineIndex;
  previousSession?: Session;
}) {
  const { data, run, dialog, busy } = useLiveJournal();
  const { state } = data;
  const active = data.timers.find(t => t.taskId === task.id);
  const actual = taskMs(state, task.id);
  const remaining = estimateProgress(state, task.id);
  const parentPath = useMemo(
    () =>
      outlinePath(index, task.id)
        .slice(0, -1)
        .map(node => node.title)
        .join(' / ') || '最外层',
    [index, task.id],
  );
  const blocked = !active || active.paused ? blockedReason(index, task.id) : null;
  const otherRunning = data.timers.some(t => !t.paused && t.taskId !== task.id);
  const start = () => {
    swallow(run({ type: 'focus.start', payload: { taskId: task.id, skipEstimate: true } }));
  };
  const completeTask = async () => {
    const id = active!.sessionId;
    if (index.children.get(task.id)?.length) {
      dialog({ type: 'state', id: task.id, action: 'done' });
      return;
    }
    await run({ type: 'focus.stop', payload: { sessionId: id, complete: true } });
  };
  return (
    <article
      className={`task-card ${isDailyFocus(task, localDate(data.now)) ? 'daily-focus-card' : ''}`}
    >
      <div className="task-title-row">
        {active ? <Timer20Regular /> : <Circle20Regular />}
        <div className="today-task-title">
          <span className="project-crumb" title={parentPath}>
            {parentPath} /
          </span>
          <button className="task-title" onClick={() => dialog({ type: 'detail', id: task.id })}>
            {task.title}
          </button>
        </div>
      </div>
      {active ? (
        <FocusControls
          timer={active}
          name={task.title}
          stopLabel={'结束 ' + task.title + ' 计时'}
          blocked={blocked}
          nextAction={task.nextAction}
          complete={
            !rhythmOn(task, localDate(data.now)) && (
              <Button subtle disabled={busy} onClick={() => swallow(completeTask())}>
                结束并完成任务
              </Button>
            )
          }
        />
      ) : (
        <div className="task-plan">
          {(previousSession?.summary || task.nextAction) && (
            <dl className="resume-context" aria-label="续做提示">
              {previousSession?.summary && (
                <>
                  <dt>上次小结</dt>
                  <dd>
                    <button
                      className="text-button resume-summary"
                      title="查看完整小结"
                      onClick={() => dialog({ type: 'session-record', id: previousSession.id })}
                    >
                      {previousSession.summary}
                    </button>
                  </dd>
                </>
              )}
              {task.nextAction && (
                <>
                  <dt>下一步</dt>
                  <dd className="resume-next-action">{task.nextAction}</dd>
                </>
              )}
            </dl>
          )}
          <details>
            <summary>
              {task.dueAt ? deadlineText(task.dueAt) + ' 截止' : '时间与估计'}
              {actual > 0 ? ' · 已做 ' + minuteText(actual) : ''}
            </summary>
            <dl>
              <dt>计划开始</dt>
              <dd>
                <button
                  className="text-button"
                  onClick={() => dialog({ type: 'plan', id: task.id })}
                >
                  {task.plannedDate ?? '未设置'}
                </button>
              </dd>
              <dt>截止时间</dt>
              <dd>
                <button
                  className={`text-button ${isDeadlineOverdue(task.dueAt, data.now) ? 'overdue' : ''}`}
                  onClick={() => dialog({ type: 'plan', id: task.id })}
                >
                  {deadlineText(task.dueAt)}
                </button>
              </dd>
              <dt>任务预计</dt>
              <dd>
                {task.estimateMinutes === null
                  ? '尚未估计'
                  : `${task.estimateMinutes} 分钟（${Math.round((task.estimateMinutes / 25) * 10) / 10} 个标准番茄）`}
                <span className="dot-separator">·</span>本次目标 {state.settings.targetMinutes} 分钟
              </dd>
              {actual > 0 && (
                <>
                  <dt>已经投入</dt>
                  <dd>
                    {minuteText(actual)}
                    {remaining.exhausted
                      ? ' · 估计已用尽，剩余待重估'
                      : remaining.remaining !== null
                        ? ` · 当前还需 ${Math.round(remaining.remaining)} 分钟${remaining.explicitZero ? '（已确认）' : ''}`
                        : ''}
                  </dd>
                </>
              )}
            </dl>
          </details>
          <div className="actions">
            <Button
              primary
              disabled={busy || !!blocked}
              title={blocked ?? undefined}
              onClick={start}
            >
              <Play20Filled />
              {previousSession ? '继续' : '开始'} {state.settings.targetMinutes} 分钟
            </Button>
            {!task.startedAt && (
              <Button
                subtle
                className="icebreaker-start"
                disabled={busy || !!blocked}
                title={blocked ?? '先用 5 分钟破冰开始'}
                onClick={() =>
                  swallow(
                    run({
                      type: 'focus.start',
                      payload: { taskId: task.id, targetMinutes: 5, skipEstimate: true },
                    }),
                  )
                }
              >
                先试 5 分钟
              </Button>
            )}
            {otherRunning && (
              <ParallelStart
                command={{ type: 'focus.start', payload: { taskId: task.id, skipEstimate: true } }}
                disabled={!!blocked}
                label={`并行计时 ${task.title}`}
              />
            )}
            <Button disabled={busy} onClick={() => dialog({ type: 'estimate', id: task.id })}>
              调整估计
            </Button>
          </div>
        </div>
      )}
    </article>
  );
}
