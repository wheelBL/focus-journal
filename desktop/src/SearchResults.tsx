import React, { useDeferredValue, useMemo, useState } from 'react';
import { Note20Regular, Pause20Filled, Play20Filled } from '@fluentui/react-icons';
import { ItemSymbol, symbols } from './TaskSymbols';
import { isEvent, isInformation, isGroup, isReminder } from '../core/item-kind';
import { blockedReason } from '../core/item-state';
import { formatShortcut, shortcutAction } from '../core/shortcuts';
import { desktopPlatform } from './platform';
import { useShortcuts } from './shortcuts';
import { localDate } from '../core/types';
import { searchIndex, searchMatches } from './search-model';
import { useWorkspaceJournal, Button, Empty, minuteText, timeText } from './ui';
import { useEffortDeltas } from './useOutlineEffort';

const PAGE_SIZE = 60;
export function SearchResults({ query }: { query: string }) {
  const { data, dialog, run, busy } = useWorkspaceJournal(),
    [includeHidden, setIncludeHidden] = useState(false),
    [page, setPage] = useState({ key: '', limit: PAGE_SIZE });
  const shortcuts = useShortcuts(),
    binding = shortcuts['toggle-timer'];
  const shortcut = binding ? ' · ' + formatShortcut(binding, desktopPlatform()) : '';
  const timers = useMemo(() => new Map(data.timers.map(t => [t.taskId, t])), [data.timers]);
  const hasRunning = data.timers.some(t => !t.paused);
  const deferred = useDeferredValue(query),
    index = useMemo(() => searchIndex(data.state), [data.state]);
  const effort = useEffortDeltas(data.state);
  const matches = useMemo(
    () => searchMatches(index, deferred, includeHidden),
    [index, deferred, includeHidden],
  );
  const key = `${deferred}\n${includeHidden}`,
    limit = page.key === key ? page.limit : PAGE_SIZE,
    total = matches.items.length + matches.notes.length;
  const items = matches.items.slice(0, limit),
    notes = matches.notes.slice(0, Math.max(0, limit - items.length));
  return (
    <section className="page search-page" aria-busy={query !== deferred}>
      <header className="page-header">
        <div>
          <h1>搜索结果</h1>
          <p className="muted" role="status">
            {query !== deferred
              ? '正在搜索…'
              : total > limit
                ? `已显示 ${limit} / ${total} 条结果`
                : `共 ${total} 条结果`}
          </p>
        </div>
        <label>
          <input
            type="checkbox"
            checked={includeHidden}
            onChange={e => setIncludeHidden(e.target.checked)}
          />
          包含已删除和归档
        </label>
      </header>
      {items.map(({ task, path, spentMs, hidden }) => {
        const kind = isGroup(task)
          ? '分组'
          : isReminder(task)
            ? '提醒'
            : isEvent(task)
              ? '事件'
              : isInformation(task)
                ? '笔记'
                : task.status === 'done'
                  ? '已完成'
                  : task.status === 'handed-off'
                    ? '已交接'
                    : task.status === 'cancelled'
                      ? '已取消'
                      : task.availability === 'paused'
                        ? '已暂缓'
                        : '未完成';
        const timer = timers.get(task.id);
        const canTime =
          !hidden &&
          !isInformation(task) &&
          task.status === 'open' &&
          !blockedReason(index.outline, task.id);
        const running = timer && !timer.paused;
        const action = timer ? (running ? '暂停' : '恢复') : hasRunning ? '切换到' : '开始';
        const hint = running
          ? '暂停计时'
          : hasRunning
            ? timer
              ? '恢复此项，暂停其他计时'
              : '切换到此项，暂停其他计时'
            : timer
              ? '恢复计时'
              : '开始计时';
        const toggle = () => {
          if (!canTime || busy || query !== deferred) return;
          const command = timer
            ? {
                type: running ? 'focus.pause' : 'focus.resume',
                payload: { sessionId: timer.sessionId },
              }
            : { type: 'focus.start', payload: { taskId: task.id, skipEstimate: true } };
          void run({ ...command, meta: { entry: 'search.result.timer' } }).catch(() => {});
        };
        const elapsed = spentMs + (effort.get(task.id) ?? 0);
        const description = `search-context-${task.id}`;
        return (
          <div
            className="project-task"
            key={task.id}
            data-search-item={task.id}
            onKeyDown={event => {
              if (
                event.defaultPrevented ||
                !canTime ||
                shortcutAction(event.nativeEvent, shortcuts, desktopPlatform()) !== 'toggle-timer'
              )
                return;
              event.preventDefault();
              if (!event.repeat) toggle();
            }}
          >
            {task.status === 'done' && !isInformation(task) ? (
              <symbols.done aria-hidden="true" />
            ) : (
              <ItemSymbol task={task} />
            )}
            <div className="search-summary">
              <button
                type="button"
                className="task-link"
                aria-describedby={description}
                onClick={() => dialog({ type: 'detail', id: task.id })}
              >
                {task.title}
              </button>
              <p id={description}>
                {path} · {hidden ? '已删除或归档 · ' : ''}
                {timer ? (running ? '计时中' : '计时已暂停') : kind}
              </p>
            </div>
            {!isInformation(task) && elapsed > 0 && <span>{minuteText(elapsed)}</span>}
            {canTime && (
              <Button
                type="button"
                subtle
                className="search-timer"
                aria-label={action + ' ' + task.title}
                title={hint + shortcut}
                disabled={busy || query !== deferred}
                onClick={event => {
                  if (event.detail < 2) toggle();
                }}
              >
                {running ? (
                  <Pause20Filled aria-hidden="true" />
                ) : (
                  <Play20Filled aria-hidden="true" />
                )}
                <span>{action === '切换到' ? '切换' : action}</span>
              </Button>
            )}
          </div>
        );
      })}
      {notes.map(({ note, hidden }) => (
        <div className="search-note" key={note.id}>
          <Note20Regular />
          <div>
            <p>{note.text}</p>
            <small>
              {hidden ? '已删除或归档 · ' : ''}
              {localDate(note.createdAt)} {timeText(note.createdAt)}
            </small>
          </div>
        </div>
      ))}
      {total > limit && (
        <Button onClick={() => setPage({ key, limit: limit + PAGE_SIZE })}>
          显示更多（还有 {total - limit} 条）
        </Button>
      )}
      {!total && query === deferred && (
        <Empty
          title={query.trim() ? '没有找到匹配内容' : '输入关键词搜索'}
          text={
            !query.trim() || includeHidden
              ? '试试事项名称、项目路径、标签或笔记中的关键词。'
              : '试试其他关键词；需要查找旧内容时，可勾选“包含已删除和归档”。'
          }
        />
      )}
    </section>
  );
}
