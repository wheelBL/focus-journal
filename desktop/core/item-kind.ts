import type { JournalState, Task } from './types';

export type ItemType = 'task' | 'note' | 'event' | 'group' | 'reminder';
export const isReminder = (item: Partial<Task> | null | undefined) => item?.itemType === 'reminder';
export const isGroup = (item: Partial<Task> | null | undefined) => item?.itemType === 'group';
export const isNote = (item: Partial<Task> | null | undefined) => item?.itemType === 'note';
export const isEvent = (item: Partial<Task> | null | undefined) => item?.itemType === 'event';
export const isTask = (item: Partial<Task> | null | undefined) =>
  !item?.itemType || item.itemType === 'task';
export const isInformation = (item: Partial<Task> | null | undefined) => !!item && !isTask(item);
export const itemTypeLabels = {
  task: '事项',
  note: '笔记／信息',
  event: '事件',
  group: '分组',
  reminder: '提醒',
};

/** A leading hyphen and space is the Bullet Journal information marker. */
export function captureItem(
  value: string,
  type: ItemType = 'task',
): { title: string; itemType: ItemType } {
  const match = /^\s*([-–.•oO○])\s+/.exec(value);
  return {
    title: (match ? value.slice(match[0].length) : value).trim(),
    itemType: match
      ? '-–'.includes(match[1])
        ? 'note'
        : 'oO○'.includes(match[1])
          ? 'event'
          : 'task'
      : type,
  };
}
export function requireAction(item: Task) {
  if (!isTask(item))
    throw new Error(
      `这是${itemTypeLabels[item.itemType!]}，请先转为事项，再设置计划、估计或计时。`,
    );
}
export function taskToNoteImpact(
  state: JournalState,
  taskId: string,
): { blocked: string | null; arrangements: string[] } {
  const task = state.tasks.find(t => t.id === taskId);
  if (!task || !isTask(task)) return { blocked: '此项不是任务。', arrangements: [] };
  if (task.id === 'inbox') return { blocked: '收件箱不能转为笔记。', arrangements: [] };
  if (task.deletedAt || task.archived)
    return { blocked: '已删除或已归档的事项不能转为笔记。', arrangements: [] };
  if (state.sessions.some(s => s.taskId === task.id && s.status !== 'ended'))
    return { blocked: '请先结束此任务的计时，再转为笔记。', arrangements: [] };
  if (task.status !== 'open' || task.ownership)
    return {
      blocked: '已结束或已交接的任务不能直接转为笔记，请先恢复未结束状态。',
      arrangements: [],
    };
  if (
    task.startedAt ||
    task.completedAt ||
    state.sessions.some(s => s.taskId === task.id) ||
    state.deletedSessions.some(s => s.taskId === task.id) ||
    state.estimates.some(e => e.taskId === task.id) ||
    state.reviews.some(r => r.taskId === task.id) ||
    state.itemReviews.some(r => r.itemId === task.id)
  )
    return {
      blocked: '此任务已有投入或复盘历史，为保护历史记录不能转为笔记。',
      arrangements: [],
    };
  const arrangements: string[] = [];
  if (task.plannedDate) arrangements.push('计划开始');
  if (task.dueAt) arrangements.push('截止时间');
  if (task.focusDate || task.focusActive) arrangements.push('今日重点');
  if (task.estimateMinutes !== null) arrangements.push('初始估计');
  if (task.nextAction) arrangements.push('下一步');
  if (task.workDays?.length) arrangements.push('今日安排记录');
  if (task.workRhythm?.length) arrangements.push('每周节奏');
  if (task.workDeadlines?.length) arrangements.push('节奏截止');
  if (task.reminder || task.reminderRecurrence) arrangements.push('提醒');
  if (task.recurrence) arrangements.push('重复安排');
  if (task.reviewSchedule?.enabled) arrangements.push('定期审视');
  if (task.isProject) arrangements.push('项目标记');
  if (task.availability === 'paused') arrangements.push('暂停状态');
  if (
    task.dependencyPlan ||
    state.tasks.some(o => o.dependencyPlan?.predecessors.some(e => e.id === task.id))
  )
    arrangements.push('前置/后置依赖');
  return { blocked: null, arrangements };
}

/** Remove execution-only fields when a task becomes information. */
export function clearTaskExecutionMetadata(task: Task) {
  task.plannedDate = null;
  task.dueAt = null;
  task.focusDate = null;
  delete task.focusActive;
  delete task.focusStartedOn;
  task.estimateMinutes = null;
  task.reminder = null;
  delete task.reminderRecurrence;
  task.recurrence = null;
  task.reviewSchedule = null;
  task.isProject = false;
  task.availability = 'active';
  delete task.dependencyPlan;
  delete task.workDays;
  delete task.workRhythm;
  delete task.workDeadlines;
  task.nextAction = '';
}
