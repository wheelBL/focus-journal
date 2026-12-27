import { outlineIndex, outlinePath, type OutlineIndex } from '../core/outline';
import { blockedReason } from '../core/item-state';
import { reviewQueue } from '../core/item-reviews';
import { rhythmOn, workRows } from '../core/work-plan';
import { useHandSession } from './hand-session';
import { SessionStartControl } from './SessionStart';
import { FocusFinish } from './FocusFinish';
import { TodayChoice, TodayWorkPlan, Yesterday } from './WorkPlan';
import React, { useMemo, useState } from 'react';
import { Clock20Regular, Calendar24Regular, Sparkle20Regular } from '@fluentui/react-icons';
import { symbols } from './TaskSymbols';
import { latestEndedSession, localDate, sessionMsOnDate, type Session } from '../core/types';
import { recurringEvents } from '../core/recurrence';
import { isEvent, isNote, isTask } from '../core/item-kind';
import { todayCandidates } from '../core/today';
import { ParallelStart } from './ParallelStart';
import { todayCapacity, triageQueues } from '../core/triage';
import { useLiveJournal, useWorkspaceJournal, Button, minuteText, timerText } from './ui';
import { SemanticCapture } from './SemanticCapture';
import { FocusHint } from './TimerDock';
import { UnassignedTimerCard, UnassignedQueue } from './SessionAssignment';
import { TaskCard } from './TaskCard';
import { DateNav, JournalRow, SessionRow } from './TodayTimeline';
import { TodayProgress } from './TodayProgress';
import { NowDoing } from './NowDoing';
import { timeText } from './ui';

