import { branchIds, outlineIndex } from './outline';
import { availableToPlan, planActualMs, rhythmOn, workPlanFor } from './work-plan';
import { localDate, shiftDate, type JournalState, type WorkRhythm, type Task } from './types';

type Adjustment = {
  task: Task;
  count: number;
  logged: number;
  minutes: number;
  interruptions: number;
  missing: string | undefined;
  hint: string;
  canAdjust: boolean;
  suggestion?: { rule: WorkRhythm; label: string };
};
const weekday = (date: string) => new Date(date + 'T12:00').getDay();
const planned = (rule: WorkRhythm, date: string) => rule.weekdays.includes(weekday(date));
const median = (numbers: number[]) =>
  [...numbers].sort((a, b) => a - b)[Math.floor(numbers.length / 2)];
const clock = (minutes: number) =>
  String(Math.floor(minutes / 60) % 24).padStart(2, '0') +
  ':' +
  String(minutes % 60).padStart(2, '0');

/** Only elapsed dates are eligible for a missing record. Skips, manual exceptions and
 * deliberate wraps without timing must never create a missed-work diagnosis. */
export function weeklyAdjustments(state: JournalState, today: string): Adjustment[] {
  const result: Adjustment[] = [],
    tomorrow = shiftDate(today, 1),
    weekStart = shiftDate(today, -((weekday(today) + 6) % 7));
  const candidates = state.tasks.filter(
    t => t.workRhythm?.length && t.status === 'open' && !t.archived && !t.deletedAt,
  );
  if (!candidates.length) return result;
  const index = outlineIndex(state);
  const sessions = new Map<string, JournalState['sessions']>();
  for (const s of state.sessions) {
    if (!s.taskId || s.durationMs <= 0 || !s.start) continue;
    const records = sessions.get(s.taskId);
    if (records) records.push(s);
    else sessions.set(s.taskId, [s]);
  }
  for (const task of candidates) {
    if (!availableToPlan(task, index)) continue;
    const next = rhythmOn(task, tomorrow);
    const observations: {
      date: string;
      ms: number;
      expected: number;
      closed: boolean;
      custom: boolean;
    }[] = [];
    for (let i = 0; i < 28; i++) {
      const date = shiftDate(today, -i),
        plan = workPlanFor(task, date);
      const rule = rhythmOn(task, date);
      if (
        !plan ||
        !rule ||
        !planned(rule, date) ||
        (task.createdAt && date < localDate(task.createdAt))
      )
        continue;
      const ms = planActualMs(state, task.id, date, index);
      if (
        !i &&
        !plan.closed &&
        (!ms || state.sessions.some(s => s.taskId === task.id && s.status !== 'ended'))
      )
        continue;
      observations.push({
        date,
        ms,
        closed: plan.closed,
        expected: plan.minutes,
        custom: plan.custom,
      });
    }
    const week = observations.filter(o => o.date >= weekStart);
    if (!week.length) continue;
    const logged = week.filter(o => o.ms > 0),
      missing = week.find(o => !o.ms && !o.closed)?.date;
    const times = new Map<string, number>();
    let interruptions = 0;
    for (const id of branchIds(index, task.id))
      for (const record of sessions.get(id) ?? []) {
        const start = new Date(record.start!),
          date = localDate(start);
        if (date >= weekStart && date <= today && record.segments.length > 1) interruptions++;
        const offset = start.getHours() * 60 + start.getMinutes();
        if (offset < (times.get(date) ?? Infinity)) times.set(date, offset);
      }
    const row: Adjustment = {
      task,
      count: week.length,
      logged: logged.length,
      minutes: Math.round(logged.reduce((sum, o) => sum + o.ms, 0) / 60000),
      missing,
      interruptions,
      canAdjust: !!next,
      hint: missing
        ? '有些日子暂无记录，可以补记，也可以保持原样。'
        : '已按实际记录汇总，后续计划不变。',
    };
    result.push(row);
    if (!next) continue;
    const recent = observations.filter(
      o => !o.custom && o.expected === next.minutes && planned(next, o.date),
    );
    const samples = recent
      .filter(o => o.ms > 0)
      .slice(0, 3)
      .map(o => o.ms / 60000);
    const gaps = recent.slice(0, 4).filter(o => !o.ms && !o.closed);
    const starts = recent.flatMap(o => (times.has(o.date) ? [times.get(o.date)!] : [])).slice(0, 5);
    const weeklyTime = next.time?.split(':').map(Number);
    const typical = starts.length ? Math.round(median(starts) / 15) * 15 : 0;
    if (gaps.length >= 2) {
      row.hint =
        '最近 ' +
        recent.slice(0, 4).length +
        ' 次安排中，' +
        gaps.length +
        ' 次暂无记录。可以检查时间是否合适，也可以把任务拆小。';
      if (next.weekdays.length > 1) {
        const least = next.weekdays.find(d => {
          const days = recent.filter(o => weekday(o.date) === d);
          return days.length >= 2 && days.every(o => !o.ms && !o.closed);
        });
        if (least !== undefined)
          row.suggestion = {
            label: '每周取消周' + '日一二三四五六'[least],
            rule: { ...next, weekdays: next.weekdays.filter(day => day !== least) },
          };
      }
    } else if (samples.length === 3) {
      const usual = median(samples);
      const shorter = samples.every(m => m <= next.minutes * 0.75),
        longer = samples.every(m => m >= next.minutes * 1.25);
      const minutes = Math.min(720, Math.max(5, Math.ceil(usual / 5) * 5 + (shorter ? 5 : 0)));
      if ((shorter && minutes < next.minutes) || (longer && minutes > next.minutes)) {
        row.hint =
          '最近 3 次有记录的日子通常用了 ' +
          Math.round(usual) +
          ' 分钟，原计划每次 ' +
          next.minutes +
          ' 分钟。' +
          (longer ? '建议给其他任务少排一些时间。' : '可以先把单次安排缩短。');
        row.suggestion = { label: '每次改为 ' + minutes + ' 分钟', rule: { ...next, minutes } };
      }
    }
    if (
      !row.suggestion &&
      weeklyTime &&
      starts.length >= 3 &&
      typical < 1440 &&
      starts.every(t => Math.abs(t - typical) <= 45) &&
      Math.abs(weeklyTime[0] * 60 + weeklyTime[1] - typical) >= 60
    ) {
      row.hint =
        '最近 ' +
        starts.length +
        ' 次多在 ' +
        clock(typical) +
        ' 左右开始，原安排是 ' +
        next.time +
        '。';
      row.suggestion = { label: '改到 ' + clock(typical), rule: { ...next, time: clock(typical) } };
    }
  }
  return result.sort(
    (a, b) => Number(!!b.suggestion) - Number(!!a.suggestion) || b.minutes - a.minutes,
  );
}
