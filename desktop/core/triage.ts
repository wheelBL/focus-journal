import { deadlineTime, isDeadlineOverdue } from './deadlines';
import { isTask } from './item-kind';
import { outlineIndex, type OutlineIndex } from './outline';
import { localDate, taskMs, type JournalState, type Task } from './types';

export type OverdueTone = 'none' | 'recent' | 'stale';
export type TriageQueueKind = 'overdue' | 'unstarted' | 'unplanned';

export function overdueSeverity(dueAt: string | null | undefined, now: string): OverdueTone {
  if (!dueAt || !isDeadlineOverdue(dueAt, now)) return 'none';
  const elapsedDays = (Date.parse(now) - deadlineTime(dueAt)) / 86400000;
  return elapsedDays > 7 ? 'stale' : 'recent';
}

export function triageQueues(
  state: JournalState,
  now: string,
  index: OutlineIndex = outlineIndex(state),
): Record<TriageQueueKind, Task[]> {
  const today = localDate(now),
    nowMs = Date.parse(now),
    hidden = new Set<string>();
  for (const node of index.ordered) {
    const task = node.record as Task;
    if (
      (node.parentId && hidden.has(node.parentId)) ||
      task.deletedAt ||
      task.archived ||
      task.availability === 'paused' ||
      task.status !== 'open'
    ) {
      hidden.add(node.id);
    }
  }
  const actionable = state.tasks.filter(
    t =>
      isTask(t) &&
      t.id !== 'inbox' &&
      t.status === 'open' &&
      !t.ownership &&
      t.availability !== 'paused' &&
      !t.deletedAt &&
      !t.archived &&
      !(t.parentId && hidden.has(t.parentId)),
  );
  const overdue: Task[] = [],
    unstarted: Task[] = [],
    unplanned: Task[] = [];
  for (const task of actionable) {
    if (isDeadlineOverdue(task.dueAt, now)) {
      overdue.push(task);
      continue;
    }
    const createdMs = Date.parse(task.createdAt);
    if (
      !task.startedAt &&
      taskMs(state, task.id) === 0 &&
      Number.isFinite(createdMs) &&
      nowMs - createdMs >= 14 * 86400000
    ) {
      unstarted.push(task);
      continue;
    }
    const plannedToday = task.workDays?.some(
      w => w.date === today && w.minutes !== null && !w.closed,
    );
    if (
      !task.plannedDate &&
      !task.dueAt &&
      !task.focusActive &&
      !task.workRhythm?.length &&
      !plannedToday
    ) {
      unplanned.push(task);
    }
  }
  overdue.sort((a, b) => deadlineTime(b.dueAt!) - deadlineTime(a.dueAt!));
  unstarted.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  unplanned.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  return { overdue, unstarted, unplanned };
}

export function todayCapacity(
  rows: { task: Task; minutes: number | null; closed: boolean }[],
  defaultTargetMinutes: number,
) {
  const active = rows.filter(r => !r.closed && r.task.status === 'open'),
    count = active.length,
    estimatedMinutes = active.reduce(
      (sum, r) => sum + (r.minutes ?? r.task.estimateMinutes ?? defaultTargetMinutes),
      0,
    ),
    maxItems = 3,
    maxMinutes = 240;
  return {
    count,
    estimatedMinutes,
    maxItems,
    maxMinutes,
    overloaded: count > maxItems || estimatedMinutes > maxMinutes,
  };
}
