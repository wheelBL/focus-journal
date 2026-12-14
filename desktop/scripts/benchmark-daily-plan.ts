// A repeatable model benchmark. Run with node --import tsx scripts/benchmark-daily-plan.ts
import { performance } from 'node:perf_hooks';
import { emptyState, shiftDate } from '../core/types';
import { outlineIndex } from '../core/outline';
import { workRows, planActualMs } from '../core/work-plan';
const state = emptyState(),
  date = '2026-12-12';
const createdAt = '2023-01-01T00:00:00.000Z';
for (let i = 0; i <= 1200; i++)
  state.tasks.push({
    id: 'sample-' + i,
    parentId: i ? 'sample-0' : null,
    itemType: i ? 'task' : 'group',
    title: 'Sample ' + i,
    projectId: null,
    outcome: '',
    nextAction: '',
    estimateMinutes: null,
    plannedDate: null,
    status: 'open',
    createdAt,
    startedAt: null,
    completedAt: null,
    ...(i >= 1 && i <= 24 ? { workDays: [{ date, minutes: 25 }] } : {}),
  });
for (let n = 0; n < 20000; n++) {
  const on = shiftDate(date, -Math.floor(n / 24)),
    start = new Date(on + 'T08:00:00').getTime() + (n % 24) * 30 * 60000;
  const from = new Date(start).toISOString(),
    to = new Date(start + 1200000).toISOString();
  state.sessions.push({
    id: 'effort-' + n,
    taskId: 'sample-' + (1 + (n % 1200)),
    date: on,
    start: from,
    end: to,
    status: 'ended',
    targetMinutes: 25,
    segments: [{ start: from, end: to, durationMs: 1200000 }],
    durationMs: 1200000,
    manual: false,
    summary: '',
    reminded: false,
    recovered: false,
    updatedAt: to,
  });
}
const samples: number[] = [];
for (let i = 0; i < 35; i++) {
  const model = { ...state, sessions: state.sessions.slice() };
  const start = performance.now(),
    index = outlineIndex(model),
    rows = workRows(model, date, index, 'today');
  const total = rows.reduce((sum, row) => sum + planActualMs(model, row.task.id, date, index), 0);
  if (total !== 24 * 1200000) throw Error('Incorrect plan total: ' + total);
  if (i >= 5) samples.push(performance.now() - start);
}
samples.sort((a, b) => a - b);
console.log(
  JSON.stringify({
    tasks: state.tasks.length,
    sessions: state.sessions.length,
    plans: 24,
    samples: samples.length,
    medianMs: samples[15],
    p95Ms: samples[28],
    above50: samples.filter(t => t > 50).length,
  }),
);
