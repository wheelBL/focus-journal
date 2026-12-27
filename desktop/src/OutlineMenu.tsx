import { isImeComposing } from './ime';
import { isCurrentFocus } from '../core/daily-focus';
import { desktopPlatform } from './platform';
import { formatShortcut, type ShortcutAction } from '../core/shortcuts';
import { useShortcuts } from './shortcuts';
import { withOperationEntry } from './operation-entry';
import { localDate } from '../core/types';
import { useDailyFocus } from './FocusToggle';
import React, { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  isEvent,
  isInformation,
  isReminder,
  taskToNoteImpact,
  type ItemType,
} from '../core/item-kind';
import { blockedReason } from '../core/item-state';
import type { OutlineIndex, OutlineNode } from '../core/outline';
import type { Task } from '../core/types';
import { useWorkspaceJournal } from './ui';

export type OutlineMenuState = { id: string | null; x: number; y: number };
/** Context actions only; all mutations go through the workspace command callbacks. */
export function OutlineMenu({
  allowExecution = true,
  menu,
  index,
  close,
  create,
  rename,
  patch,
  stateAction,
  undo,
  restoreFocus,
  scopeId,
}: {
  allowExecution?: boolean;
  scopeId?: string | null;
  menu: OutlineMenuState;
  index: OutlineIndex;
  close: () => void;
  create: (parentId: string | null, afterId?: string | null, type?: ItemType) => void;
  rename: (id: string) => void;
  patch: (node: OutlineNode, field: string, value: unknown) => Promise<unknown>;
  stateAction: (
    id: string,
    action: 'done' | 'reopen' | 'pause' | 'resume' | 'cancel' | 'delete' | 'restore',
  ) => Promise<unknown>;
  undo: () => Promise<unknown>;
  restoreFocus: () => void;
}) {
  const toggleFocus = useDailyFocus();
  const shortcuts = useShortcuts(),
    hint = (action: ShortcutAction) =>
      shortcuts[action] ? (
        <kbd>{formatShortcut(shortcuts[action], desktopPlatform()).replace(/ \+ /g, ' ')}</kbd>
      ) : null;
  const { data, run, dialog, busy } = useWorkspaceJournal(),
    ref = useRef<HTMLDivElement>(null),
    node = menu.id ? index.nodes.get(menu.id) : undefined;
  const task = node?.record as Task | undefined,
    information = isInformation(task),
    open = task?.status === 'open' && !task.deletedAt;
  const insideScope = !!node && node.id === scopeId,
    childDisabled = !!task && !open;
  const siblingParent = insideScope ? node.id : (node?.parentId ?? null),
    siblingAnchor = insideScope ? null : node?.id;
  const timer = task && data.timers.find(timer => timer.taskId === task.id);
  const otherRunning = task && data.timers.some(timer => timer.taskId !== task.id && !timer.paused);
  const alreadyTiming = !!timer && !timer.paused;
  const timerLabel = timer?.paused
    ? '恢复计时'
    : alreadyTiming
      ? '暂停计时'
      : otherRunning
        ? '切换到此项'
        : '开始计时';
  const timerBlocked = task && open && !information ? blockedReason(index, task.id) : null;
  const createFromMenu = (parentId: string | null, afterId?: string | null, type?: ItemType) =>
    withOperationEntry('items.context', () => create(parentId, afterId, type));
  const finish = (work: () => unknown) => {
    restoreFocus();
    const anchor = document.activeElement;
    let moved = false;
    const cleanup = () => {
      observer.disconnect();
      document.removeEventListener('focusin', changed);
      document.removeEventListener('pointerdown', changed);
      clearTimeout(timeout);
    };
    const changed = () => {
      moved = true;
      cleanup();
    };
    const restore = () => {
      if (anchor && !anchor.isConnected) {
        if (
          !moved &&
          document.activeElement === document.body &&
          !document.querySelector('dialog[open]')
        )
          restoreFocus();
        cleanup();
      }
    };
    const observer = new window.MutationObserver(restore),
      timeout = setTimeout(cleanup, 1500);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('focusin', changed);
    document.addEventListener('pointerdown', changed);
    close();
    try {
      void Promise.resolve(withOperationEntry('items.context', work)).then(restore, restore);
    } catch {
      cleanup();
    }
  };
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const position = () => {
      const viewport = window.visualViewport,
        left = viewport?.offsetLeft ?? 0,
        top = viewport?.offsetTop ?? 0,
        width = viewport?.width ?? window.innerWidth,
        height = viewport?.height ?? window.innerHeight;
      el.style.maxHeight = `${Math.max(32, height - 16)}px`;
      el.style.maxWidth = `${Math.max(32, width - 16)}px`;
      const rect = el.getBoundingClientRect();
      el.style.left = `${Math.max(left + 8, Math.min(menu.x, left + width - rect.width - 8))}px`;
      el.style.top = `${Math.max(top + 8, Math.min(menu.y, top + height - (el.offsetHeight || rect.height) - 8))}px`;
    };
    position();
    window.addEventListener('resize', position);
    window.visualViewport?.addEventListener('resize', position);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(position) : null;
    observer?.observe(el);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', position);
      window.visualViewport?.removeEventListener('resize', position);
    };
  }, [menu.x, menu.y, menu.id]);
  useEffect(() => {
    ref.current
      ?.querySelector<HTMLButtonElement>('button:not(:disabled)')
      ?.focus({ preventScroll: true });
    const outside = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    window.addEventListener('pointerdown', outside);
    return () => window.removeEventListener('pointerdown', outside);
  }, []);
  return createPortal(
    <div className="journal-style menu-portal">
      <div
        className="tree-context-menu"
        ref={ref}
        role="menu"
        aria-label="事项操作"
        style={{ left: menu.x, top: menu.y }}
        onContextMenu={e => e.preventDefault()}
        onKeyDown={e => {
          if (isImeComposing(e)) return;
          if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
            e.preventDefault();
            const buttons = [
              ...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
            ];
            if (!buttons.length) return;
            const i = buttons.indexOf(document.activeElement as HTMLButtonElement),
              at =
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? buttons.length - 1
                    : (i + (e.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
            buttons[at]?.focus({ preventScroll: true });
            buttons[at]?.scrollIntoView({ block: 'nearest' });
          }
          if (e.key === 'Escape') {
            e.stopPropagation();
            close();
            restoreFocus();
          }
        }}
      >
        {node ? (
          <>
            {task && (
              <>
                <button role="menuitem" onClick={() => finish(() => rename(node.id))}>
                  重命名 {hint('rename')}
                </button>
                {!information && (
                  <>
                    {open && (
                      <>
                        <button
                          role="menuitem"
                          disabled={busy}
                          onClick={() => finish(() => toggleFocus(task))}
                        >
                          {isCurrentFocus(task, localDate(data.now)) ? '取消星标' : '加星标'}
                        </button>
                        {allowExecution && (
                          <button
                            role="menuitem"
                            disabled={busy || !!timerBlocked}
                            title={timerBlocked ?? undefined}
                            onClick={() =>
                              finish(() =>
                                run(
                                  timer
                                    ? {
                                        type: timer.paused ? 'focus.resume' : 'focus.pause',
                                        payload: { sessionId: timer.sessionId },
                                      }
                                    : {
                                        type: 'focus.start',
                                        payload: { taskId: task.id, skipEstimate: true },
                                      },
                                ),
                              )
                            }
                          >
                            {timerLabel}
                          </button>
                        )}
                        {allowExecution && otherRunning && !alreadyTiming && (
                          <button
                            role="menuitem"
                            disabled={busy || !!timerBlocked}
                            title="保留其他正在运行的计时，同时计时"
                            onClick={() =>
                              finish(() =>
                                run(
                                  timer
                                    ? {
                                        type: 'focus.resume',
                                        payload: { sessionId: timer.sessionId, parallel: true },
                                      }
                                    : {
                                        type: 'focus.start',
                                        payload: {
                                          taskId: task.id,
                                          skipEstimate: true,
                                          parallel: true,
                                        },
                                      },
                                ),
                              )
                            }
                          >
                            并行计时
                          </button>
                        )}
                      </>
                    )}
                    {allowExecution && (
                      <button
                        role="menuitem"
                        disabled={busy || !!task.deletedAt}
                        onClick={() =>
                          finish(() =>
                            stateAction(node.id, task.status === 'open' ? 'done' : 'reopen'),
                          )
                        }
                      >
                        {task.status === 'open'
                          ? '完成事项'
                          : task.status === 'handed-off'
                            ? '重新接手'
                            : '重新打开'}
                      </button>
                    )}
                    {allowExecution && task.status === 'handed-off' && !task.deletedAt && (
                      <button
                        role="menuitem"
                        disabled={busy}
                        onClick={() => finish(() => stateAction(node.id, 'done'))}
                      >
                        记录他人完成…
                      </button>
                    )}
                  </>
                )}
                <hr role="separator" />
              </>
            )}
            <button
              role="menuitem"
              disabled={insideScope && childDisabled}
              onClick={() => createFromMenu(siblingParent, siblingAnchor)}
            >
              {insideScope ? '新增范围内事项' : '新增同级事项'} {hint('create-sibling')}
            </button>
            <button
              role="menuitem"
              disabled={childDisabled}
              onClick={() => createFromMenu(node.id)}
            >
              新增子事项 {hint('create-child')}
            </button>
            <hr role="separator" />
            <div className="menu-group-label" role="presentation">
              新增其他
            </div>
            <button
              role="menuitem"
              disabled={insideScope && childDisabled}
              onClick={() => createFromMenu(siblingParent, siblingAnchor, 'note')}
            >
              {insideScope ? '新增范围内笔记' : '新增同级笔记'}
            </button>
            <button
              role="menuitem"
              disabled={childDisabled}
              onClick={() => createFromMenu(node.id, null, 'note')}
            >
              新增子笔记
            </button>
            <button
              role="menuitem"
              disabled={insideScope && childDisabled}
              onClick={() => createFromMenu(siblingParent, siblingAnchor, 'event')}
            >
              {insideScope ? '新增范围内事件' : '新增同级事件'}
            </button>
            <button
              role="menuitem"
              disabled={childDisabled}
              onClick={() => createFromMenu(node.id, null, 'group')}
            >
              新增子分组
            </button>
            <button role="menuitem" onClick={() => createFromMenu(node.parentId, node.id, 'group')}>
              新增同级分组
            </button>
            {task && (
              <>
                <hr role="separator" />
                <div className="menu-group-label" role="presentation">
                  安排与转换
                </div>
                {(!information || isEvent(task)) && (
                  <button
                    role="menuitem"
                    onClick={() => finish(() => dialog({ type: 'repeat', id: task.id }))}
                  >
                    重复安排…
                  </button>
                )}
                {isReminder(task) && (
                  <button
                    role="menuitem"
                    disabled={busy || !!task.deletedAt}
                    onClick={() => finish(() => dialog({ type: 'remind', id: task.id }))}
                  >
                    调整提醒…
                  </button>
                )}
                {information ? (
                  <button
                    role="menuitem"
                    disabled={busy || !!task.deletedAt}
                    onClick={() => finish(() => patch(node, 'itemType', 'task'))}
                  >
                    转为事项
                  </button>
                ) : (
                  <>
                    <button
                      role="menuitem"
                      onClick={() => finish(() => dialog({ type: 'schedule', id: node.id }))}
                    >
                      定期审视…
                    </button>
                    {open && (
                      <button
                        role="menuitem"
                        onClick={() => {
                          const impact = taskToNoteImpact(data.state, task.id);
                          if (!impact.blocked && impact.arrangements.length === 0)
                            finish(() => patch(node, 'itemType', 'note'));
                          else finish(() => dialog({ type: 'note-convert', id: task.id }));
                        }}
                      >
                        转为笔记
                        {taskToNoteImpact(data.state, task.id).arrangements.length > 0 ? '…' : ''}
                      </button>
                    )}
                    {open && (
                      <button
                        role="menuitem"
                        onClick={() =>
                          finish(() => dialog({ type: 'reminder-convert', id: task.id }))
                        }
                      >
                        转为纯提醒…
                      </button>
                    )}
                    <button
                      role="menuitem"
                      title="原始估计和已结束的提醒、审视安排保留为历史；转回事项时恢复。"
                      onClick={() => finish(() => patch(node, 'itemType', 'group'))}
                    >
                      转为分组…
                    </button>
                    <button
                      role="menuitemcheckbox"
                      aria-checked={!!task.isProject}
                      onClick={() => finish(() => patch(node, 'isProject', !task.isProject))}
                    >
                      {task.isProject ? '取消项目标记' : '标记为项目'}
                    </button>
                    {['open', 'handed-off'].includes(task.status) && !task.deletedAt && (
                      <button
                        role="menuitem"
                        onClick={() => finish(() => dialog({ type: 'handoff', id: task.id }))}
                      >
                        {task.ownership ? '调整交接 / 重新接手…' : '交接给他人…'}
                      </button>
                    )}
                    {task.status === 'done' && (
                      <button
                        role="menuitem"
                        onClick={() => finish(() => dialog({ type: 'completion', id: task.id }))}
                      >
                        调整完成归属
                      </button>
                    )}
                    {open && (
                      <button
                        role="menuitem"
                        disabled={busy}
                        onClick={() =>
                          finish(() =>
                            stateAction(
                              node.id,
                              task.availability === 'paused' ? 'resume' : 'pause',
                            ),
                          )
                        }
                      >
                        {task.availability === 'paused' ? '恢复事项' : '暂停事项'}
                      </button>
                    )}
                  </>
                )}
                <hr role="separator" />
                {!information && open && (
                  <button
                    role="menuitem"
                    className="menu-danger"
                    disabled={busy}
                    onClick={() => finish(() => stateAction(node.id, 'cancel'))}
                  >
                    取消事项
                  </button>
                )}
                <button
                  role="menuitem"
                  className={!task.deletedAt ? 'menu-danger' : undefined}
                  disabled={busy}
                  onClick={() =>
                    finish(() => stateAction(node.id, task.deletedAt ? 'restore' : 'delete'))
                  }
                >
                  {task.deletedAt ? '恢复整支' : '移入回收站'}
                </button>
              </>
            )}
          </>
        ) : (
          <>
            <button role="menuitem" onClick={() => createFromMenu(scopeId ?? null)}>
              {scopeId ? '新增范围内事项' : '新增最外层事项'}
            </button>
            <button role="menuitem" onClick={() => createFromMenu(scopeId ?? null, null, 'note')}>
              {scopeId ? '新增范围内笔记' : '新增最外层笔记'}
            </button>
            <button role="menuitem" onClick={() => createFromMenu(scopeId ?? null, null, 'group')}>
              {scopeId ? '新增范围内分组' : '新增最外层分组'}
            </button>
          </>
        )}
        <hr role="separator" />
        <div className="menu-group-label" role="presentation">
          历史
        </div>
        <button role="menuitem" disabled={!data.undoLabel || busy} onClick={() => finish(undo)}>
          撤销{data.undoLabel ? `：${data.undoLabel}` : ''} {hint('undo')}
        </button>
        <button
          role="menuitem"
          disabled={!data.redoLabel || busy}
          onClick={() => finish(() => run({ type: 'history.redo' }))}
        >
          重做{data.redoLabel ? `：${data.redoLabel}` : ''} {hint('redo')}
        </button>
      </div>
    </div>,
    document.body,
  );
}
