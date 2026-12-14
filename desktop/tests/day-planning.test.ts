import test from 'node:test';
import assert from 'node:assert/strict';
import { JournalService } from '../core/service';
import { emptyState, shiftDate, type JournalState, type WorkRhythm } from '../core/types';
import {
  planActualMs,
  workPlanFor,
  workRows,
  nextPlannedWorkDay,
  rhythmOn,
} from '../core/work-plan';
import { weeklyAdjustments } from '../core/weekly-adjustments';

const today = '2026-10-19';
const rule: WorkRhythm = { weekdays: [1, 3, 5], minutes: 45, time: '19:00', until: null };
function setup() {
  const store = {
    state: emptyState(),
    path: 'planning unit tests',
    load() {
      return structuredClone(this.state);
    },
    save(s: JournalState) {
      this.state = structuredClone(s);
    },
    close() {},
  };
  const clock = { now: () => Date.parse(today + 'T12:30'), monotonic: () => 0 };
  const service = new JournalService(store, clock);
  const command = (type: string, payload: Record<string, unknown>) =>
    service.execute({ type, payload });
  const id = command('task.save', { title: '备考' }).state.tasks.at(-1)!.id;
  const task = () => service.snapshot().state.tasks.find(t => t.id === id)!;
  const slot = (date = today) => workPlanFor(task(), date);
  const choose = () => command('work-day.choose', { id, selected: true });
  const weekly = () => command('work-rhythm.set', { id, rule });
  const edit = (action: string, date = today, minutes = 20, time: string | null = '15:30') =>
    command('work-day.edit', { id, date, action, minutes, time });
  return { store, clock, service, command, id, task, slot, choose, weekly, edit };
}
test('weekly minutes override defaults in either order, but explicit one-day edits survive a restart', () => {
  for (const first of [true, false]) {
    const { choose, weekly, edit, slot, store, service, clock, id } = setup();
    if (first) {
      choose();
      weekly();
    } else {
      weekly();
      choose();
    }
    assert.equal(slot()?.minutes, 45);
    assert.ok(slot()?.time);
    edit('edit');
    weekly();
    assert.equal(slot()?.minutes, 20);
    assert.equal(slot('2026-10-21')?.minutes, 45);
    assert.equal(service.snapshot().state.settings.targetMinutes, 25);
    service.shutdown();
    const reopened = new JournalService(store, clock);
    const t = reopened.snapshot().state.tasks.find(t => t.id === id)!;
    assert.equal(workPlanFor(t, today)?.minutes, 20);
    assert.equal(workPlanFor(t, today)?.custom, true);
    reopened.shutdown();
  }
});
test('wrapping a day preserves work and future plans, skipping and completing the whole item are independent and undoable', () => {
  const { command, weekly, edit, slot, task, id, service } = setup();
  weekly();
  command('session.manual', { taskId: id, date: today, minutes: 20 });
  const undo = (receipt?: string) => {
    assert.ok(receipt);
    command('history.undo', { receipt });
  };
  const close = edit('close');
  assert.equal(task().status, 'open');
  assert.ok(slot()?.closed);
  assert.equal(planActualMs(close.state, id, today), 1200000);
  assert.equal(nextPlannedWorkDay(task(), today)?.date, '2026-10-21');
  undo(close.undoReceipt);
  assert.equal(slot()?.closed, false);
  const skip = edit('skip');
  assert.equal(slot(), null);
  assert.equal(slot('2026-10-21')?.minutes, 45);
  undo(skip.undoReceipt);
  const done = command('task.status', { id, status: 'done' });
  assert.ok(task().completedAt);
  assert.equal(workRows(done.state, '2026-10-21').length, 0);
  undo(done.undoReceipt);
  assert.equal(workRows(service.snapshot().state, '2026-10-21').length, 1);
  assert.equal(planActualMs(service.snapshot().state, id, today), 1200000);
  service.shutdown();
});
test('future exceptions reset independently, historic or malformed changes are rejected, expiry releases the task', () => {
  const { command, weekly, edit, slot, task, id, service } = setup();
  weekly();
  const next = '2026-10-21';
  edit('edit', next);
  assert.equal(slot()?.minutes, 45);
  assert.equal(slot(next)?.minutes, 20);
  edit('reset', next);
  assert.equal(slot(next)?.minutes, 45);
  assert.throws(() => edit('close', next));
  assert.throws(() => edit('edit', '2026-10-18'));
  assert.throws(() => edit('edit', next, 0));
  assert.throws(() => edit('edit', next, 60, '25:00'));
  command('work-rhythm.set', { id, rule: { ...rule, until: today } });
  assert.equal(rhythmOn(task(), next), null);
  assert.equal(slot(next), null);
  edit('close');
  assert.equal(service.snapshot().state.sessions.length, 0);
  assert.equal(task().status, 'open');
  service.shutdown();
});
test('a calendar weekly change begins at the clicked occurrence, retaining earlier plans and exceptions', () => {
  const { id, command, slot, edit, weekly, service } = setup();
  weekly();
  const from = '2026-10-23';
  edit('edit', '2026-10-21', 18);
  const result = command('work-rhythm.set', { id, from, rule: { ...rule, minutes: 60 } });
  assert.equal(slot()?.minutes, 45);
  assert.equal(slot('2026-10-21')?.minutes, 18);
  assert.equal(slot(from)?.minutes, 60);
  command('history.undo', { receipt: result.undoReceipt });
  assert.equal(slot(from)?.minutes, 45);
  assert.throws(() => command('work-rhythm.set', { id, from: '2026-10-18', rule }));
  service.shutdown();
});
test('weekly review adapts to recorded lengths, never fabricates a gap for skipped or deliberately wrapped days', () => {
  for (const minutes of [4, 20, 60, 0]) {
    const { command, id, service, clock, weekly } = setup();
    weekly();
    clock.now = () => Date.parse(shiftDate(today, 12) + 'T12:30');
    const days = [0, 2, 4, 7, 9, 11];
    for (const d of days)
      if (minutes) command('session.manual', { taskId: id, date: shiftDate(today, d), minutes });
    const state = service.snapshot().state,
      t = state.tasks.find(t => t.id === id)!;
    const friday = shiftDate(today, 11),
      [row] = weeklyAdjustments(state, shiftDate(friday, 1));
    assert.equal(row.count, 3);
    assert.equal(row.logged, minutes ? 3 : 0);
    assert.equal(row.minutes, minutes * 3);
    if (minutes)
      assert.equal(row.suggestion?.rule.minutes, minutes === 4 ? 10 : minutes === 20 ? 25 : 60);
    else {
      assert.equal(row.suggestion?.rule.weekdays.length, 2);
      assert.match(row.hint, /暂无记录/);
      t.workDays = [
        { date: friday, minutes: null },
        { date: shiftDate(friday, -2), minutes: 45, closed: true },
      ];
      const [adjusted] = weeklyAdjustments(state, shiftDate(friday, 1));
      assert.equal(adjusted.count, 2);
      assert.equal(adjusted.missing, shiftDate(friday, -4));
    }
    service.shutdown();
  }
});
