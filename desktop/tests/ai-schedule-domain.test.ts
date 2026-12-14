import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JournalService } from '../core/service';
import { controlCommand, ControlInputError } from '../core/control-api';
import { emptyState, type JournalState } from '../core/types';
class Store {
  path = 'atomic plan synthetic';
  state = emptyState();
  load() {
    return structuredClone(this.state);
  }
  save(s: JournalState) {
    this.state = structuredClone(s);
  }
  close() {}
}
function setup() {
  const clock = {
      time: Date.parse('2026-11-05T12:00:00'),
      now() {
        return this.time;
      },
      monotonic() {
        return this.time;
      },
    },
    s = new JournalService(new Store(), clock);
  const add = (title: string, date: string, dueAt: string) =>
    s
      .execute({ type: 'task.save', payload: { title, plannedDate: date, dueAt, parentId: null } })
      .state.tasks.at(-1)!.id;
  const api = (payload: Record<string, unknown>) =>
    s.execute(controlCommand({ type: 'task.plan', payload }, s.snapshot()));
  return { s, add, api };
}
const task = (s: JournalService, id: string) => s.snapshot().state.tasks.find(t => t.id === id)!;
test('API task.plan moves both dates together, retains effort and performs one-step undo with dependency cascade', () => {
  const { s, add, api } = setup(),
    a = add('前置', '2026-11-03', '2026-11-06'),
    b = add('后项', '2026-11-07', '2026-11-09');
  s.execute({ type: 'dependency.set', payload: { id: b, predecessorIds: [a] } });
  s.execute({
    type: 'session.manual',
    payload: { taskId: a, date: '2026-11-04', minutes: 15, summary: '已有投入' },
  });
  const sessions = structuredClone(s.snapshot().state.sessions);
  api({ id: a, date: '2026-11-01', dueAt: '2026-11-03' });
  assert.deepEqual(
    [task(s, a).plannedDate, task(s, a).dueAt, task(s, b).plannedDate, task(s, b).dueAt],
    ['2026-11-01', '2026-11-03', '2026-11-04', '2026-11-06'],
  );
  s.execute({ type: 'history.undo' });
  assert.deepEqual(
    [task(s, a).plannedDate, task(s, a).dueAt, task(s, b).plannedDate, task(s, b).dueAt],
    ['2026-11-03', '2026-11-06', '2026-11-07', '2026-11-09'],
  );
  assert.deepEqual(s.snapshot().state.sessions, sessions);
  api({ id: a, date: '2026-11-09', dueAt: '2026-11-12' });
  assert.deepEqual(
    [task(s, a).plannedDate, task(s, a).dueAt, task(s, b).plannedDate, task(s, b).dueAt],
    ['2026-11-09', '2026-11-12', '2026-11-13', '2026-11-15'],
  );
  assert.deepEqual(s.snapshot().state.sessions, sessions);
});
test('API validation and domain schedule failures are atomic; omitted due stays, explicit null clears', () => {
  const { s, add, api } = setup(),
    id = add('原安排', '2026-11-03', '2026-11-06');
  const before = s.snapshot().state;
  assert.throws(() => api({ id, date: '2026-11-10', dueAt: '2026-11-09' }), /截止/);
  assert.deepEqual(s.snapshot().state, before);
  assert.throws(
    () => controlCommand({ type: 'task.plan', payload: { id, dueAt: null } }, s.snapshot()),
    ControlInputError,
  );
  assert.throws(
    () =>
      controlCommand(
        { type: 'task.plan', payload: { id, date: '2026-11-03T00:00:00Z' } },
        s.snapshot(),
      ),
    ControlInputError,
  );
  assert.throws(() => api({ id, date: '2026-02-30' }));
  assert.deepEqual(s.snapshot().state, before);
  api({ id, date: '2026-11-04' });
  assert.equal(task(s, id).dueAt, '2026-11-06');
  api({ id, date: null, dueAt: null });
  assert.equal(task(s, id).plannedDate, null);
  assert.equal(task(s, id).dueAt, null);
});
test('API plan rejects group and note while preserving their contents', () => {
  const { s, api } = setup();
  for (const itemType of ['group', 'note']) {
    const id = s
      .execute({
        type: 'outline.create',
        payload: { title: '非任务', kind: itemType, parentId: null },
      })
      .state.tasks.at(-1)!.id;
    const before = s.snapshot().state;
    assert.throws(() => api({ id, date: '2026-11-03', dueAt: '2026-11-05' }));
    assert.deepEqual(s.snapshot().state, before);
  }
});
test('plan can atomically clear deadline and schedule review, with one undo and no fabricated review or effort', () => {
  const { s, add, api } = setup(),
    a = add('前置', '2026-11-03', '2026-11-06'),
    b = add('后项', '2026-11-07', '2026-11-09');
  s.execute({ type: 'dependency.set', payload: { id: b, predecessorIds: [a] } });
  s.execute({
    type: 'item-review.configure',
    payload: {
      id: a,
      enabled: true,
      nextDate: '2026-11-08',
      interval: { unit: 'weeks', count: 2 },
    },
  });
  s.execute({ type: 'session.manual', payload: { taskId: a, date: '2026-11-04', minutes: 15 } });
  const before = s.snapshot().state;
  api({ id: a, date: '2026-11-04', dueAt: null, review: { nextDate: '2026-11-07' } });
  const state = s.snapshot().state,
    t = task(s, a);
  assert.equal(t.dueAt, null);
  assert.equal(t.plannedDate, '2026-11-04');
  assert.deepEqual(t.reviewSchedule, {
    enabled: true,
    nextDate: '2026-11-07',
    interval: { unit: 'weeks', count: 2 },
    lastReviewedAt: null,
  });
  assert.equal(task(s, b).dueAt, '2026-11-09');
  assert.deepEqual(state.itemReviews, before.itemReviews);
  assert.deepEqual(state.sessions, before.sessions);
  assert.equal(state.activities!.length, before.activities!.length + 1);
  s.execute({ type: 'history.undo' });
  assert.equal(task(s, a).dueAt, '2026-11-06');
  assert.equal(task(s, a).plannedDate, '2026-11-03');
  assert.deepEqual(task(s, a).reviewSchedule, before.tasks.find(t => t.id === a)!.reviewSchedule);
  assert.deepEqual(s.snapshot().state.sessions, before.sessions);
});
test('review fallback validates strictly, rejects past dates atomically and defaults to once', () => {
  const { s, add, api } = setup(),
    id = add('事项', '2026-11-03', '2026-11-06'),
    before = s.snapshot().state;
  for (const review of [
    { nextDate: '2026-11-04' },
    { nextDate: '2026-11-08', pause: true },
    { nextDate: '2026-11-08', interval: { unit: 'days', count: 1.5 } },
    { nextDate: '2026-11-08', interval: { unit: 'days', count: 1, extra: true } },
    null,
  ]) {
    assert.throws(() => api({ id, date: '2026-11-04', dueAt: null, review }));
    assert.deepEqual(s.snapshot().state, before);
  }
  api({ id, date: '2026-11-04', dueAt: null, review: { nextDate: '2026-11-05' } });
  assert.deepEqual(task(s, id).reviewSchedule, {
    enabled: true,
    nextDate: '2026-11-05',
    interval: { unit: 'once', count: 1 },
    lastReviewedAt: null,
  });
});
