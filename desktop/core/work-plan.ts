import { isTask } from './item-kind';
import { blockedReason } from './item-state';
import { deadlineTime } from './deadlines';
import { branchIds, outlineIndex, type OutlineIndex } from './outline';
import { day, number, required } from './validation';
import {
  localDate,
  sessionMsOnDate,
  shiftDate,
  type JournalState,
  type Task,
  type WorkRhythm,
} from './types';

export function availableToPlan(task: Task, index: OutlineIndex) {
  return task.id !== 'inbox' && isTask(task) && !task.ownership && !blockedReason(index, task.id);
}

export function rhythmOn(task: Task, date: string) {
  const rule = task.workRhythm?.findLast(change => change.from <= date)?.rule;
  return rule && (!rule.until || rule.until >= date) ? rule : null;
}

export function workRule(raw: unknown, date: string): WorkRhythm | null {
  if (raw === null) return null;
  const value = raw as Partial<WorkRhythm> | null;
  if (
    !value ||
    !Array.isArray(value.weekdays) ||
    !value.weekdays.length ||
    value.weekdays.some(n => !Number.isInteger(n) || n < 0 || n > 6)
  )
    throw Error('请选择每周要做的日子。');
  const minutes = slotMinutes(value.minutes);
  const time = value.time === null ? null : required(value.time, 5);
  if (time && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('请选择有效的开始时刻。');
  const until = value.until === null ? null : day(value.until);
  if (until && until < date) throw Error('结束日期不能早于今天。');
  return { weekdays: [...new Set(value.weekdays)].sort(), minutes, time, until };
}

export function slotMinutes(raw: unknown) {
  const minutes = number(raw, 1, 720);
  if (!Number.isInteger(minutes)) throw Error('请填写 1–720 之间的整分钟。');
  return minutes;
}

export function slotTime(raw: unknown) {
  if (raw === null) return null;
  if (typeof raw !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(raw))
    throw Error('请选择有效的开始时刻。');
  return raw;
}

function localSlot(date: string, time: string | null) {
  if (!time) return null;
  const start = new Date(date + 'T' + time);
  return start.getHours() === Number(time.slice(0, 2)) &&
    start.getMinutes() === Number(time.slice(3))
    ? start.toISOString()
    : null;
}

export function workPlanFor(task: Task, date: string) {
  if (!task.workRhythm?.length && !task.workDays?.length) return null;
  const rule = rhythmOn(task, date);
  const choice = task.workDays?.find(entry => entry.date === date);
  if (choice?.minutes === null) return null;
  const scheduled = rule && rule.weekdays.includes(new Date(date + 'T12:00').getDay());
  const baseTime = scheduled ? localSlot(date, rule.time) : null;
  const cutoff = task.workDeadlines
    ? task.workDeadlines.findLast(change => change.from <= date)?.at
    : task.dueAt;
  const due = cutoff ? deadlineTime(cutoff) : Infinity;
  const usable = scheduled && Date.parse(baseTime ?? date + 'T00:00') < due;
  if (!choice && !usable) return null;
  const custom = choice?.explicit === true;
  const minutes = choice && (custom || choice.closed || !usable) ? choice.minutes! : rule!.minutes;
  const time = choice?.time !== undefined ? localSlot(date, choice.time) : usable ? baseTime : null;
  return {
    minutes,
    time,
    manual: (!!choice && !usable) || custom,
    custom,
    closed: !!choice?.closed,
  };
}

function replaceDay(task: Task, date: string, choice?: NonNullable<Task['workDays']>[number]) {
  const days = (task.workDays ?? []).filter(entry => entry.date !== date);
  if (choice) days.push(choice);
  task.workDays = days;
}

export function nextPlannedWorkDay(task: Task, from: string) {
  // Include room for a skipped occurrence on a weekly plan. Explicit later dates
  // can still be inspected in the calendar when there is no weekly rule.
  for (let d = 0; d < 29; d++) {
    const date = shiftDate(from, d),
      plan = workPlanFor(task, date);
    if (plan && !plan.closed) return { date, ...plan };
  }
  return null;
}

export function chooseWorkDay(
  task: Task,
  date: string,
  selected: boolean,
  minutes: number,
  override?: unknown,
) {
  const existing = workPlanFor(task, date);
  if (override !== undefined) {
    if (!selected) throw Error('取消当天安排时不能指定时长。');
    const choice = task.workDays?.find(entry => entry.date === date);
    replaceDay(task, date, { ...choice, date, minutes: slotMinutes(override), explicit: true });
    return;
  }
  if (!!existing === selected) return;
  const automatic = workPlanFor({ ...task, workDays: undefined }, date);
  if (selected) replaceDay(task, date, automatic ? undefined : { date, minutes });
  else replaceDay(task, date, automatic ? { date, minutes: null } : undefined);
}

export function editWorkDay(task: Task, today: string, p: Record<string, unknown>) {
  const date = day(p.date),
    current = workPlanFor(task, date);
  if (date < today) throw Error('不能修改过去的计划，可在时间线补记实际时长。');
  if (!current) throw Error('这次安排已经变动，请重新打开。');
  const existing = task.workDays?.find(entry => entry.date === date);
  switch (p.action) {
    case 'close':
    case 'reopen': {
      if (date !== today) throw Error('只能收尾今天的安排。');
      const closed = p.action === 'close';
      if (current.closed === closed) return;
      const automatic = workPlanFor({ ...task, workDays: undefined }, date);
      replaceDay(
        task,
        date,
        !closed && automatic && !existing?.explicit
          ? undefined
          : { ...existing, date, minutes: current.minutes, closed },
      );
      return;
    }
    case 'skip':
      replaceDay(task, date, { date, minutes: null });
      return;
    case 'reset': {
      if (!workPlanFor({ ...task, workDays: undefined }, date))
        throw Error('当天没有可恢复的每周安排。');
      replaceDay(task, date);
      return;
    }
    case 'edit': {
      const time = slotTime(p.time),
        minutes = slotMinutes(p.minutes);
      const at = localSlot(date, time);
      if (time && !at) throw Error('这个时刻在当地不存在，请换个时刻。');
      if (task.dueAt && at && Date.parse(at) >= deadlineTime(task.dueAt))
        throw Error('开始时刻不能晚于或等于截止时间。');
      replaceDay(task, date, { date, minutes, time, explicit: true, closed: current.closed });
      return;
    }
    default:
      throw Error('不支持的当天安排操作。');
  }
}

export function workRows(
  state: JournalState,
  date: string,
  index = outlineIndex(state),
  mode: 'upcoming' | 'today' | 'history' = 'upcoming',
) {
  const result = [];
  for (const task of state.tasks) {
    const plan = workPlanFor(task, date);
    if (!plan) continue;
    const finishedToday =
      mode === 'today' &&
      task.status === 'done' &&
      !!task.completedAt &&
      localDate(task.completedAt) === date &&
      !task.deletedAt &&
      !task.archived;
    if (mode === 'history') {
      if (
        (task.createdAt && localDate(task.createdAt) > date) ||
        (task.status === 'done' && task.completedAt && localDate(task.completedAt) < date)
      )
        continue;
      if (
        (task.deletedAt && localDate(task.deletedAt) < date) ||
        (task.status === 'handed-off' && task.ownership?.at && localDate(task.ownership.at) < date)
      )
        continue;
    } else if (!finishedToday && !availableToPlan(task, index)) continue;
    result.push({ task, ...plan });
  }
  return result.sort(
    (a, b) =>
      (a.time && b.time ? a.time.localeCompare(b.time) : Number(!!b.time) - Number(!!a.time)) ||
      Number(b.manual) - Number(a.manual),
  );
}

// One immutable snapshot and outline can serve all plans, yesterday and weekly adjustments.
const effortIndexes = new WeakMap<
  OutlineIndex,
  { source: JournalState['sessions']; byTask: Map<string, JournalState['sessions']> }
>();
function sessionsByTask(state: JournalState, index: OutlineIndex) {
  const old = effortIndexes.get(index);
  if (old?.source === state.sessions) return old.byTask;
  const byTask = new Map<string, JournalState['sessions']>();
  for (const session of state.sessions) {
    if (!session.taskId) continue;
    const rows = byTask.get(session.taskId);
    if (rows) rows.push(session);
    else byTask.set(session.taskId, [session]);
  }
  effortIndexes.set(index, { source: state.sessions, byTask });
  return byTask;
}

export function directActualMs(
  state: JournalState,
  taskId: string,
  date: string,
  index: OutlineIndex,
) {
  return (sessionsByTask(state, index).get(taskId) ?? []).reduce(
    (ms, session) => ms + sessionMsOnDate(session, date),
    0,
  );
}

/** Time from a descendant advances each enclosing plan once, including overlapping timers. */
export function planActualMs(
  state: JournalState,
  taskId: string,
  date: string,
  index = outlineIndex(state),
) {
  const branch = branchIds(index, taskId);
  const from = Date.parse(date + 'T00:00'),
    to = Date.parse(shiftDate(date, 1) + 'T00:00');
  let untimed = 0;
  const edges: { time: number; rate: number; start: boolean }[] = [];
  const byTask = sessionsByTask(state, index);
  for (const id of branch)
    for (const session of byTask.get(id) ?? []) {
      if (!session.segments.length) {
        untimed += sessionMsOnDate(session, date);
        continue;
      }
      for (const segment of session.segments) {
        const a = Date.parse(segment.start),
          b = Date.parse(segment.end);
        const start = Math.max(from, a),
          end = Math.min(to, b);
        if (end > start && segment.durationMs > 0) {
          const rate = segment.durationMs / (b - a);
          edges.push({ time: start, rate, start: true }, { time: end, rate, start: false });
        } else if (b <= a && localDate(a) === date) untimed += segment.durationMs;
      }
    }
  let previous = from,
    covered = 0,
    rate = 0;
  const active = new Map<number, number>();
  for (const edge of edges.sort((a, b) => a.time - b.time)) {
    covered += (edge.time - previous) * rate;
    previous = edge.time;
    const count = (active.get(edge.rate) ?? 0) + (edge.start ? 1 : -1);
    if (count > 0) active.set(edge.rate, count);
    else active.delete(edge.rate);
    if (edge.start) rate = Math.max(rate, edge.rate);
    else if (edge.rate === rate && !active.has(rate)) {
      rate = 0;
      for (const remaining of active.keys()) rate = Math.max(rate, remaining);
    }
  }
  return covered + untimed;
}

export function shorterRhythm(
  state: JournalState,
  task: Task,
  date: string,
  index = outlineIndex(state),
) {
  const rule = rhythmOn(task, date);
  if (!rule || rule.minutes <= 15 || !availableToPlan(task, index)) return null;
  const samples: number[] = [];
  for (let pass = 0; pass < 21 && samples.length < 3; pass++) {
    const on = shiftDate(date, -pass),
      plan = workPlanFor(task, on);
    if (!plan || plan.manual || plan.minutes !== rule.minutes) continue;
    const actual = planActualMs(state, task.id, on, index) / 60000;
    if (actual >= 5) samples.push(actual);
  }
  if (samples.length < 3 || samples.some(minutes => minutes > rule.minutes * 0.75)) return null;
  const median = samples.sort((a, b) => a - b)[1];
  return { observed: Math.round(median), minutes: Math.ceil(median / 5) * 5 + 5, rule };
}
