import React, { memo, type RefObject } from 'react';
import {
  Add20Regular,
  ReOrderDotsVertical20Regular,
  ChevronRight20Regular,
  ArrowRepeatAll20Regular,
  Pause20Filled,
  Play20Filled,
} from '@fluentui/react-icons';
import { ItemSymbol, symbols } from './TaskSymbols';
import { rowIndent } from './outline-projection';
import { outlinePath, type OutlineIndex, type OutlineNode } from '../core/outline';
import { type Task, type Tag } from '../core/types';
import { isGroup, isInformation } from '../core/item-kind';
import { isDailyFocus } from '../core/daily-focus';
import { blockedReason } from '../core/item-state';
import { availableToPlan } from '../core/work-plan';
import { recurrenceLabel } from '../core/recurrence';
import type { ItemPresentation } from '../core/item-presentation';
import { withOperationEntry } from './operation-entry';
import { ItemStatus } from './ItemStatus';
import { EditValue } from './InlineEdit';
import { DeadlineEditor, PlannedDateEditor } from './DeadlineEditor';
import { TodayChoiceButton } from './WorkPlan';
import { FocusBadge } from './FocusToggle';
import { minuteText, timerText, useLiveJournal } from './ui';
export interface OutlineRowActions {
  insertChild(node: OutlineNode): void;
  selectRow(id: string, event?: React.MouseEvent): void;
  select(id: string): void;
  keyboard(event: React.KeyboardEvent<HTMLDivElement>, node: OutlineNode): void;
  openMenu(id: string, x: number, y: number): void;
  toggle(id: string): void;
  complete(id: string, action: 'done' | 'reopen'): void;
  filterTag(nodeId: string, tagId: string): void;
  patch(node: OutlineNode, field: string, value: unknown): Promise<unknown>;
  start(node: OutlineNode): Promise<unknown>;
  planToday(id: string, selected: boolean): void;
  pointerStart(event: React.PointerEvent, node: OutlineNode): void;
  pointerMove(event: React.PointerEvent): void;
  pointerEnd(event: React.PointerEvent): void;
  cancelDrag(): void;
}
interface Props {
  childShortcut: string | null;
  childAriaKey?: string;
  canAddChild: boolean;
  draftParent: boolean;
  workspace: string;
  node: OutlineNode;
  depth: number;
  position: number;
  size: number;
  index: OutlineIndex;
  hiddenOverdue: number;
  presentation: ItemPresentation;
  today: string;
  tags: ReadonlyMap<string, Tag>;
  sortReason: (id: string) => string;
  editShortcut: string | null;
  rowRefs: RefObject<Map<string, HTMLDivElement>>;
  actions: RefObject<OutlineRowActions>;
  timer: 'running' | 'paused' | null;
  switching: boolean;
  flat: boolean;
  expanded: boolean | undefined;
  selected: boolean;
  batchSelected: boolean;
  batchMode: boolean;
  tabStop: boolean;
  contextRow: boolean;
  pinned: boolean;
  noExecution: boolean;
  dragging: boolean;
  drop: 'before' | 'inside' | 'after' | null;
  renameSignal: number;
  renameEntry: string;
  busy: boolean;
}
function quiet(p: Promise<unknown>) {
  void p.catch(() => {});
}
/** Unchanged siblings keep their DOM, editing state and handlers while another branch changes. */
export const OutlineItemRow = memo(function OutlineItemRow({
  workspace,
  node,
  depth,
  position,
  size,
  index,
  presentation,
  hiddenOverdue,
  today,
  tags,
  sortReason,
  editShortcut,
  rowRefs,
  actions,
  childShortcut,
  childAriaKey,
  canAddChild,
  draftParent,
  timer,
  switching,
  flat,
  expanded,
  selected,
  batchSelected,
  batchMode,
  tabStop,
  contextRow,
  pinned,
  noExecution,
  dragging,
  drop,
  renameSignal,
  renameEntry,
  busy,
}: Props) {
  const task = node.record as Task,
    hasChildren = !!index.children.get(node.id)?.length,
    stats = index.stats.get(node.id)!;
  const ancestors = outlinePath(index, node.id),
    path = ancestors.map(n => n.title).join(' / '),
    showPath =
      flat ||
      ancestors.some(
        n => n.id !== node.id && isInformation(n.record as Task) && !isGroup(n.record as Task),
      );
  const reason = sortReason(node.id),
    focused = isDailyFocus(task, today),
    pathOnly = noExecution && !pinned;
  const blocked =
    !noExecution && task.status === 'open' && !isInformation(task)
      ? blockedReason(index, node.id)
      : null;
  const timerAction =
    timer === 'running' ? '暂停' : timer === 'paused' ? '恢复' : switching ? '切换' : '开始';
  const timerHint =
    timer === 'running'
      ? '暂停计时，保留已有投入'
      : timer === 'paused'
        ? '恢复计时，暂停其他计时'
        : switching
          ? '暂停当前计时，切换到此项；并行计时可在右键菜单选择'
          : '开始计时';
  // The checkbox already conveys a fresh task or one completed by me.
  const quietState =
    !pathOnly &&
    !contextRow &&
    !presentation.dependencyWaiting &&
    ((presentation.kind === 'waiting' && !task.ownership) ||
      (presentation.kind === 'done' &&
        task.completionBy !== 'other' &&
        task.completionBy !== 'shared') ||
      (presentation.kind === 'group' &&
        (expanded !== false || hiddenOverdue > 0) &&
        !presentation.descendantRunning) ||
      (presentation.kind === 'progress' &&
        !task.ownership &&
        presentation.descendantTasks > 0 &&
        expanded !== undefined &&
        !stats.ownMs) ||
      !!timer ||
      ['event', 'note', 'reminder'].includes(presentation.kind));
  return (
    <div
      ref={el => {
        if (el) rowRefs.current.set(node.id, el);
        else rowRefs.current.delete(node.id);
      }}
      className={`outline-row task-line ${node.kind} ${pathOnly ? 'weekly-path' : ''} ${!pathOnly && focused ? 'daily-focus-row-mark' : ''} item-${task.itemType ?? 'task'} ${depth === 0 ? 'root-row' : ''} ${hasChildren ? 'branch-row' : ''} ${task.status === 'cancelled' || task.status === 'handed-off' || task.availability === 'paused' ? 'muted-row' : ''} ${selected ? 'selected' : ''} ${batchSelected ? 'batch-selected' : ''} ${task?.status === 'done' ? 'completed' : ''} ${contextRow ? 'context-row' : ''} ${!pathOnly && timer ? 'timing' : ''} ${dragging ? 'dragging' : ''} ${drop ? 'drop-' + drop : ''}`}
      data-outline-id={node.id}
      data-draft-parent={draftParent || undefined}
      role="treeitem"
      aria-description={
        pathOnly
          ? '父级路径，仅用于定位匹配的子项'
          : presentation.label + (presentation.ownOverdue ? '，已逾期' : '')
      }
      aria-level={depth + 1}
      aria-posinset={position}
      aria-setsize={size}
      aria-selected={batchMode ? batchSelected : selected}
      aria-expanded={expanded}
      aria-label={`${node.title}${focused ? '，星标' : ''}${task?.status === 'done' ? '，已完成' : ''}`}
      tabIndex={tabStop ? 0 : -1}
      onClick={e => {
        if (!(e.target as HTMLElement).closest('button,input,textarea,select'))
          actions.current.selectRow(node.id, e);
      }}
      onKeyDown={e => withOperationEntry('items.keyboard', () => actions.current.keyboard(e, node))}
      onContextMenu={e => {
        e.preventDefault();
        e.stopPropagation();
        actions.current.openMenu(node.id, e.clientX, e.clientY);
      }}
    >
      <div className="tree-name" style={rowIndent(depth)}>
        {depth > 0 && (
          <span
            className="tree-guides"
            aria-hidden="true"
            style={{ width: Math.min(depth, 7) * 18 }}
          />
        )}
        <button
          type="button"
          className="drag-grip"
          aria-label={`拖动${node.title}`}
          title="拖动调整嵌套；选中行后 Tab 缩进、Shift+Tab 提升层级"
          disabled={busy}
          onClick={e => {
            e.stopPropagation();
            if (e.detail === 0) actions.current.selectRow(node.id, e);
          }}
          onPointerDown={e => actions.current.pointerStart(e, node)}
          onPointerMove={e => actions.current.pointerMove(e)}
          onPointerUp={e => actions.current.pointerEnd(e)}
          onPointerCancel={() => {
            actions.current.cancelDrag();
          }}
        >
          <ReOrderDotsVertical20Regular />
        </button>
        {expanded !== undefined ? (
          <button
            className="tree-chevron"
            aria-expanded={expanded}
            aria-label={`${!expanded ? '展开' : '折叠'}${node.title}`}
            onClick={e => {
              e.stopPropagation();
              actions.current.toggle(node.id);
            }}
          >
            <ChevronRight20Regular className="branch-icon" aria-hidden="true" />
          </button>
        ) : (
          <span className="tree-chevron invisible" aria-hidden="true" />
        )}
        {pathOnly || isInformation(task) ? (
          <span className="note-marker" aria-hidden="true">
            <ItemSymbol task={task} path={pathOnly} />
          </span>
        ) : !noExecution ? (
          <input
            type="checkbox"
            checked={task.status === 'done'}
            disabled={
              busy ||
              task.status === 'cancelled' ||
              task.status === 'handed-off' ||
              !!task.deletedAt
            }
            aria-label={`完成${node.title}`}
            onClick={e => e.stopPropagation()}
            onChange={() =>
              actions.current.complete(node.id, task.status === 'open' ? 'done' : 'reopen')
            }
          />
        ) : (
          <span className="note-marker" aria-hidden="true" />
        )}
        <div className="tree-title" title={`${path} · ${reason} · ${presentation.label}`}>
          {!pathOnly && !isInformation(task) && (task.isProject || task.id === 'inbox') && (
            <span className="project-marker" title={task.id === 'inbox' ? '收件箱' : '项目标记'}>
              <ItemSymbol task={task} />
            </span>
          )}
          {!pathOnly && focused && <FocusBadge />}
          <EditValue
            workspace={workspace}
            entity={node.id}
            field="title"
            surface="tree"
            label={`名称 ${node.title}`}
            value={node.title}
            double
            editShortcut={editShortcut}
            onSelect={e => actions.current.selectRow(node.id, e)}
            editSignal={renameSignal}
            editSignalEntry={renameEntry}
            cancelOperation="item.rename"
            onSave={value => actions.current.patch(node, 'title', value)}
          />
          {pinned && (
            <small className="filter-row-reason" title="编辑期间暂时保留，不计入匹配数量">
              暂留
            </small>
          )}
          {!pathOnly && task.recurrence && (
            <span
              className="repeat-badge"
              title={recurrenceLabel(task.recurrence)}
              aria-label={`重复：${recurrenceLabel(task.recurrence)}`}
            >
              <ArrowRepeatAll20Regular />
            </span>
          )}
          {!pathOnly &&
            !isInformation(task) &&
            presentation.descendantTasks > 0 &&
            expanded !== undefined && (
              <small
                className="branch-count"
                aria-label={`子任务已完成 ${presentation.descendantDone} / ${presentation.descendantTasks}`}
                title={`整个分支已完成 ${presentation.descendantDone} / ${presentation.descendantTasks} 个子任务`}
              >
                {presentation.descendantDone}/{presentation.descendantTasks}
              </small>
            )}
          {depth > 7 && <small className="level-marker">第 {depth + 1} 层</small>}
          {showPath && ancestors.length > 1 && (
            <small className="flat-path legacy-task-path" title={path}>
              {flat
                ? ancestors
                    .slice(0, -1)
                    .map(n => n.title)
                    .join(' / ')
                : path}
            </small>
          )}
          {!pathOnly && timer && (
            <small className="row-timer">
              <RowTimer id={node.id} />
            </small>
          )}
          <span
            className="tree-status"
            data-state={presentation.kind}
            data-quiet={quietState || undefined}
          >
            {pathOnly || (contextRow && !pinned) ? (
              <span
                className="filter-path-context"
                title={`仅展示匹配子项的层级，不计入结果数。本项状态：${presentation.label}`}
              >
                父级路径
              </span>
            ) : (
              <ItemStatus value={presentation} />
            )}
          </span>
          {!pathOnly && !!task.tagIds?.length && (
            <span className="tree-tags">
              {task.tagIds.slice(0, 2).map(id => {
                const tag = tags.get(id);
                return (
                  tag && (
                    <button
                      className="row-tag"
                      title={'按标签筛选 · ' + tag.name}
                      key={id}
                      onClick={e => {
                        e.stopPropagation();
                        actions.current.filterTag(node.id, id);
                      }}
                    >
                      {tag.name}
                    </button>
                  )
                );
              })}
              {task.tagIds.length > 2 && (
                <small
                  title={task.tagIds
                    .slice(2)
                    .map(id => tags.get(id)?.name)
                    .join('、')}
                >
                  +{task.tagIds.length - 2}
                </small>
              )}
            </span>
          )}
          {canAddChild && (
            <button
              type="button"
              className="add-child"
              disabled={busy}
              aria-label={'新增子事项 ' + node.title}
              aria-keyshortcuts={childAriaKey}
              title={childShortcut ? '新增子事项 · ' + childShortcut : '新增子事项'}
              onClick={event => {
                event.stopPropagation();
                withOperationEntry('items.row.add-child', () => actions.current.insertChild(node));
              }}
            >
              <Add20Regular aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {!pathOnly && (
        <div className="line-times">
          {!isInformation(task) && (
            <span className="tree-estimate" title="估计">
              <symbols.estimate data-symbol="estimate" aria-hidden="true" />
              {task.estimateMinutes === null ? (
                <EditValue
                  workspace={workspace}
                  entity={node.id}
                  field="estimateMinutes"
                  surface="tree"
                  label={`估计 ${node.title}`}
                  value=""
                  empty="估计"
                  type="number"
                  onSelect={() => actions.current.select(node.id)}
                  onSave={value =>
                    actions.current.patch(node, 'estimateMinutes', value ? Number(value) : null)
                  }
                />
              ) : (
                <span title="原始估计，剩余估计可在详情中调整">
                  {minuteText(task.estimateMinutes * 60000)}
                </span>
              )}
            </span>
          )}
          <span
            className="tree-effort"
            title={`${isGroup(task) ? '历史直接投入' : '本项'} ${minuteText(stats.ownMs)} · 子项投入 ${minuteText(stats.totalMs - stats.ownMs)}`}
          >
            {stats.totalMs > 0 && (
              <>
                <symbols.elapsed data-symbol="elapsed" aria-hidden="true" />
                {minuteText(stats.totalMs)}
                {hasChildren && <small>含子项</small>}
              </>
            )}
          </span>
          {!isInformation(task) && (
            <span className="tree-date planned" title="计划开始">
              <symbols.planned aria-hidden="true" />
              <PlannedDateEditor
                label={`计划开始 ${node.title}`}
                value={task.plannedDate}
                today={today}
                empty="计划开始"
                compactYear={today.slice(0, 4)}
                onSelect={() => actions.current.select(node.id)}
                onSave={value => actions.current.patch(node, 'plannedDate', value || null)}
              />
            </span>
          )}
        </div>
      )}
      {hiddenOverdue > 0 && (
        <button
          type="button"
          className="child-overdue"
          aria-label={`展开${node.title}，查看 ${hiddenOverdue} 项逾期任务`}
          onClick={event => {
            event.stopPropagation();
            actions.current.toggle(node.id);
          }}
          title={`展开查看匹配的 ${hiddenOverdue} 项逾期任务`}
        >
          <symbols.deadline aria-hidden="true" />
          子项逾期 {hiddenOverdue}
        </button>
      )}
      {!pathOnly && !isInformation(task) && (
        <div
          className={`tree-deadline ${presentation.ownOverdue ? 'overdue' : ''}`}
          data-dated={!!task.dueAt || undefined}
          data-overdue-tone={
            presentation.overdueTone !== 'none' ? presentation.overdueTone : undefined
          }
        >
          {presentation.ownOverdue && (
            <span className="overdue-label">
              {presentation.overdueTone === 'stale' ? '原定' : '逾期'}
            </span>
          )}
          <DeadlineEditor
            label={`截止时间 ${node.title}`}
            value={task.dueAt}
            today={today}
            compactYear={today.slice(0, 4)}
            onSelect={() => actions.current.select(node.id)}
            onSave={value => actions.current.patch(node, 'dueAt', value)}
          />
        </div>
      )}
      {!pathOnly && (
        <div className="tree-row-actions">
          {!noExecution && availableToPlan(task, index) && (
            <TodayChoiceButton
              task={task}
              today={today}
              compact
              disabled={busy}
              onChange={selected => actions.current.planToday(node.id, selected)}
            />
          )}
          {!noExecution && task.status === 'open' && !isInformation(task) && (
            <button
              className={`row-start ${timer ? 'active' : ''}`}
              disabled={busy || !!blocked}
              aria-label={(switching ? '切换到 ' : timerAction) + node.title}
              title={blocked ?? timerHint}
              onClick={e => {
                e.stopPropagation();
                quiet(withOperationEntry('items.row.timer', () => actions.current.start(node)));
              }}
            >
              {timer === 'running' ? <Pause20Filled /> : <Play20Filled />}
              <span>{timerAction}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
});
function RowTimer({ id }: { id: string }) {
  const { data } = useLiveJournal(),
    timer = data.timers.find(t => t.taskId === id);
  return <>{timer?.paused ? '已暂停' : timer ? timerText(timer.durationMs) : ''}</>;
}
