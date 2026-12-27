import { isImeComposing } from './ime';
import { ParallelStart } from './ParallelStart';
import { DependencyEditor } from './DependencyEditor';
import { NoteEditor } from './NoteEditor';
import { relatedNotes, relatedTasks } from '../core/content-workspace';
import { ReminderScheduleEditor } from './ReminderScheduleEditor';
import { ReminderContent } from './ReminderContent';
import { effectiveItemReminder } from '../core/item-reminders';
import { scopeItems } from './content-page-state';
import { setContentScope } from './content-navigation';
import { OwnershipControl } from './Ownership';
import { ItemActivity } from './ItemActivity';
import { itemPresentations } from '../core/item-presentation';
import { useEnterMotion } from './motion';
import { ItemStatus } from './ItemStatus';
import { SessionStartControl } from './SessionStart';
import { RecurrenceControl } from './RecurrenceControl';
import { TodayChoice, WorkRhythmEntry } from './WorkPlan';
import { availableToPlan } from '../core/work-plan';
import { FocusToggle } from './FocusToggle';
import { EventContent } from './EventContent';
import React, { useState, useMemo } from 'react';
import {
  ChevronRight20Regular,
  Dismiss20Regular,
  Play20Filled,
  Pause20Filled,
  Stop20Filled,
  Target20Regular,
} from '@fluentui/react-icons';
import { ItemSymbol, symbols } from './TaskSymbols';
import { branchIds, outlinePath, type OutlineIndex, type OutlineNode } from '../core/outline';
import { blockedReason, deadlineConstraint, estimateProgress } from '../core/item-state';
import {
  isEvent,
  isInformation,
  isGroup,
  isReminder,
  isNote,
  isTask,
  taskToNoteImpact,
} from '../core/item-kind';
import { isDeadlineOverdue } from '../core/deadlines';
import { localDate, type Task } from '../core/types';
import { useLiveJournal, useWorkspaceJournal, Button, minuteText, timerText, timeText } from './ui';
import { EditValue } from './InlineEdit';
import { TagEditor } from './Tags';
import { DeadlineEditor, PlannedDateEditor, quickDateOptions } from './DeadlineEditor';
import { withOperationEntry, elementEntry } from './operation-entry';
import { ItemReminderControl } from './ItemReminder';
import { ReviewScheduleEditor } from './ReviewSchedule';
import { LifecycleActions, EstimateFacts } from './ItemActions';
import { reviewChanges } from '../core/item-reviews';
import { ActionPopover } from './ActionPopover';

export type InspectorTab = 'details' | 'records' | 'review';
const quiet = (p: Promise<unknown>) => {
  void p.catch(() => {});
};
const dateTime = (value: string | null) =>
  value ? `${localDate(value)} ${timeText(value)}` : '尚未发生';
export type InspectorProps = {
  pathContext?: boolean;
  reviewing?: boolean;
  scopeRoot?: string;
  node: OutlineNode;
  index: OutlineIndex;
  tab: InspectorTab;
  setTab: (tab: InspectorTab) => void;
  onClose: () => void;
  onSelect: (id: string) => void;
  onFocus?: (id: string) => void;
  onStart: () => Promise<unknown>;
  onStop: () => Promise<unknown>;
  onPatch: (field: string, value: unknown) => Promise<unknown>;
  onEdit: () => void;
  onRelated?: (id: string) => void;
};