export function Today() {
  const { data, date, dialog, navigate } = useWorkspaceJournal();
  const { state, timers } = data,
    isToday = date === localDate(data.now);
  const index = useMemo(() => outlineIndex(state), [state]);
  const model = useMemo(
    () => (isToday ? todayCandidates(state, data.now, index) : null),
    [isToday, state, index, Math.floor(Date.parse(data.now) / 60000)],
  );
  const hand = useHandSession(data.dataPath);
  const [showSuggestions, setSuggestions] = useState(false);
  const rows = useMemo(
    () => (isToday ? workRows(state, date, index, 'today') : []),
    [isToday, state, date, index],
  );
  const planIds = useMemo(() => new Set(rows.map(row => row.task.id)), [rows]);
  const hiddenHandIds = useMemo(() => {
    const ids = new Set(
      state.tasks
        .filter(
          task =>
            task.handEntryId &&
            (planIds.has(task.id) ||
              task.status === 'done' ||
              task.status === 'handed-off' ||
              task.status === 'cancelled' ||
              task.archived ||
              task.deletedAt),
        )
        .map(task => task.handEntryId!),
    );
    for (const session of state.sessions)
      if (session.status !== 'ended' && session.handEntryId) ids.add(session.handEntryId);
    return ids;
  }, [state.tasks, state.sessions, planIds]);
  const activeIds = useMemo(
    () => new Set(timers.flatMap(timer => (timer.taskId ? [timer.taskId] : []))),
    [timers],
  );
  const visiblePlan = rows.filter(({ task }) => !activeIds.has(task.id));
  const visibleHandIds = useMemo(
    () =>
      new Set(
        hand.list?.entries.filter(entry => !hiddenHandIds.has(entry.id)).map(entry => entry.id),
      ),
    [hand.list, hiddenHandIds],
  );
  const hasHand = visibleHandIds.size > 0;
  const hasPlan = visiblePlan.some(
    ({ task, closed }) =>
      !closed &&
      task.status !== 'done' &&
      !(task.plannedDate && task.plannedDate > date) &&
      !task.dependencyPlan?.predecessors.some(
        edge => state.tasks.find(t => t.id === edge.id)?.status !== 'done',
      ),
  );
  const suggestions = useMemo(() => {
    if (!model || timers.length || hasPlan || (!hand.list && !hand.readFailed)) return [];
    const candidates = model.available.filter(
      task =>
        task.id !== 'inbox' &&
        !planIds.has(task.id) &&
        !(task.handEntryId && visibleHandIds.has(task.handEntryId)) &&
        !rhythmOn(task, date) &&
        !task.workDays?.some(choice => choice.date === date && choice.minutes === null),
    );
    const started = candidates.filter(task => task.startedAt);
    if (started.length) return started.slice(0, hasHand ? 2 : 1);
    const next = model.next && candidates.find(task => task.id === model.next!.id);
    return next ? [next] : candidates.slice(0, 1);
  }, [
    model,
    timers.length,
    hasPlan,
    hasHand,
    visibleHandIds,
    hand.list,
    hand.readFailed,
    planIds,
    date,
  ]);
  const history = useMemo(() => {
    const state = data.state;
    return [
      ...[
        ...state.notes,
        ...[
          ...state.tasks.filter(t => isNote(t) && !t.deletedAt && !t.archived),
          ...recurringEvents(state.tasks, date, date),
        ].map(t => ({
          id: t.id,
          kind: isEvent(t) ? ('event' as const) : ('note' as const),
          text: t.title,
          taskId: t.id,
          createdAt: isEvent(t)
            ? t.eventAt!.length === 10
              ? `${t.eventAt}T00:00:00`
              : t.eventAt!
            : t.createdAt,
        })),
      ]
        .filter(n => localDate(n.createdAt) === date)
        .map(n => ({ id: n.id, at: n.createdAt, note: n, session: null as Session | null })),
      ...state.sessions
        .filter(s => s.status === 'ended' && sessionMsOnDate(s, date) > 0)
        .map(s => ({ id: s.id, at: s.start ?? `${s.date}T23:59:00`, note: null, session: s })),
    ].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }, [data.state, date]);
  const dueReviews = useMemo(
    () => (isToday ? reviewQueue(state, date) : []),
    [state, isToday, date],
  );
  const triage = useMemo(
    () => (isToday ? triageQueues(state, data.now, index) : null),
    [isToday, state, data.now, index],
  );
  const capacity = useMemo(
    () => (isToday ? todayCapacity(visiblePlan, state.settings.targetMinutes) : null),
    [isToday, visiblePlan, state.settings.targetMinutes],
  );
  const continuation = model && suggestions.length > 0 && (!hasHand || showSuggestions) && (
    <section className="today-now today-next" aria-label="当前执行">
      <div className="today-section-heading">
        <h2>建议继续</h2>
      </div>
      {suggestions.map(task => (
        <TaskCard
          key={task.id}
          task={task}
          index={model.index}
          previousSession={latestEndedSession(
            state.sessions,
            session => session.taskId === task.id && session.durationMs > 0,
          )}
        />
      ))}
    </section>
  );
  return (
    <section className="page today-page execution-home" onPointerDownCapture={holdComposer}>
      <header className="page-header">
        <div className="today-day">
          <h1>
            {isToday ? (
              <symbols.today className="today-sun" aria-hidden="true" />
            ) : (
              <Calendar24Regular aria-hidden="true" />
            )}
            {isToday ? '今日' : '当日进展'}
          </h1>
          <DateNav />
        </div>
        <div className="header-actions">
          {model && (
            <Button
              subtle
              title="AI 帮我理清优先级"
              aria-label="AI 帮我理清优先级"
              data-operation-entry="today.ai-priorities"
              onClick={() => dialog({ type: 'ai', purpose: 'priorities' })}
            >
              <Sparkle20Regular />
              理清优先级
            </Button>
          )}
          {state.deletedSessions.length > 0 && (
            <Button
              subtle
              className="deleted-effort-entry"
              title="查看与恢复已删除投入"
              onClick={() => dialog({ type: 'deleted-effort' })}
            >
              <symbols.trash aria-hidden="true" />
              <span>已删除投入 ({state.deletedSessions.length})</span>
            </Button>
          )}
          <Button subtle onClick={() => dialog({ type: 'manual' })}>
            <Clock20Regular />
            补记时间
          </Button>
        </div>
        {model && <TodayCapture index={model.index} />}
      </header>
      {isToday && (
        <>
          {triage && triage.overdue.length > 0 && (
            <div className="today-triage-banner" role="region" aria-label="逾期待整理">
              <span>有 {triage.overdue.length} 项较早的截止待重新安排</span>
              <Button subtle onClick={() => dialog({ type: 'triage', triageQueue: 'overdue' })}>
                花 1 分钟整理
              </Button>
            </div>
          )}
          {capacity && capacity.count > 0 && (
            <div
              className={`today-capacity-bar${capacity.overloaded ? ' overloaded' : ''}`}
              aria-label="今日负荷"
            >
              <div className="today-capacity-head">
                <span>
                  今日已排 {capacity.count} 项 · 约 {minuteText(capacity.estimatedMinutes * 60000)}{' '}
                  / 4 小时
                </span>
                {capacity.overloaded && <span>今天排得较满，少留 1–2 件更容易全部完成</span>}
              </div>
              <div className="today-capacity-track" aria-hidden="true">
                <div
                  className="today-capacity-fill"
                  style={{
                    width: `${Math.min(100, Math.round((capacity.estimatedMinutes / capacity.maxMinutes) * 100))}%`,
                  }}
                />
              </div>
            </div>
          )}
          {model && (
            <>
              <div
                className={`today-execution${timers.length ? ' today-working' : ''}${!hasHand && suggestions.length ? ' suggest-first' : ''}`}
              >
                {timers.length > 0 && (
                  <section className="today-now" aria-label="当前执行">
                    <div className="today-section-heading">
                      <h2>{timers.every(timer => timer.paused) ? '已暂停的计时' : '当前计时'}</h2>
                    </div>
                    <LiveTimers index={model.index} />
                    <FocusHint count={timers.filter(timer => !timer.paused).length} />
                  </section>
                )}
                <FocusFinish />
                <TodayWorkPlan rows={visiblePlan} index={model.index} />
                {!hasHand && continuation}
                <NowDoing key={data.dataPath} dataPath={data.dataPath} hiddenIds={hiddenHandIds} />
                {hasHand && suggestions.length > 0 && (
                  <Button
                    subtle
                    aria-expanded={showSuggestions}
                    onClick={() => setSuggestions(open => !open)}
                  >
                    {showSuggestions ? '收起其他任务' : '看看其他可继续的任务'}
                  </Button>
                )}
                {hasHand && continuation}
                {!timers.length &&
                  !visiblePlan.length &&
                  !hasHand &&
                  !suggestions.length &&
                  hand.list && (
                    <div className="actions">
                      <Button subtle onClick={() => navigate('projects')}>
                        去任务列表
                      </Button>
                    </div>
                  )}
              </div>
              <Yesterday index={model.index} />
            </>
          )}
          {dueReviews.length > 0 && (
            <div className="today-planning-tools">
              <div className="today-review-entry" aria-label="待回顾事项">
                <span>{dueReviews.length} 项需要重新判断</span>
                <Button
                  subtle
                  aria-label="打开需要重新判断的事项"
                  onClick={() => {
                    try {
                      window.sessionStorage.setItem('review-tab', 'items');
                      window.sessionStorage.setItem('review-queue-request', 'due');
                    } catch {}
                    navigate('review');
                  }}
                >
                  打开事项审视 →
                </Button>
              </div>
            </div>
          )}
        </>
      )}
      <TodayProgress date={date} />
      <UnassignedQueue />
      <details
        className="today-history"
        aria-label="今日时间线"
        key={date}
        open={!isToday || undefined}
      >
        <summary>
          <strong>{isToday ? '今日时间线' : '当日时间线'}</strong>
          <span className="muted"> · {history.length} 条记录</span>
        </summary>
        <div className="journal">
          {history.map(item => (
            <JournalRow
              key={item.id}
              time={
                item.note?.kind === 'event' &&
                state.tasks.find(t => t.id === item.id)?.eventAt?.length === 10
                  ? '全天'
                  : item.session && !item.session.start
                    ? '补记'
                    : timeText(item.at)
              }
            >
              {item.note ? (
                <div className={`note-entry ${item.note.kind === 'migration' ? 'migration' : ''}`}>
                  <strong>
                    {item.note.kind === 'event'
                      ? '事件'
                      : item.note.kind === 'migration'
                        ? '迁移'
                        : '笔记'}
                  </strong>
                  {item.note.taskId ? (
                    <button
                      className="task-link"
                      onClick={() => dialog({ type: 'detail', id: item.note!.taskId! })}
                    >
                      {item.note.text}
                    </button>
                  ) : (
                    <span>{item.note.text}</span>
                  )}
                </div>
              ) : (
                <SessionRow session={item.session!} />
              )}
            </JournalRow>
          ))}
          {!history.length && (
            <p className="muted">还没有时间线记录。结束计时后会自动出现在这里，也可以补记投入。</p>
          )}
        </div>
      </details>
    </section>
  );
}

