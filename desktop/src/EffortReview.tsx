import { handEffort, mergeHandEffort } from '../core/hand-effort';
import { handTitle } from '../core/session-label';
import { useHandStore } from './hand-session';
import { HandWorkActions } from './HandWorkActions';
import { WeeklyAdjustments } from './WeeklyAdjustments';
import { completionLabels } from '../core/activity';
import React, { useContext, useEffect, useMemo, useState } from 'react';
import { UnassignedQueue } from './SessionAssignment';
import { ProjectReview } from './ProjectReview';
import { isInformation, isGroup } from '../core/item-kind';
import { effortReviewIndex, effortReviewStatus, overlayEffortReview } from '../core/effort-review';
import { periodEffortIndex, mergeEffortPeriods, weekRange } from '../core/review';
import { useWorkspaceJournal, Button, Empty, minuteText } from './ui';
import { branchIds } from '../core/outline';
import { EffortClockContext } from './JournalClock';
import { localDate, shiftDate, type Task } from '../core/types';

export function EffortReview() {
  const { data, dialog } = useWorkspaceJournal(),
    { session: hand } = useHandStore(data.dataPath),
    clock = useContext(EffortClockContext),
    week = weekRange(localDate(clock?.now ?? data.now));
  const [page, setPage] = useState({ key: '', limit: 60 });
  const [start, setStart] = useState(week.start),
    [end, setEnd] = useState(week.end),
    [filter, setFilter] = useState('all'),
    [project, setProject] = useState('all'),
    [tag, setTag] = useState('all'),
    [query, setQuery] = useState('');
  const history = useMemo(
    () => effortReviewIndex(data.state, start, end, true),
    [data.state, start, end],
  );
  const activeFallback = useMemo(
      () => data.state.sessions.filter(s => s.status !== 'ended'),
      [data.state.sessions],
    ),
    active = clock?.sessions ?? activeFallback;
  const model = useMemo(
    () => overlayEffortReview(history, active, start, end),
    [history, active, start, end],
  );
  const valid = !!start && !!end && start <= end,
    tree = model.tree;
  const scope = useMemo(
    () => (project === 'all' ? null : branchIds(tree, project)),
    [tree, project],
  );
  const base = useMemo(
    () =>
      data.state.tasks.filter(
        t =>
          (!isInformation(t) || isGroup(t)) &&
          (!scope || scope.has(t.id)) &&
          (tag === 'all' || t.tagIds?.includes(tag)) &&
          t.title.toLocaleLowerCase().includes(query.toLocaleLowerCase()),
      ),
    [data.state.tasks, scope, tag, query],
  );
  const ids = useMemo(() => new Set(base.map(t => t.id)), [base]),
    includeUnassigned = project === 'all' && tag === 'all' && !query;
  const handIds = useMemo(
    () =>
      new Set(
        project === 'all' && tag === 'all'
          ? data.state.sessions.flatMap(record =>
              record.handEntryId &&
              record.taskId === null &&
              handTitle(hand.list, record.handEntryId)
                .toLocaleLowerCase()
                .includes(query.toLocaleLowerCase())
                ? [record.handEntryId]
                : [],
            )
          : [],
      ),
    [data.state.sessions, project, tag, query, hand.list],
  );
  const handHistory = useMemo(
    () =>
      handEffort(
        data.state.sessions.filter(s => s.status === 'ended'),
        start,
        end,
      ).filter(row => handIds.has(row.id)),
    [data.state.sessions, start, end, handIds],
  );
  const handRows = useMemo(
    () =>
      mergeHandEffort(
        handHistory,
        handEffort(active, start, end).filter(row => handIds.has(row.id)),
      ),
    [handHistory, active, start, end, handIds],
  );
  const includes = (s: (typeof active)[number]) =>
    s.taskId === null
      ? s.handEntryId
        ? handIds.has(s.handEntryId)
        : includeUnassigned
      : ids.has(s.taskId);
  const historicalPeriod = useMemo(
    () =>
      periodEffortIndex(
        data.state.sessions.filter(s => s.status === 'ended' && includes(s)),
        start,
        end,
      ),
    [data.state.sessions, includeUnassigned, ids, start, end, handIds],
  );
  const stats = useMemo(
    () =>
      mergeEffortPeriods([
        historicalPeriod,
        periodEffortIndex(
          active.filter(s => includes(s)),
          start,
          end,
        ),
      ]),
    [historicalPeriod, active, includeUnassigned, ids, start, end, handIds],
  );
  const spent = (id: string) => model.spent.get(id) ?? 0;
  const completed = (t: Task) =>
    !isInformation(t) &&
    t.status === 'done' &&
    !!t.completedAt &&
    localDate(t.completedAt) >= start &&
    localDate(t.completedAt) <= end;
  const results = useMemo(() => {
    const written: Task[] = [],
      finished: Task[] = [],
      recorded: Task[] = [],
      done: Task[] = [],
      open: Task[] = [],
      handed: Task[] = [],
      cancelled: Task[] = [],
      unrecorded: Task[] = [];
    for (const task of valid ? base : []) {
      const ms = spent(task.id),
        outcome = model.projectLatest.get(task.id),
        didComplete = completed(task);
      if (!isGroup(task) && !ms) unrecorded.push(task);
      if (!ms && !outcome && !didComplete) continue;
      (outcome ? written : didComplete ? finished : recorded).push(task);
      if (didComplete) done.push(task);
      if (!isGroup(task) && task.status === 'open' && ms) open.push(task);
      if (task.status === 'handed-off') handed.push(task);
      if (task.status === 'cancelled') cancelled.push(task);
    }
    return {
      all: [...written, ...finished, ...recorded],
      done,
      open,
      'handed-off': handed,
      cancelled,
      unrecorded,
    };
  }, [valid, base, model.spent, model.projectLatest, start, end]);
  const tasks = results[filter as keyof typeof results],
    shownHand = filter === 'all' || filter === 'open' ? handRows : [];
  const pageKey = JSON.stringify([start, end, filter, project, tag, query]),
    limit = page.key === pageKey ? page.limit : 60;
  useEffect(() => setPage({ key: pageKey, limit: 60 }), [pageKey]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const scopeOptions = useMemo(
    () =>
      filtersOpen
        ? tree.ordered.map(n => (
            <option key={n.id} value={n.id}>
              {history.fullPaths.get(n.id)}
            </option>
          ))
        : null,
    [tree, history.fullPaths, filtersOpen],
  );
  const activeFilters = [
    project !== 'all' ? (history.fullPaths.get(project) ?? '指定范围') : null,
    tag !== 'all' ? (data.state.tags.find(t => t.id === tag)?.name ?? '指定标签') : null,
    query.trim() || null,
  ].filter(Boolean);
  const completedTasks = results.done;
  const today = localDate(data.now);
  const periods = [
    ['今天', today, today],
    ['本周', week.start, week.end],
    ['上周', shiftDate(week.start, -7), shiftDate(week.end, -7)],
    ['近 30 天', shiftDate(today, -29), today],
  ] as const;
  return (
    <section className="page review-page">
      <header className="page-header">
        <h1 tabIndex={-1}>这段时间，推进了什么</h1>
      </header>
      <div className="review-controls">
        <div className="range-toolbar" role="group" aria-label="复盘时间范围">
          {periods.map(([label, from, to]) => (
            <Button
              key={label}
              subtle
              aria-pressed={start === from && end === to}
              onClick={() => {
                setStart(from);
                setEnd(to);
              }}
            >
              {label}
            </Button>
          ))}
          <details className="review-range-details">
            <summary aria-label="自定义日期范围">
              {start || '开始日期'} 至 {end || '结束日期'}
            </summary>
            <div className="review-range-inputs">
              <label>
                从{' '}
                <input
                  aria-label="回顾开始日期"
                  type="date"
                  value={start}
                  onChange={e => setStart(e.target.value)}
                />
              </label>
              <label>
                到{' '}
                <input
                  aria-label="回顾结束日期"
                  type="date"
                  value={end}
                  onChange={e => setEnd(e.target.value)}
                />
              </label>
            </div>
          </details>
        </div>
        <details
          className="review-filter-details"
          open={filtersOpen}
          onToggle={e => setFiltersOpen(e.currentTarget.open)}
        >
          <summary>{activeFilters.length ? `筛选 · ${activeFilters.join('、')}` : '筛选'}</summary>
          {filtersOpen && (
            <div className="review-filters">
              <label>
                项目或事项范围
                <select
                  aria-label="回顾范围"
                  value={project}
                  onChange={e => setProject(e.target.value)}
                >
                  <option value="all">全部事项</option>
                  {scopeOptions}
                </select>
              </label>
              <label>
                标签
                <select aria-label="回顾标签" value={tag} onChange={e => setTag(e.target.value)}>
                  <option value="all">全部标签</option>
                  {data.state.tags.map(t => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                事项名称
                <input
                  aria-label="回顾事项名称"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="输入名称"
                />
              </label>
              {activeFilters.length > 0 && (
                <Button
                  subtle
                  onClick={() => {
                    setTag('all');
                    setProject('all');
                    setQuery('');
                  }}
                >
                  清除筛选
                </Button>
              )}
            </div>
          )}
        </details>
      </div>
      {!valid ? (
        <p role="alert">请选择有效的开始和结束日期。</p>
      ) : (
        <>
          <div className="review-summary">
            <span>
              <strong>{results.all.length + handRows.length}</strong> 件有推进
            </span>
            {completedTasks.length > 0 && (
              <span>
                <strong>{completedTasks.length}</strong> 件事期间完成
              </span>
            )}
            {stats.coveredMs > 0 && (
              <span title="重叠时间只计一次">
                <strong>{minuteText(stats.coveredMs)}</strong> 实际占用
              </span>
            )}
            {stats.unplacedMs > 0 && (
              <span>
                <strong>{minuteText(stats.unplacedMs)}</strong> 未指定时段
              </span>
            )}
            {stats.cumulativeMs > stats.coveredMs + stats.unplacedMs && (
              <span title="每件事分别统计，包括没有具体时段的补记">
                <strong>{minuteText(stats.cumulativeMs)}</strong> 含并行累计
              </span>
            )}
          </div>
          <details className="review-accounting">
            <summary>
              统计口径与完成归属
              {stats.unplacedMs > 0 ? ` · ${minuteText(stats.unplacedMs)} 未指定时段` : null}
            </summary>
            <p className="muted">
              累计记录时长 {minuteText(stats.cumulativeMs)}，并行事项分别累计。去重时间覆盖{' '}
              {minuteText(stats.coveredMs)}
              ，把所有有起止时间的片段合并，相同时段只计一次，不能相加来代表一天经过的时间。
              {stats.unplacedMs > 0 &&
                `${minuteText(stats.unplacedMs)} 补记未指定时间，不计入去重覆盖。`}
              没有记录不表示没有推进。
            </p>
            <p className="muted">
              {results.open.length} 件未完成事项有投入，{completedTasks.length} 件事期间完成。
            </p>
            <p className="completion-breakdown" aria-label="期间完成归属">
              {Object.entries(completionLabels).map(([key, label]) => (
                <span key={key}>
                  {label} {completedTasks.filter(t => (t.completionBy ?? 'unknown') === key).length}{' '}
                  件　
                </span>
              ))}
            </p>
          </details>
          {start === week.start &&
            end === week.end &&
            project === 'all' &&
            tag === 'all' &&
            !query && <WeeklyAdjustments />}
          {includeUnassigned && <UnassignedQueue start={start} end={end} />}
          {shownHand.length > 0 && (
            <section className="hand-effort-review" aria-label="手头记录投入">
              <h2>手头在做</h2>
              {shownHand.map(row => (
                <article className="review-row" key={row.id} data-hand-entry-id={row.id}>
                  <div className="review-title">
                    <strong>{handTitle(hand.list, row.id)}</strong>
                    <span>手头记录</span>
                  </div>
                  <p className={row.summary ? 'review-outcome' : 'review-outcome muted'}>
                    {row.summary || '本期推进内容尚未填写。'}
                  </p>
                  <div className="review-row-foot">
                    <span>
                      本期投入 <strong>{minuteText(row.durationMs)}</strong>
                    </span>
                    <HandWorkActions id={row.id} summaryId={row.lastSession.id} />
                  </div>
                </article>
              ))}
            </section>
          )}
          <ProjectReview start={start} end={end} ids={ids} model={model} />
          <div className="section-toolbar">
            <div className="segmented" role="group" aria-label="推进状态">
              {(
                [
                  ['all', '全部推进'],
                  ['done', '期间完成'],
                  ['open', '有投入未完成'],
                  ['handed-off', '已交接（关闭）'],
                  ['cancelled', '已取消'],
                  ['unrecorded', '未记录投入'],
                ] as const
              )
                .filter(
                  ([v]) =>
                    !['handed-off', 'cancelled'].includes(v) ||
                    filter === v ||
                    results[v].length > 0,
                )
                .map(([v, label]) => (
                  <button
                    key={v}
                    className={filter === v ? 'active' : ''}
                    aria-pressed={filter === v}
                    onClick={() => setFilter(v)}
                  >
                    {label}
                  </button>
                ))}
            </div>
          </div>
          <p className="muted review-result-count" role="status">
            {tasks.length > limit
              ? `已显示 ${limit} / ${tasks.length} 件；统计包含全部结果。`
              : `共 ${tasks.length + shownHand.length} 件`}
          </p>
          <div className="review-results">
            {tasks.length ? (
              tasks.slice(0, limit).map(t => {
                const progress = model.progress.get(t.id)!,
                  outcome = model.projectLatest.get(t.id),
                  ms = spent(t.id);
                return (
                  <article className="review-row" key={t.id}>
                    <div className="review-title">
                      <div>
                        <span className="project-crumb" title={model.paths.get(t.id)}>
                          {model.paths.get(t.id)}
                        </span>
                        <button
                          className="task-link"
                          onClick={() => dialog({ type: 'detail', id: t.id })}
                        >
                          {t.title}
                        </button>
                      </div>
                      <span>
                        {t.deletedAt ? '回收站 · ' : ''}
                        {effortReviewStatus(t, start, end)}
                      </span>
                    </div>
                    <p className={outcome ? 'review-outcome' : 'review-outcome muted'}>
                      {outcome || (ms > 0 ? '本期推进内容尚未填写。' : '本期未记录投入。')}
                    </p>
                    <div className="review-row-foot">
                      <span>
                        本期投入 <strong>{minuteText(ms)}</strong>
                      </span>
                      {!isGroup(t) && (
                        <>
                          <Button subtle onClick={() => dialog({ type: 'review', id: t.id })}>
                            复盘与调整
                          </Button>
                          <details className="review-adjustments">
                            <summary>估计与安排</summary>
                            <div className="review-numbers">
                              <span>
                                初始估计{' '}
                                {progress.initial === null ? '未记录' : `${progress.initial} 分钟`}{' '}
                                · 累计已投入 {minuteText(progress.spent * 60000)}
                              </span>
                              <span>
                                剩余{' '}
                                {progress.exhausted
                                  ? '待重估'
                                  : progress.remaining === null
                                    ? '未估计'
                                    : minuteText(progress.remaining * 60000)}{' '}
                                · 当前预计总投入{' '}
                                {progress.total === null
                                  ? '待估计'
                                  : minuteText(progress.total * 60000)}
                              </span>
                            </div>
                            {!t.deletedAt && (
                              <div className="actions">
                                <Button subtle onClick={() => dialog({ type: 'plan', id: t.id })}>
                                  修改计划
                                </Button>
                                <Button
                                  subtle
                                  onClick={() => dialog({ type: 'estimate', id: t.id })}
                                >
                                  调整剩余
                                </Button>
                                {t.status === 'open' && (
                                  <>
                                    <Button
                                      subtle
                                      onClick={() => dialog({ type: 'task', parentId: t.id })}
                                    >
                                      拆分事项
                                    </Button>
                                    <Button
                                      subtle
                                      onClick={() =>
                                        dialog({
                                          type: 'state',
                                          id: t.id,
                                          action: t.availability === 'paused' ? 'resume' : 'pause',
                                        })
                                      }
                                    >
                                      {t.availability === 'paused' ? '恢复事项' : '暂停事项'}
                                    </Button>
                                  </>
                                )}
                              </div>
                            )}
                          </details>
                        </>
                      )}
                    </div>
                  </article>
                );
              })
            ) : shownHand.length ? null : (
              <Empty
                title={
                  filter === 'unrecorded'
                    ? '此范围的事项都有投入记录'
                    : '这段时间没有符合条件的记录'
                }
                text="可以调整日期或筛选范围。"
              />
            )}
          </div>
          {tasks.length > limit && (
            <Button onClick={() => setPage({ key: pageKey, limit: limit + 60 })}>
              显示更多（还有 {tasks.length - limit} 件）
            </Button>
          )}
        </>
      )}
    </section>
  );
}
