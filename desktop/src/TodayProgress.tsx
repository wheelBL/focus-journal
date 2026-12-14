import { CheckmarkCircle20Regular } from '@fluentui/react-icons';
import { handTitle } from '../core/session-label';
import { useHandStore } from './hand-session';
import { HandWorkActions } from './HandWorkActions';
import { completionLabels } from '../core/activity';
import React, { useContext, useMemo, useState } from 'react';
import { dayProgress, mergeDayProgress } from '../core/today';
import { periodEffortIndex, mergeEffortPeriods } from '../core/review';
import { useWorkspaceJournal, Button, minuteText } from './ui';
import { ClockContext } from './JournalClock';

export function TodayProgress({ date }: { date: string }) {
  const { data, dialog } = useWorkspaceJournal(),
    { session: hand } = useHandStore(data.dataPath),
    clock = useContext(ClockContext),
    [expanded, setExpanded] = useState(false);
  const history = useMemo(() => {
    const sessions = data.state.sessions.filter(s => s.status === 'ended'),
      ranks = new Map(data.state.sessions.map((s, i) => [s.id, i]));
    return {
      ranks,
      rows: dayProgress({ ...data.state, sessions }, date, ranks),
      period: periodEffortIndex(sessions, date, date),
      tasks: new Map(data.state.tasks.map(t => [t.id, t])),
      active: data.state.sessions.filter(s => s.status !== 'ended'),
    };
  }, [data.state, date]);
  const active = clock?.sessions ?? history.active;
  const live = useMemo(() => {
    const ids = new Set(active.map(s => s.taskId)),
      tasks = [...ids].flatMap(id => (id && history.tasks.has(id) ? [history.tasks.get(id)!] : []));
    return {
      rows: dayProgress({ ...data.state, tasks, sessions: active }, date, history.ranks),
      period: periodEffortIndex(active, date, date),
    };
  }, [active, history, data.state, date]);
  const rows = useMemo(() => mergeDayProgress(history.rows, live.rows), [history, live]);
  const stats = useMemo(() => mergeEffortPeriods([history.period, live.period]), [history, live]),
    completed = rows.filter(r => r.completed).length;
  const ownership = Object.entries(completionLabels)
    .map(([by, label]) => ({
      by,
      label,
      count: rows.filter(r => r.completed && (r.task?.completionBy ?? 'unknown') === by).length,
    }))
    .filter(item => item.count);
  if (!rows.length) return null;
  return (
    <section className="today-progress" aria-label="今日进展">
      <div className="today-section-heading">
        <h2>
          <CheckmarkCircle20Regular aria-hidden="true" />
          推进了什么
        </h2>
        <div className="today-progress-stats">
          <span>
            推进 <strong>{rows.filter(r => r.task || r.handEntryId).length}</strong> 件
          </span>
          {completed > 0 && (
            <span>
              完成 <strong>{completed}</strong> 件
            </span>
          )}
          {stats.cumulativeMs > 0 && (
            <span title="各事项投入分别累计，包含并行记录">
              总时长 <strong>{minuteText(stats.cumulativeMs)}</strong>
            </span>
          )}
          {stats.coveredMs >= 1000 &&
            minuteText(stats.cumulativeMs) !== minuteText(stats.coveredMs) && (
              <span title="仅计算有起止时间的记录，并合并重叠时段；不包含未指定时间的投入">
                实际占用 <strong>{minuteText(stats.coveredMs)}</strong>
              </span>
            )}
          {stats.unplacedMs > 0 && (
            <span className="muted">含 {minuteText(stats.unplacedMs)} 未指定时段</span>
          )}
        </div>
      </div>
      {completed > 0 && (
        <p className="muted completion-breakdown" aria-label="今日完成归属">
          {ownership.map(({ by, label, count }) => (
            <span key={by}>
              {label} {count} 件　
            </span>
          ))}
        </p>
      )}
      {(expanded ? rows : rows.slice(0, 3)).map(row => (
        <article
          className="today-progress-row"
          data-progress-id={
            row.task?.id ?? (row.handEntryId ? `hand:${row.handEntryId}` : 'unassigned')
          }
          key={row.task?.id ?? (row.handEntryId ? `hand:${row.handEntryId}` : 'unassigned')}
        >
          <span className={`progress-status ${row.completed ? 'done' : ''}`}>
            {row.completed
              ? row.task?.completionBy === 'other'
                ? '他人完成'
                : row.task?.completionBy === 'shared'
                  ? '共同完成'
                  : '已完成'
              : row.lastSession?.status === 'running'
                ? '计时中'
                : row.task
                  ? '已推进'
                  : row.handEntryId
                    ? '手头在做'
                    : '待归属'}
          </span>
          <div>
            <button
              className="task-link"
              onClick={() =>
                dialog(
                  row.task
                    ? { type: 'detail', id: row.task.id }
                    : row.handEntryId
                      ? { type: 'summary', id: row.lastSession!.id }
                      : { type: 'assign', id: row.lastSession!.id },
                )
              }
            >
              {row.task?.title ??
                (row.handEntryId ? handTitle(hand.list, row.handEntryId) : '待补充事项的投入')}
            </button>
            {row.summary && <p>{row.summary}</p>}
          </div>
          <strong className="progress-duration">{minuteText(row.minutesMs)}</strong>
          {row.handEntryId ? (
            <HandWorkActions id={row.handEntryId} summaryId={row.lastSession?.id} />
          ) : (
            <Button
              subtle
              disabled={!row.task && row.lastSession?.status !== 'ended'}
              onClick={() =>
                dialog(
                  !row.task
                    ? { type: 'assign', id: row.lastSession!.id }
                    : row.lastSession
                      ? { type: 'summary', id: row.lastSession.id }
                      : { type: 'review', id: row.task.id },
                )
              }
            >
              {!row.task ? '补充事项' : row.summary ? '编辑进展' : '补充进展'}
            </Button>
          )}
        </article>
      ))}
      {rows.length > 3 && (
        <Button subtle aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? '收起进展' : `查看全部 ${rows.length} 件`}
        </Button>
      )}
    </section>
  );
}