// Only running clock faces need the per-second overlay. The journal and capture retain their DOM.
function LiveTimers({ index }: { index: OutlineIndex }) {
  const { data, run, busy } = useLiveJournal();
  const hand = useHandSession(data.dataPath);
  const titles = useMemo(
    () =>
      new Map(
        [...(hand.list?.formerTitles ?? []), ...(hand.list?.entries ?? [])].map(entry => [
          entry.id,
          entry.text,
        ]),
      ),
    [hand.list],
  );
  const handIds = useMemo(
    () =>
      new Map(
        data.state.sessions
          .filter(item => item.handEntryId)
          .map(item => [item.id, item.handEntryId!]),
      ),
    [data.state.sessions],
  );
  const running = data.timers.filter(timer => !timer.paused);
  const [selected, setSelected] = useState<string>();
  const chosen = data.timers.find(t => t.sessionId === selected);
  // Keep the same controls under the pointer when pausing the last running timer.
  const previous = React.useRef<string | undefined>(undefined);
  const main =
    chosen && !chosen.paused
      ? chosen
      : (running.at(-1) ??
        data.timers.find(timer => timer.sessionId === previous.current) ??
        data.timers.at(-1));
  React.useLayoutEffect(() => {
    previous.current = main?.sessionId;
    if (selected && main?.sessionId !== selected) setSelected(undefined);
  }, [main?.sessionId, selected]);
  if (!main) return null;
  const ordered = [main, ...data.timers.filter(timer => timer !== main)];
  return (
    <>
      {ordered.map(timer => {
        const task = timer.taskId
          ? (index.nodes.get(timer.taskId)?.record as import('../core/types').Task | undefined)
          : undefined;
        const title = task?.title ?? titles.get(handIds.get(timer.sessionId) ?? '') ?? '未关联事项';
        const id = timer.sessionId;
        if (timer !== main) {
          const resume = { type: 'focus.resume', payload: { sessionId: id } };
          return (
            <div className="secondary-session" key={id}>
              {timer.paused ? (
                <span className="task-link" title={title}>
                  {title}
                </span>
              ) : (
                <button
                  type="button"
                  className="task-link"
                  title="展开计时器"
                  onClick={() => setSelected(id)}
                >
                  {title}
                </button>
              )}
              {timer.recovered ? (
                <small className="recovery-notice" title="休眠或关闭期间不计时，恢复后将继续计时">
                  已恢复 · 暂停中
                </small>
              ) : (
                <small>{timer.paused ? '已暂停' : '并行中'}</small>
              )}
              <strong>{timerText(timer.durationMs)}</strong>
              <SessionStartControl sessionId={id} compact />
              <Button
                subtle
                disabled={busy}
                aria-label={(timer.paused ? '恢复 ' : '暂停 ') + title}
                onClick={() => {
                  setSelected(undefined);
                  void run(
                    timer.paused ? resume : { type: 'focus.pause', payload: { sessionId: id } },
                  ).catch(() => {});
                }}
              >
                {timer.paused ? '恢复' : '暂停'}
              </Button>
              {timer.paused && running.length > 0 && (
                <ParallelStart command={resume} disabled={busy} label={'并行恢复 ' + title} />
              )}
              <Button
                subtle
                disabled={busy}
                aria-label={'结束 ' + title}
                onClick={() =>
                  void run({ type: 'focus.stop', payload: { sessionId: id } }).catch(() => {})
                }
              >
                结束
              </Button>
            </div>
          );
        }
        return (
          <div className="today-timer" key={id}>
            {task ? (
              <TaskCard task={task} index={index} />
            ) : (
              <UnassignedTimerCard
                timer={timer}
                title={title === '未关联事项' ? undefined : title}
              />
            )}
          </div>
        );
      })}
    </>
  );
}