/** Persistent identity/timer header; each tab owns one distinct reading or editing job. */
export function ItemInspectorBase({
  pathContext = false,
  reviewing = false,
  scopeRoot,
  node,
  index,
  tab,
  setTab,
  onClose,
  onSelect,
  onFocus,
  onStart,
  onStop,
  onPatch,
  onEdit,
  onRelated,
  hidden = false,
}: InspectorProps & { hidden?: boolean }) {
  const workspace = useWorkspaceJournal(),
    { data } = workspace,
    task = node.record as Task,
    note = isInformation(task),
    parents = useMemo(() => outlinePath(index, node.id).slice(0, -1), [index, node.id]);
  const presentation = useMemo(
    () => itemPresentations(index, workspace.data.timers, workspace.data.now).get(node.id)!,
    [index, workspace.data.timers, workspace.data.now, node.id],
  );
  const canPlan = !pathContext && availableToPlan(task, index);
  const openRelated = onRelated!;
  const selectChild = (id: string) => {
    const child = index.nodes.get(id)?.record as Task | undefined;
    if (isInformation(child) && !isGroup(child)) openRelated(id);
    else onSelect(id);
  };
  const recordCount = useMemo(
    () => data.state.sessions.filter(s => s.taskId === node.id).length,
    [data.state.sessions, node.id],
  );
  const today = localDate(data.now),
    plannedQuick = useMemo(() => quickDateOptions(today, false).slice(0, 2), [today]),
    deadlineQuick = useMemo(() => quickDateOptions(today, true).slice(0, 3), [today]);
  const [dateError, setDateError] = useState('');
  const quickPatchDate = async (
    event: React.MouseEvent<HTMLButtonElement>,
    field: 'plannedDate' | 'dueAt',
    value: string | null,
  ) => {
    setDateError('');
    try {
      await withOperationEntry(elementEntry(event.currentTarget), () => onPatch(field, value));
    } catch (e) {
      setDateError((e as Error).message);
    }
  };
  const detailRef = React.useRef<HTMLElement>(null),
    contentRef = React.useRef<HTMLDivElement>(null);
  const tabId = React.useId(),
    tabs = [
      ['details', '内容'],
      ['records', `投入 ${recordCount}`],
      ['review', '复盘'],
    ] as const;
  const tabKey = (event: React.KeyboardEvent<HTMLElement>) => {
    if (
      isImeComposing(event) ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      !(event.target instanceof HTMLElement) ||
      event.target.getAttribute('role') !== 'tab'
    )
      return;
    const at = tabs.findIndex(([id]) => id === tab),
      next =
        event.key === 'ArrowRight'
          ? (at + 1) % tabs.length
          : event.key === 'ArrowLeft'
            ? (at + tabs.length - 1) % tabs.length
            : event.key === 'Home'
              ? 0
              : event.key === 'End'
                ? tabs.length - 1
                : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    setTab(tabs[next][0]);
    event.currentTarget
      .querySelector<HTMLElement>(`[data-inspector-tab="${tabs[next][0]}"]`)
      ?.focus();
  };
  useEnterMotion(detailRef, node.id);
  useEnterMotion(contentRef, tab);
  return (
    <aside hidden={hidden} ref={detailRef} className="task-inspector" aria-label="所选事项详情">
      <div className="inspector-fixed">
        <div className="inspector-top">
          <span>
            {note
              ? isReminder(task)
                ? '提醒详情'
                : isGroup(task)
                  ? '分组详情'
                  : isEvent(task)
                    ? '事件详情'
                    : '笔记详情'
              : '事项详情'}
          </span>
          <Button subtle aria-label="收起详情" onClick={onClose}>
            <Dismiss20Regular />
          </Button>
        </div>
        {parents.length > 0 && (
          <nav className="node-breadcrumb" aria-label="任务所在路径">
            {parents.map((n, i) => (
              <React.Fragment key={n.id}>
                {i > 0 && <ChevronRight20Regular />}
                <button
                  title={n.title}
                  disabled={!!scopeRoot && !branchIds(index, scopeRoot).has(n.id)}
                  onClick={() => onSelect(n.id)}
                >
                  {n.title}
                </button>
              </React.Fragment>
            ))}
          </nav>
        )}
        {!isNote(task) && (
          <div className="inspector-title">
            <EditValue
              workspace={data.dataPath}
              entity={node.id}
              field="title"
              label="详情名称"
              cancelOperation="item.rename"
              value={node.title}
              onSave={value => onPatch('title', value)}
            />
          </div>
        )}
        <div className="node-meta">
          <ItemStatus value={presentation} />
          {task?.isProject && (
            <span className="project-marker">
              <ItemSymbol task={task} />
              {task.id === 'inbox' ? '收件箱' : '项目标记'}
            </span>
          )}
          {canPlan && <TodayChoice task={task} />}
          {!isNote(task) && (
            <ActionPopover
              entry="items.inspector.more"
              label="更多操作"
              className="inspector-more-actions"
            >
              {task.status === 'open' && !isInformation(task) && <FocusToggle task={task} />}
              <button
                title="参考此事项及子项，先预览 AI 建议"
                onClick={() => workspace.dialog({ type: 'ai', id: node.id })}
              >
                AI 帮我梳理
              </button>
              {!note && task.status === 'open' && task.id !== 'inbox' && (
                <button
                  onClick={() => {
                    const impact = taskToNoteImpact(data.state, task.id);
                    if (!impact.blocked && impact.arrangements.length === 0)
                      quiet(onPatch('itemType', 'note'));
                    else workspace.dialog({ type: 'note-convert', id: task.id });
                  }}
                >
                  转为笔记{taskToNoteImpact(data.state, task.id).arrangements.length > 0 ? '…' : ''}
                </button>
              )}
              {!note && task.status === 'open' && (
                <button onClick={() => workspace.dialog({ type: 'reminder-convert', id: task.id })}>
                  转为纯提醒…
                </button>
              )}
              {!reviewing && onFocus && (
                <button onClick={() => onFocus(node.id)}>
                  <Target20Regular />
                  聚焦此分支
                </button>
              )}
            </ActionPopover>
          )}
        </div>
        {task && !note && pathContext && (
          <p className="path-context-hint">
            本项仅用于显示匹配结果的上级路径。
            <Button subtle onClick={() => workspace.dialog({ type: 'detail', id: node.id })}>
              打开完整详情
            </Button>
          </p>
        )}
        {task && !note && !pathContext && (
          <ItemTimerControls task={task} index={index} onStart={onStart} onStop={onStop} />
        )}
        {!note && (
          <div className="inspector-tabs" role="tablist" aria-label="详情内容" onKeyDown={tabKey}>
            {tabs.map(([id, label]) => (
              <button
                id={`${tabId}-${id}`}
                role="tab"
                aria-selected={tab === id}
                aria-controls={`${tabId}-panel`}
                tabIndex={tab === id ? 0 : -1}
                data-inspector-tab={id}
                className={tab === id ? 'active' : ''}
                key={id}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div
        ref={contentRef}
        className="inspector-scroll"
        role={note ? undefined : 'tabpanel'}
        id={note ? undefined : `${tabId}-panel`}
        aria-labelledby={note ? undefined : `${tabId}-${tab}`}
      >
        {note && task ? (
          <>
            {isReminder(task) ? (
              <ReminderContent task={task} onEdit={onEdit} />
            ) : isGroup(task) ? (
              <>
                <TagEditor task={task} onEdit={onEdit} />
                <section className="inspector-field">
                  <EditValue
                    workspace={data.dataPath}
                    entity={node.id}
                    field="description"
                    label="分组说明"
                    value={task.description ?? ''}
                    multiline
                    empty="添加说明…"
                    onSave={value => onPatch('description', value)}
                  />
                </section>
                {(index.stats.get(node.id)?.totalMs ?? 0) > 0 && (
                  <p>
                    {recordCount > 0 && (
                      <>历史直接投入：{minuteText(index.stats.get(node.id)?.ownMs ?? 0)} · </>
                    )}
                    含子项合计：{minuteText(index.stats.get(node.id)?.totalMs ?? 0)}
                  </p>
                )}
                {task.groupHistory?.initialEstimateMinutes != null && (
                  <p>
                    历史原始估计：{task.groupHistory.initialEstimateMinutes} 分钟（转回事项时恢复）
                  </p>
                )}
                <GroupContents task={task} onOpen={openRelated} />
                <Button onClick={() => quiet(onPatch('itemType', 'task'))}>转为事项</Button>
                {recordCount > 0 && <ItemEffort node={node} index={index} />}
              </>
            ) : isEvent(task) ? (
              <EventContent task={task} onEdit={onEdit} />
            ) : (
              <NoteEditor
                key={task.id}
                task={task}
                scopeKey={`journal.note.${data.dataPath}`}
                onRelated={openRelated}
              />
            )}
            <BranchControls node={node} index={index} onSelect={selectChild} />
          </>
        ) : tab === 'details' ? (
          <>
            {task ? (
              <>
                {task.status === 'open' &&
                  !pathContext &&
                  !data.timers.some(t => t.taskId === task.id) && (
                    <section className="inspector-field inspector-next-step">
                      <label>下一步</label>
                      <EditValue
                        workspace={data.dataPath}
                        entity={node.id}
                        field="nextAction"
                        label="下一步"
                        value={task.nextAction ?? ''}
                        empty="写一个 5 分钟能做完的小动作…"
                        onSave={value => onPatch('nextAction', value)}
                      />
                    </section>
                  )}
                <section className="inspector-field inspector-description">
                  <EditValue
                    workspace={data.dataPath}
                    entity={node.id}
                    field="description"
                    label="事项说明"
                    value={task.description ?? ''}
                    multiline
                    empty="添加说明…"
                    onSave={value => onPatch('description', value)}
                  />
                </section>
                <div className="inspector-properties">
                  <section className="inspector-field">
                    <label>
                      <symbols.planned aria-hidden="true" />
                      计划开始
                    </label>
                    <div className="inspector-date-control">
                      <PlannedDateEditor
                        label="详情计划开始"
                        value={task.plannedDate}
                        today={today}
                        empty="未设置"
                        onSave={value => {
                          setDateError('');
                          return onPatch('plannedDate', value || null);
                        }}
                      />
                      <span
                        className="inspector-quick-dates"
                        role="group"
                        aria-label="快捷设置计划开始"
                      >
                        {plannedQuick.map(q => (
                          <button
                            key={q.label}
                            type="button"
                            className={`inspector-quick-pill ${task.plannedDate === q.date ? 'active' : ''}`}
                            onClick={e =>
                              void quickPatchDate(
                                e,
                                'plannedDate',
                                task.plannedDate === q.date ? null : q.date,
                              )
                            }
                          >
                            {q.label}
                          </button>
                        ))}
                      </span>
                    </div>
                  </section>
                  <section className="inspector-field">
                    <label>
                      <symbols.deadline aria-hidden="true" />
                      截止时间
                    </label>
                    <div className="inspector-date-control">
                      <DeadlineEditor
                        label="详情截止时间"
                        value={task.dueAt}
                        today={today}
                        onSave={value => {
                          setDateError('');
                          return onPatch('dueAt', value);
                        }}
                      />
                      <span
                        className="inspector-quick-dates"
                        role="group"
                        aria-label="快捷设置截止时间"
                      >
                        {deadlineQuick.map(q => (
                          <button
                            key={q.label}
                            type="button"
                            className={`inspector-quick-pill ${task.dueAt === q.date ? 'active' : ''}`}
                            onClick={e =>
                              void quickPatchDate(e, 'dueAt', task.dueAt === q.date ? null : q.date)
                            }
                          >
                            {q.label}
                          </button>
                        ))}
                      </span>
                    </div>
                    {task.status === 'open' && isDeadlineOverdue(task.dueAt, data.now) && (
                      <small
                        className="overdue"
                        data-overdue-tone={
                          presentation.overdueTone !== 'none' ? presentation.overdueTone : undefined
                        }
                      >
                        {presentation.overdueTone === 'stale'
                          ? '原定截止已过较久，可重新安排或先放一放'
                          : '已过原定截止，可重新安排'}
                      </small>
                    )}
                    {dateError && (
                      <small className="form-error" role="alert">
                        {dateError}
                      </small>
                    )}
                  </section>
                  <DependencyEditor key={task.id} task={task} onOpen={openRelated} />
                  <TagEditor task={task} onEdit={onEdit} />
                  <ItemArrangements task={task} canPlan={canPlan} />
                  <OwnershipControl task={task} />
                </div>
                {deadlineConstraint(index, task.id) && (
                  <p className="item-reason">{deadlineConstraint(index, task.id)}</p>
                )}
                {reviewing && <ReviewChangeSummary id={task.id} />}
                <details className="inspector-history">
                  <summary>实际时间与历史</summary>
                  <div className="date-facts">
                    <span>
                      实际开始 <strong>{dateTime(task.startedAt)}</strong>
                    </span>
                    <span>
                      实际完成 <strong>{dateTime(task.completedAt)}</strong>
                    </span>
                    <small>时间记录在“投入”，估计与调整在“复盘”。</small>
                  </div>
                </details>
              </>
            ) : (
              <p className="muted">临时记录在这里，想清楚后再拖到合适的位置。</p>
            )}
            <RelatedLinks task={task} onOpen={openRelated} />
            <ItemActivity id={node.id} />
            <BranchControls node={node} index={index} onSelect={selectChild} />
            {task && !pathContext && <LifecycleActions task={task} />}
          </>
        ) : tab === 'records' ? (
          <ItemEffort node={node} index={index} />
        ) : task ? (
          <ItemRetrospective task={task} />
        ) : (
          <p className="muted">选择一个事项查看它的估计、成果和调整。</p>
        )}
      </div>
    </aside>
  );
}

function ItemTimerControls({
  task,
  index,
  onStart,
  onStop,
}: {
  task: Task;
  index: OutlineIndex;
  onStart: () => Promise<unknown>;
  onStop: () => Promise<unknown>;
}) {
  const { data, run, dialog, busy } = useLiveJournal(),
    timer = data.timers.find(t => t.taskId === task.id),
    otherRunning = data.timers.some(t => !t.paused && t.taskId !== task.id),
    reason = blockedReason(index, task.id),
    estimate = estimateProgress(data.state, task.id);
  if (task.status !== 'open') return null;
  return (
    <>
      {timer ? (
        <div className="inspector-focus compact-timer">
          <div className="inspector-clock">
            <span>{timer.paused ? '计时暂停' : '本次投入'}</span>
            <strong>{timerText(timer.durationMs)}</strong>
          </div>
          <SessionStartControl sessionId={timer.sessionId} />
          {task.nextAction && (
            <p className="work-next-step">
              <span>下一步</span> {task.nextAction}
            </p>
          )}
          <div className="actions">
            <Button
              disabled={busy || (timer.paused && !!reason)}
              onClick={() =>
                quiet(
                  run({
                    type: timer.paused ? 'focus.resume' : 'focus.pause',
                    payload: { sessionId: timer.sessionId },
                  }),
                )
              }
            >
              {timer.paused ? <Play20Filled /> : <Pause20Filled />}
              {timer.paused ? '恢复' : '暂停'}
            </Button>
            {timer.paused && otherRunning && (
              <ParallelStart
                command={{ type: 'focus.resume', payload: { sessionId: timer.sessionId } }}
                disabled={!!reason}
                label={`并行计时 ${task.title}`}
              />
            )}
            <Button primary disabled={busy} onClick={() => quiet(onStop())}>
              <Stop20Filled />
              结束本次
            </Button>
          </div>
        </div>
      ) : (
        <div className="inspector-focus">
          <Button
            primary
            disabled={busy || !!reason}
            title={reason ?? undefined}
            onClick={() => quiet(onStart())}
          >
            <Play20Filled />
            {otherRunning ? '切换到此项' : `开始 ${data.state.settings.targetMinutes} 分钟`}
          </Button>
          {!task.startedAt && (
            <Button
              subtle
              className="icebreaker-start"
              disabled={busy || !!reason}
              title={reason ?? '先用 5 分钟破冰开始，不强迫做完'}
              onClick={() =>
                quiet(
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
              disabled={!!reason}
              label={`并行计时 ${task.title}`}
            />
          )}
        </div>
      )}
      {reason && <p className="item-reason">{reason}</p>}
      {estimate.exhausted && (
        <div className="estimate-exhausted">
          <span>
            估计已用尽 · 剩余待重估
            {estimate.overrun > 0 ? ` · 超出 ${minuteText(estimate.overrun * 60000)}` : ''}
          </span>
          <Button subtle onClick={() => dialog({ type: 'estimate', id: task.id })}>
            重新估计
          </Button>
        </div>
      )}
    </>
  );
}

function ItemEffort({ node, index }: { node: OutlineNode; index: OutlineIndex }) {
  const { data, dialog } = useWorkspaceJournal(),
    [scope, setScope] = useState<'own' | 'branch'>('own'),
    children = index.children.get(node.id) ?? [],
    ids = branchIds(index, node.id),
    stats = index.stats.get(node.id)!;
  const records = data.state.sessions
    .filter(s => (scope === 'own' ? s.taskId === node.id : s.taskId !== null && ids.has(s.taskId)))
    .slice()
    .sort((a, b) => (b.start ?? b.date).localeCompare(a.start ?? a.date));
  return (
    <section className="inspector-records">
      <div className="inspector-metrics effort-metrics">
        <div>
          <span>{isGroup(node.record as Task) ? '历史直接投入' : '本项累计'}</span>
          <strong>{minuteText(stats.ownMs)}</strong>
        </div>
        {children.length > 0 && (
          <div>
            <span>含子项合计</span>
            <strong>{minuteText(stats.totalMs)}</strong>
          </div>
        )}
      </div>
      <div className="record-tools">
        {children.length > 0 && (
          <label>
            记录范围
            <select
              aria-label="投入记录范围"
              value={scope}
              onChange={e => setScope(e.target.value as 'own' | 'branch')}
            >
              <option value="own">仅本项</option>
              <option value="branch">含全部子项</option>
            </select>
          </label>
        )}
        {!isGroup(node.record as Task) && (
          <Button onClick={() => dialog({ type: 'manual', taskId: node.id })}>补记本项投入</Button>
        )}
      </div>
      {records.length ? (
        records.map(r => (
          <article key={r.id}>
            <div>
              <strong>{data.state.tasks.find(t => t.id === r.taskId)?.title}</strong>
              <span>{minuteText(r.durationMs)}</span>
            </div>
            <small>
              {r.start
                ? `${localDate(r.start)} ${timeText(r.start)}–${r.end ? timeText(r.end) : '进行中'}`
                : `${r.date} · 未指定具体时间`}
            </small>
            <p>{r.summary || '尚未填写推进内容'}</p>
            <div className="actions">
              <Button subtle onClick={() => dialog({ type: 'summary', id: r.id })}>
                补充进展
              </Button>
              {r.status === 'ended' && (
                <Button subtle onClick={() => dialog({ type: 'manual', id: r.id })}>
                  校正
                </Button>
              )}
            </div>
          </article>
        ))
      ) : (
        <p className="inspector-empty">
          {isGroup(node.record as Task)
            ? '此范围没有历史投入记录。'
            : '此范围还没有投入记录。开始计时或补记后会显示在这里。'}
        </p>
      )}
    </section>
  );
}

function ItemRetrospective({ task }: { task: Task }) {
  const { data, dialog } = useWorkspaceJournal(),
    review = data.state.reviews.find(r => r.taskId === task.id),
    estimates = data.state.estimates.filter(e => e.taskId === task.id),
    notes = data.state.notes.filter(n => n.taskId === task.id);
  return (
    <section className="inspector-review">
      <EstimateFacts id={task.id} />
      {review ? (
        <>
          <h3>具体成果</h3>
          <p>{review.outcome || '尚未填写'}</p>
          <h3>差异与原因</h3>
          <p>{review.reason || '尚未填写'}</p>
          <h3>下次调整与收获</h3>
          <p>{review.adjustment || '尚未填写'}</p>
        </>
      ) : (
        <p className="muted">保留最初判断，再用实际投入调整接下来的安排。</p>
      )}
      <Button onClick={() => dialog({ type: 'review', id: task.id })}>记录复盘与调整</Button>
      {estimates.length > 0 && (
        <details className="inspector-history">
          <summary>剩余估计历史 · {estimates.length}</summary>
          {estimates.map(e => (
            <p key={e.id}>
              {localDate(e.createdAt)} · {e.remainingMinutes} 分钟
              <br />
              {e.reason}
            </p>
          ))}
        </details>
      )}
      {notes.length > 0 && (
        <details className="inspector-history">
          <summary>相关记录 · {notes.length}</summary>
          {notes.map(n => (
            <p key={n.id}>{n.text}</p>
          ))}
        </details>
      )}
    </section>
  );
}

function BranchControls({
  node,
  index,
  onSelect,
}: {
  node: OutlineNode;
  index: OutlineIndex;
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false),
    children = index.children.get(node.id) ?? [];
  return children.length > 0 ? (
    <details className="inspector-children" onToggle={e => setOpen(e.currentTarget.open)}>
      <summary>直接子项 · {children.length}</summary>
      {(open || children.length < 400) &&
        children.map(n => (
          <button key={n.id} onClick={() => onSelect(n.id)}>
            <ItemSymbol task={n.record as Task} />
            <span>{n.title}</span>
          </button>
        ))}
    </details>
  ) : null;
}
function ReviewChangeSummary({ id }: { id: string }) {
  const { data } = useWorkspaceJournal(),
    changes = reviewChanges(data.state, id);
  return (
    <p className="review-change-summary">
      {changes
        ? `自上次审视以来：新增 ${changes.created} 项、完成 ${changes.completed} 项、${changes.records} 条投入记录有变化。`
        : '尚无上次审视记录。'}
      <small>没有记录不表示没有推进。</small>
    </p>
  );
}

/** Reminder time and repetition are edited together, directly in this detail. */
function ItemArrangements({ task, canPlan }: { task: Task; canPlan: boolean }) {
  const { data } = useWorkspaceJournal(),
    reminder = effectiveItemReminder(task),
    review = !!task.reviewSchedule || data.state.itemReviews.some(r => r.itemId === task.id),
    [editing, setEditing] = useState(false);
  return (
    <>
      {canPlan && (
        <section className="inspector-field">
          <label>
            <symbols.week aria-hidden="true" />
            每周安排
          </label>
          <WorkRhythmEntry task={task} />
        </section>
      )}
      {editing ? (
        <ReminderScheduleEditor
          key={task.id}
          task={task}
          onClose={() => setEditing(false)}
          onSaved={() => setEditing(false)}
        />
      ) : (
        <section className="inspector-field item-reminder-control">
          <label>
            <symbols.reminder aria-hidden="true" />
            提醒
          </label>
          <button
            className="text-button"
            aria-label={reminder ? '编辑任务提醒' : '设置任务提醒'}
            disabled={!!task.deletedAt || task.archived}
            onClick={() => setEditing(true)}
          >
            {reminder
              ? `${new Date(reminder.snoozedUntil ?? reminder.at).toLocaleString('zh-CN')}${task.reminderRecurrence ? ' · 重复' : ''}`
              : '设置提醒与重复'}
          </button>
        </section>
      )}
      {task.recurrence && <RecurrenceControl task={task} />}{' '}
      {review && <ReviewScheduleEditor id={task.id} />}
      {(!review || !task.recurrence) && (
        <details className="inspector-more-arrangements">
          <summary>更多安排</summary>
          {!task.recurrence && <RecurrenceControl task={task} />}{' '}
          {!review && <ReviewScheduleEditor id={task.id} />}
        </details>
      )}
    </>
  );
}
function RelatedLinks({ task, onOpen }: { task: Task; onOpen: (id: string) => void }) {
  const { data } = useWorkspaceJournal(),
    note = task.itemType === 'note',
    items = useMemo(
      () => (note ? relatedTasks(data.state, task.id) : relatedNotes(data.state, task.id)),
      [data.state, task.id, note],
    );
  return (
    <section className="inspector-related">
      <h3>
        {note ? '关联任务' : '相关笔记'} <small>{items.length}</small>
      </h3>
      {items.length ? (
        items.map(item => (
          <button className="related-content-link" key={item.id} onClick={() => onOpen(item.id)}>
            {item.title}
            <span>查看 →</span>
          </button>
        ))
      ) : (
        <p className="muted">
          {note
            ? '还没有关联任务。可从笔记生成任务，或在笔记入口关联已有任务。'
            : '暂无相关笔记；任务下的笔记和显式关联会显示在这里。'}
        </p>
      )}
    </section>
  );
}

function GroupContents({ task, onOpen }: { task: Task; onOpen: (id: string) => void }) {
  const { data, navigate } = useWorkspaceJournal(),
    items = useMemo(
      () => scopeItems(data.state, task.id).filter(item => item.id !== task.id),
      [data.state, task.id],
    );
  const sections = [
    { name: '任务', module: 'projects', items: items.filter(isTask) },
    { name: '笔记', module: 'notes', items: items.filter(isNote) },
    {
      name: '提醒',
      module: 'reminders',
      items: items.filter(item => !!effectiveItemReminder(item)),
    },
  ];
  const openModule = (module: string) => {
    setContentScope(data.dataPath, task.id);
    navigate(module);
  };
  const empty = sections.filter(section => !section.items.length);
  return (
    <section className="group-content-summary" aria-label="分组内容概况">
      {sections
        .filter(section => section.items.length)
        .map(section => (
          <div key={section.module}>
            <h3>
              {section.name} <small>{section.items.length}</small>
            </h3>
            {section.items.slice(0, 6).map(item => (
              <button
                className="related-content-link"
                key={item.id}
                aria-label={`查看${section.name} ${item.title}`}
                onClick={() => onOpen(item.id)}
              >
                {item.title}
                <span>查看 →</span>
              </button>
            ))}
            <Button subtle onClick={() => openModule(section.module)}>
              查看此分组全部{section.name}
            </Button>
          </div>
        ))}
      {empty.length > 0 && (
        <div
          className="group-empty-kinds"
          role="group"
          aria-label={`此分组暂无${empty.map(section => section.name).join('、')}`}
        >
          <span>暂无</span>
          {empty.map(section => (
            <Button
              key={section.module}
              subtle
              aria-label={`查看此分组全部${section.name}`}
              onClick={() => openModule(section.module)}
            >
              {section.name} <small>0</small>
            </Button>
          ))}
        </div>
      )}
    </section>
  );
}
