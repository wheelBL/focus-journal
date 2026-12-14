import { openDescendants } from '../core/outline';
import { useWorkspaceJournal } from './ui';
import type { ItemAction } from './ItemActions';

/** One completion policy for row, keyboard, menu and inspector entry points. */
export function useItemActions() {
  const { data, run, dialog, notify, busy } = useWorkspaceJournal();
  return async (id: string, action: ItemAction) => {
    if (busy) return false;
    const needsImpact =
      action === 'done' &&
      (!!data.state.tasks.find(t => t.id === id)?.ownership ||
        openDescendants(data.state, id).length > 0 ||
        data.timers.some(t => t.taskId === id));
    if ((action === 'done' && !needsImpact) || action === 'reopen') {
      const result = await run(
        action === 'reopen' && data.state.tasks.find(t => t.id === id)?.status === 'handed-off'
          ? { type: 'item.reclaim', payload: { id } }
          : { type: 'task.status', payload: { id, status: action === 'done' ? 'done' : 'open' } },
      );
      const recurring =
        action === 'done' && data.state.tasks.find(t => t.id === id)?.workRhythm?.at(-1)?.rule;
      notify(
        recurring ? '整项已完成，后续安排停止' : action === 'done' ? '已完成' : '已重新打开',
        undefined,
        result.undoReceipt
          ? { type: 'history.undo', payload: { receipt: result.undoReceipt } }
          : undefined,
      );
      return true;
    }
    dialog({ type: 'state', id, action });
    return false;
  };
}