// Blurring an empty composer on mouse-down would move the row before mouse-up.
// Keep this gesture's geometry until the browser dispatches the click.
function holdComposer(event: React.PointerEvent<HTMLElement>) {
  const field = event.currentTarget.querySelector<HTMLElement>('.today-capture:focus-within');
  if (!field || field.contains(event.target as Node) || field.hasAttribute('data-hold')) return;
  field.setAttribute('data-hold', '');
  const controller = new window.AbortController();
  const options = { capture: true, signal: controller.signal };
  const clear = () => {
    controller.abort();
    field.removeAttribute('data-hold');
  };
  window.addEventListener('pointerup', () => window.setTimeout(clear, 0), options);
  window.addEventListener('pointercancel', clear, options);
  window.addEventListener('blur', clear, { signal: controller.signal });
  window.addEventListener('pointerdown', clear, options);
}

function TodayCapture({ index }: { index: OutlineIndex }) {
  const { data, run, busy } = useWorkspaceJournal();
  const [savedId, setSavedId] = useState<string>();
  const saved = savedId ? data.state.tasks.find(task => task.id === savedId) : undefined;
  const timer = data.timers.find(t => t.taskId === savedId);
  const available = saved && isTask(saved) && !blockedReason(index, saved.id);
  const parent = saved?.parentId
    ? outlinePath(index, saved.parentId)
        .map(node => node.title)
        .join(' / ')
    : '不分组';
  const start = () => {
    if (!saved || timer || busy || !available) return;
    void run({ type: 'focus.start', payload: { taskId: saved.id, skipEstimate: true } }).catch(
      () => {},
    );
  };
  return (
    <div className="today-capture">
      <SemanticCapture
        compact
        data={data}
        run={run}
        storageKey={`journal.today-capture.${data.dataPath}`}
        showDefaultDestination={!saved}
        onSaved={result => setSavedId(result.commandResult?.createdItemIds[0])}
      />
      {saved && !saved.deletedAt && (
        <div className="capture-receipt">
          <p role="status">
            「{saved.title}」已保存到{parent}
            {isEvent(saved) && ' · 可在日历查看'}
          </p>
          <Button subtle aria-label="收起保存结果" onClick={() => setSavedId(undefined)}>
            收起
          </Button>
          {available && (
            <div className="actions">
              <Button disabled={busy || !!timer} onClick={start}>
                {timer ? (timer.paused ? '已暂停' : '正在计时') : '开始这项任务'}
              </Button>
              {!timer && data.timers.some(t => !t.paused) && (
                <ParallelStart
                  command={{
                    type: 'focus.start',
                    payload: { taskId: saved.id, skipEstimate: true },
                  }}
                  label={'并行计时 ' + saved.title}
                />
              )}
              <TodayChoice task={saved} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
