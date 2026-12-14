import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JournalService } from '../core/service';
import { emptyState, type JournalState } from '../core/types';
function setup() {
  let state = emptyState(),
    fail = false;
  const clock = {
    time: Date.parse('2026-10-30T00:00:00Z'),
    mono: 0,
    now() {
      return this.time;
    },
    monotonic() {
      return this.mono;
    },
    advance(n: number) {
      this.time += n;
      this.mono += n;
    },
  };
  const service = new JournalService(
    {
      path: 'history-test',
      load: () => structuredClone(state),
      save: (s: JournalState) => {
        if (fail) throw Error('disk failure');
        state = structuredClone(s);
      },
      close() {},
    },
    clock,
  );
  const cmd = (type: string, payload: Record<string, unknown> = {}) =>
    service.execute({ type, payload });
  const item = (id: string) => service.snapshot().state.tasks.find(t => t.id === id)!;
  return {
    service,
    clock,
    cmd,
    item,
    fail: (v: boolean) => {
      fail = v;
    },
  };
}
test('chronological undo and redo preserve ended effort and never restart timers', () => {
  const h = setup(),
    id = h.cmd('task.save', { title: 'one', parentId: 'inbox' }).state.tasks.at(-1)!.id;
  h.cmd('focus.start', { taskId: id });
  h.clock.advance(1000);
  h.cmd('task.status', { id, status: 'done', confirmTimers: true });
  h.cmd('outline.patch', { id, field: 'title', value: 'two' });
  assert.throws(() => h.cmd('item.undo'), /最近/);
  h.cmd('history.undo');
  assert.equal(h.item(id).title, 'one');
  h.cmd('history.undo');
  assert.equal(h.item(id).status, 'open');
  assert.equal(h.service.snapshot().state.sessions[0].status, 'ended');
  assert.equal(h.service.snapshot().state.sessions[0].durationMs, 1000);
  h.cmd('history.redo');
  h.cmd('history.redo');
  assert.equal(h.item(id).title, 'two');
  assert.equal(h.item(id).status, 'done');
  assert.equal(h.service.snapshot().state.sessions[0].durationMs, 1000);
});
test('notes and reminders undo and redo edits', () => {
  const h = setup(),
    note = h
      .cmd('outline.create', { title: 'note', parentId: 'inbox', kind: 'note' })
      .state.tasks.at(-1)!.id;
  h.cmd('note.update', { id: note, title: 'changed', description: 'text' });
  h.cmd('history.undo');
  assert.equal(h.item(note).title, 'note');
  h.cmd('history.redo');
  assert.equal(h.item(note).description, 'text');
  const id = h
    .cmd('reminder.create', {
      title: 'r',
      parentId: 'inbox',
      at: '2026-11-01T00:00:00.000Z',
      rule: null,
    })
    .state.tasks.at(-1)!.id;
  h.cmd('reminder.update', {
    id,
    title: 'r2',
    description: 'body',
    at: '2026-11-02T00:00:00.000Z',
    rule: null,
  });
  h.cmd('history.undo');
  assert.equal(h.item(id).title, 'r');
  h.cmd('history.redo');
  assert.equal(h.item(id).title, 'r2');
});
test('failed persistence retains stacks, unrelated time passes, and a new edit clears redo', () => {
  const h = setup(),
    id = h.cmd('task.save', { title: 'one', parentId: 'inbox' }).state.tasks.at(-1)!.id;
  h.cmd('focus.start', { taskId: id });
  h.cmd('outline.patch', { id, field: 'title', value: 'two' });
  h.clock.advance(2000);
  h.fail(true);
  assert.throws(() => h.cmd('history.undo'), /disk/);
  assert.ok(h.service.snapshot().undoLabel);
  h.fail(false);
  h.cmd('history.undo');
  assert.equal(h.item(id).title, 'one');
  assert.equal(h.service.snapshot().timers[0].durationMs, 2000);
  h.cmd('outline.patch', { id, field: 'description', value: 'new' });
  assert.equal(h.service.snapshot().redoLabel, null);
  assert.throws(() => h.cmd('history.redo'));
});
test('creation cannot be undone after acquiring effort', () => {
  const h = setup(),
    id = h.cmd('task.save', { title: 'one', parentId: 'inbox' }).state.tasks.at(-1)!.id;
  h.cmd('focus.start', { taskId: id });
  assert.throws(() => h.cmd('history.undo'), /已有变化/);
  assert.ok(h.item(id));
  assert.ok(h.service.snapshot().undoLabel);
});
test('creation and recurring completion redo restore the same identities', () => {
  const h = setup(),
    id = h.cmd('task.save', { title: 'one', parentId: 'inbox' }).state.tasks.at(-1)!.id;
  h.cmd('history.undo');
  assert.equal(
    h.service.snapshot().state.tasks.some(t => t.id === id),
    false,
  );
  h.cmd('history.redo');
  assert.equal(h.item(id).title, 'one');
  h.cmd('recurrence.set', {
    id,
    rule: {
      mode: 'calendar',
      unit: 'day',
      interval: 1,
      anchor: '2026-10-30',
      weekdays: [],
      until: null,
    },
  });
  h.cmd('task.status', { id, status: 'done' });
  const next = h.item(id).recurrenceNextId!;
  assert.ok(h.item(next));
  h.cmd('history.undo');
  assert.equal(h.item(id).status, 'open');
  assert.equal(
    h.service.snapshot().state.tasks.some(t => t.id === next),
    false,
  );
  h.cmd('history.redo');
  assert.equal(h.item(id).recurrenceNextId, next);
  assert.ok(h.item(next));
});
test('redo write failure retains the redo entry and status does not replay timer', () => {
  const h = setup(),
    id = h.cmd('task.save', { title: 'one', parentId: 'inbox' }).state.tasks.at(-1)!.id;
  h.cmd('focus.start', { taskId: id });
  h.clock.advance(3000);
  h.cmd('task.status', { id, status: 'done', confirmTimers: true });
  h.cmd('history.undo');
  const activity = h.service.snapshot().state.activities!.length;
  h.fail(true);
  assert.throws(() => h.cmd('history.redo'), /disk/);
  assert.equal(h.item(id).status, 'open');
  assert.ok(h.service.snapshot().redoLabel);
  assert.equal(h.service.snapshot().state.activities!.length, activity);
  h.fail(false);
  h.cmd('history.redo');
  assert.equal(h.item(id).status, 'done');
  assert.equal(h.service.snapshot().state.sessions[0].durationMs, 3000);
  assert.equal(h.service.snapshot().timers.length, 0);
});
test('a fired reminder prevents restoring an outdated reminder state', () => {
  const h = setup(),
    id = h.cmd('task.save', { title: 'one', parentId: 'inbox' }).state.tasks.at(-1)!.id;
  h.cmd('item-reminder.set', { id, at: '2026-10-30T00:00:01.000Z' });
  h.clock.advance(2000);
  h.service.tick();
  assert.equal(h.item(id).reminder!.state, 'pending');
  assert.throws(() => h.cmd('history.undo'), /已有变化/);
  assert.equal(h.item(id).reminder!.state, 'pending');
  assert.ok(h.service.snapshot().undoLabel);
});
test('new children and external field collisions block history changes atomically', async () => {
  const { makeHistoryEntry } = await import('../core/history');
  const h = setup(),
    before = h.service.snapshot().state,
    id = h.cmd('task.save', { title: 'one', parentId: 'inbox' }).state.tasks.at(-1)!.id,
    after = h.service.snapshot().state;
  const entry = makeHistoryEntry(before, after, { label: 'create', category: 'organize' })!;
  const external = structuredClone(after);
  external.tasks.push({
    ...structuredClone(external.tasks.find(t => t.id === id)!),
    id: 'external-child',
    parentId: id,
  });
  assert.throws(() => entry.apply(external, 'undo'), /已有变化/);
  assert.ok(external.tasks.some(t => t.id === id));
  const edited = structuredClone(after);
  edited.tasks.find(t => t.id === id)!.title = 'API edit';
  assert.throws(() => entry.apply(edited, 'undo'), /已有变化/);
  assert.equal(edited.tasks.find(t => t.id === id)!.title, 'API edit');
});
test('redo completion blocks a newly started paused timer but preserves it', () => {
  const h = setup(),
    id = h.cmd('task.save', { title: 'one', parentId: 'inbox' }).state.tasks.at(-1)!.id;
  h.cmd('task.status', { id, status: 'done' });
  h.cmd('history.undo');
  h.cmd('focus.start', { taskId: id });
  h.cmd('focus.pause', { taskId: id });
  assert.throws(() => h.cmd('history.redo'), /已有变化/);
  assert.equal(h.item(id).status, 'open');
  assert.equal(h.service.snapshot().timers[0].paused, true);
  assert.ok(h.service.snapshot().redoLabel);
});
test('creation receipts identify only this committed command and never persist into snapshots', () => {
  const h = setup();
  h.cmd('task.save', { title: 'external', parentId: 'inbox' });
  const result = h.cmd('task.save', { title: 'own', parentId: 'inbox' }),
    id = result.state.tasks.find(t => t.title === 'own')!.id;
  assert.deepEqual(result.commandResult?.createdItemIds, [id]);
  assert.equal(h.service.snapshot().commandResult, undefined);
  h.fail(true);
  assert.throws(() => h.cmd('task.save', { title: 'failed', parentId: 'inbox' }), /disk/);
  assert.equal(
    h.service.snapshot().state.tasks.some(t => t.title === 'failed'),
    false,
  );
});
test('undoing creation after moves prunes dangling move records so backup roundtrip succeeds', () => {
  const h = setup(),
    group = h
      .cmd('outline.create', { kind: 'group', title: '目标分组', parentId: null })
      .state.tasks.at(-1)!.id,
    id = h
      .cmd('outline.create', { kind: 'task', title: '可撤销任务', parentId: 'inbox' })
      .state.tasks.at(-1)!.id;
  h.cmd('outline.move', { id, targetId: group, position: 'inside' });
  h.cmd('history.undo');
  h.cmd('history.undo');
  assert.equal(
    h.service.snapshot().state.tasks.some(t => t.id === id),
    false,
  );
  assert.equal(
    h.service.snapshot().state.moves.some(m => m.itemId === id),
    false,
  );
  const exported = h.service.exportJson();
  assert.doesNotThrow(() => h.service.importJson(exported));
});
test('undoing creation is blocked when saved views still scope to the created task', async () => {
  const { emptyFilter } = await import('../core/filters');
  const { condition, group, withRules } = await import('../core/filter-rules');
  const h = setup(),
    id = h
      .cmd('outline.create', { kind: 'task', title: '视图范围任务', parentId: 'inbox' })
      .state.tasks.at(-1)!.id;
  h.cmd('view.save', { name: '按范围', filter: { ...emptyFilter(), scopeId: id } });
  assert.throws(() => h.cmd('history.undo'), /已有变化/);
  assert.ok(h.item(id));
  const v2 = h
    .cmd('view.save', {
      name: '规则范围',
      filter: withRules(emptyFilter(), group([condition('scope', 'is', id)])),
    })
    .state.views.at(-1)!.id;
  h.cmd('view.delete', { id: h.service.snapshot().state.views[0].id });
  assert.throws(() => h.cmd('history.undo'), /已有变化/);
  h.cmd('view.delete', { id: v2 });
  h.cmd('history.undo');
  assert.equal(
    h.service.snapshot().state.tasks.some(t => t.id === id),
    false,
  );
});
test('undoing work-rhythm.set restores workDeadlines to pre-command state', () => {
  const h = setup(),
    id = h
      .cmd('task.save', { title: '节奏任务', parentId: 'inbox', dueAt: '2026-11-15' })
      .state.tasks.at(-1)!.id;
  assert.equal(h.item(id).workDeadlines, undefined);
  h.cmd('work-rhythm.set', {
    id,
    rule: { weekdays: [1, 3], minutes: 30, time: null, until: null },
  });
  assert.ok(h.item(id).workDeadlines?.length);
  h.cmd('history.undo');
  assert.equal(h.item(id).workRhythm, undefined);
  assert.equal(h.item(id).workDeadlines, undefined);
});
