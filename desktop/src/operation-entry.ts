let current = '';
export function withOperationEntry<T>(entry: string, work: () => T): T {
  const before = current;
  current = entry;
  try {
    return work();
  } finally {
    current = before;
  }
}
export function operationEntry() {
  if (current) return current;
  const el = document.activeElement;
  if (el instanceof HTMLElement && el.dataset.operationEntry) return el.dataset.operationEntry;
  if (el?.closest('.top-navigation')) return 'navigation.primary';
  if (el?.closest('.sidebar')) return 'navigation.sidebar';
  if (el?.closest('[role=menu]')) return 'items.context';
  if (el?.closest('.inline-creator')) return 'items.inline-capture';
  if (el?.closest('.notes-page .content-detail-pane')) return 'notes.editor';
  if (el?.closest('.reminders-page .content-detail-pane')) return 'reminders.editor';
  if (el?.closest('.task-inspector')) return 'items.inspector';
  if (el?.closest('[data-outline-id]')) return 'items.row';
  if (el?.closest('dialog')) return 'dialog';
  if (el?.closest('.today-page')) return 'today';
  if (el?.closest('.calendar-page')) return 'calendar';
  return 'workspace';
}
export function elementEntry(el: HTMLElement) {
  if (el.dataset.operationEntry) return el.dataset.operationEntry;
  if (el.closest('dialog')) return 'dialog';
  if (el.closest('.notes-page .content-detail-pane')) return 'notes.editor';
  if (el.closest('.reminders-page .content-detail-pane')) return 'reminders.editor';
  if (el.closest('.task-inspector')) return 'items.inspector';
  if (el.closest('[data-outline-id]')) return 'items.row';
  if (el.closest('.inline-creator')) return 'items.inline-capture';
  if (el.closest('.today-page')) return 'today';
  if (el.closest('.calendar-page')) return 'calendar';
  if (el.closest('.tree-page')) return 'items.toolbar';
  if (el.closest('.settings-page')) return 'settings';
  return 'workspace';
}
export function recordOperation(
  operation: string,
  entry: string,
  result: import('../core/usage-types').OperationResult = 'success',
) {
  try {
    void window.journal?.usage
      ?.record({ operation, entry, result, version: 'current' })
      .catch(() => {});
  } catch {
    /* Telemetry is never part of the business operation. */
  }
}
