import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JournalService, parseJournalBackup } from '../core/service';
import { emptyState, type JournalState, type Recurrence } from '../core/types';
import { relatedNotes, relatedTasks, contentGroupId } from '../core/content-workspace';
import { inboxItems } from '../core/inbox-review';
import { controlCommand } from '../core/control-api';
import { parseSyncDocument, syncDocument } from '../core/sync-data';
class Store {
  path = 'test';
  state = emptyState();
  load() {
    return structuredClone(this.state);
  }
  save(s: JournalState) {
    this.state = structuredClone(s);
  }
  close() {}
}
class Clock {
  time = Date.parse('2026-01-31T01:00:00Z');
  now = () => this.time;
  monotonic = () => this.time;
}
const cmd = (s: JournalService, type: string, payload: Record<string, unknown> = {}) =>
  s.execute({ type, payload });
const add = (s: JournalService, title: string, parentId: string | null) =>
  cmd(s, 'outline.create', { title, parentId }).state.tasks.at(-1)!.id;
const rule: Recurrence = {
  mode: 'calendar',
  unit: 'month',
  interval: 1,
  anchor: '2026-01-31',
  weekdays: [],
  until: null,
};
test('links preserve one copy and legacy mixed ancestry across backup and sync', () => {
  const s = new JournalService(new Store(), new Clock()),
    group = add(s, 'group', null);
  cmd(s, 'outline.patch', { id: group, field: 'itemType', value: 'group' });
  const note = add(s, '- note', group),
    nested = add(s, 'nested', note),
    other = add(s, 'other', group);
  cmd(s, 'note.link-task', { id: note, taskId: other });
  cmd(s, 'note.link-task', { id: note, taskId: other });
  cmd(s, 'note.create-task', { id: note, title: 'generated' });
  const state = s.snapshot().state,
    generated = state.tasks.at(-1)!;
  assert.equal(contentGroupId(state, note), group);
  assert.equal(generated.parentId, group);
  assert.deepEqual(
    relatedNotes(state, nested).map(t => t.id),
    [note],
  );
  assert.deepEqual(
    new Set(relatedTasks(state, note).map(t => t.id)),
    new Set([nested, other, generated.id]),
  );
  assert.deepEqual(parseJournalBackup(s.exportJson()).tasks, state.tasks);
  assert.deepEqual(parseSyncDocument(syncDocument(state)).state.tasks, state.tasks);
  assert.throws(() =>
    controlCommand(
      { type: 'note.link-task', payload: { id: note, taskId: other, extra: 1 } },
      s.snapshot(),
    ),
  );
});
test('direct recurring reminders and conversion restore without fabricated completion', () => {
  const clock = new Clock(),
    s = new JournalService(new Store(), clock);
  let state = cmd(s, 'reminder.create', {
    title: 'r',
    parentId: null,
    at: new Date(clock.time).toISOString(),
    rule,
  }).state;
  const id = state.tasks.at(-1)!.id;
  assert.equal(state.tasks.at(-1)!.reminderHistory, undefined);
  s.tick();
  cmd(s, 'item-reminder.dismiss', { id });
  state = s.snapshot().state;
  assert.equal(state.tasks.at(-1)!.reminder!.at, '2026-02-28T01:00:00.000Z');
  assert.equal(state.sessions.length, 0);
  assert.equal(state.tasks.at(-1)!.completedAt, null);
  assert.doesNotThrow(() => parseJournalBackup(s.exportJson()));
  cmd(s, 'outline.patch', { id, field: 'itemType', value: 'task' });
  assert.equal(s.snapshot().state.tasks.at(-1)!.reminder, null);
});
test('inbox organize is atomic, preserves work and prevents duplicate cleanup', () => {
  const s = new JournalService(new Store(), new Clock()),
    id = add(s, 'task', 'inbox');
  cmd(s, 'outline.patch', { id, field: 'estimateMinutes', value: 20 });
  const before = s.snapshot().state;
  assert.throws(() => cmd(s, 'inbox.organize', { id, parentId: null, itemType: 'note' }));
  assert.deepEqual(s.snapshot().state, before);
  cmd(s, 'inbox.organize', {
    id,
    parentId: null,
    itemType: 'reminder',
    at: '2026-01-31T01:00:00Z',
    rule: null,
  });
  assert.equal(inboxItems(s.snapshot().state).length, 0);
  assert.throws(() => cmd(s, 'inbox.organize', { id, parentId: null }));
  cmd(s, 'outline.patch', { id, field: 'itemType', value: 'task' });
  assert.equal(s.snapshot().state.tasks.find(t => t.id === id)!.estimateMinutes, 20);
});

test('task alert repeats independently and survives conversion while cancellation clears schedule', () => {
  const clock = new Clock(),
    s = new JournalService(new Store(), clock),
    id = add(s, 'task', null);
  cmd(s, 'reminder.schedule', { id, at: new Date(clock.time).toISOString(), rule });
  s.tick();
  cmd(s, 'item-reminder.dismiss', { id });
  let t = s.snapshot().state.tasks.find(x => x.id === id)!;
  assert.equal(t.reminder!.at, '2026-02-28T01:00:00.000Z');
  assert.equal(t.recurrence ?? null, null);
  assert.equal(t.status, 'open');
  assert.equal(s.snapshot().state.tasks.length, 2);
  assert.doesNotThrow(() => parseJournalBackup(s.exportJson()));
  cmd(s, 'reminder.convert', { id, at: '2026-02-28T01:00:00.000Z', rule: null });
  cmd(s, 'outline.patch', { id, field: 'itemType', value: 'task' });
  t = s.snapshot().state.tasks.find(x => x.id === id)!;
  assert.deepEqual(t.reminderRecurrence, rule);
  cmd(s, 'item-reminder.set', { id, at: null });
  assert.equal(s.snapshot().state.tasks.find(x => x.id === id)!.reminderRecurrence, null);
  assert.doesNotThrow(() => parseJournalBackup(s.exportJson()));
});
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { SqliteJournalStore } from '../core/store';
test('schema 21 receives exact pre-migration backup before adding links', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'journal-schema22-'));
  try {
    const file = path.join(dir, 'journal.sqlite'),
      old = emptyState();
    old.schemaVersion = 21;
    const store = new SqliteJournalStore(file);
    store.save(old);
    store.close();
    const s = new JournalService(new SqliteJournalStore(file));
    assert.equal(s.snapshot().state.schemaVersion, 25);
    assert.deepEqual(s.snapshot().state.tasks, old.tasks);
    s.shutdown();
    const name = readdirSync(path.join(dir, 'backups')).find(n =>
      n.startsWith('before-schema-21-to-25-'),
    );
    assert.ok(name);
    const db = new DatabaseSync(path.join(dir, 'backups', name), { readOnly: true });
    try {
      assert.equal(
        (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
        21,
      );
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stopping a repeating task reminder leaves task and effort intact', () => {
  const clock = new Clock(),
    s = new JournalService(new Store(), clock),
    id = add(s, 'task', null);
  cmd(s, 'reminder.schedule', { id, at: new Date(clock.time).toISOString(), rule });
  cmd(s, 'reminder.stop', { id });
  const t = s.snapshot().state.tasks.find(x => x.id === id)!;
  assert.equal(t.reminder!.state, 'dismissed');
  assert.equal(t.reminderRecurrence, null);
  assert.equal(t.status, 'open');
  assert.equal(t.completedAt, null);
  assert.equal(s.snapshot().state.sessions.length, 0);
  s.tick();
  assert.equal(
    s.reminderSnapshot().alerts.some(a => a.taskId === id),
    false,
  );
});
test('stopping follow-up does not touch the original task reminder', () => {
  const s = new JournalService(new Store(), new Clock()),
    id = add(s, 'task', null);
  cmd(s, 'item-reminder.set', { id, at: '2026-02-01T01:00:00Z' });
  cmd(s, 'item.handoff', {
    id,
    assignee: 'colleague',
    followUp: true,
    followUpAt: '2026-02-02T01:00:00Z',
  });
  cmd(s, 'reminder.stop', { id });
  const t = s.snapshot().state.tasks.find(x => x.id === id)!;
  assert.equal(t.ownership!.reminder!.state, 'dismissed');
  assert.equal(t.reminder!.state, 'scheduled');
  cmd(s, 'item.reclaim', { id });
  assert.equal(
    s.snapshot().state.tasks.find(x => x.id === id)!.reminder!.at,
    '2026-02-01T01:00:00.000Z',
  );
});
test('type changes preserve legacy mixed-tree children and identifiers', () => {
  const s = new JournalService(new Store(), new Clock()),
    note = add(s, '- note', 'inbox'),
    child = add(s, 'child', note);
  cmd(s, 'inbox.organize', { id: note, parentId: null, itemType: 'task' });
  let state = s.snapshot().state;
  assert.equal(state.tasks.find(t => t.id === child)!.parentId, note);
  assert.equal(state.tasks.find(t => t.id === note)!.itemType, 'task');
  assert.equal(state.tasks.filter(t => t.id === child).length, 1);
});

test('hidden legacy notes cannot be edited or generate active tasks through API commands', () => {
  const s = new JournalService(new Store(), new Clock()),
    parent = add(s, 'hidden parent', null),
    note = add(s, '- source', parent);
  cmd(s, 'item.change', { id: parent, action: 'delete', confirmBranch: true });
  const before = s.snapshot().state;
  assert.throws(() =>
    cmd(s, 'note.update', { id: note, title: 'changed', description: 'changed' }),
  );
  assert.throws(() =>
    cmd(s, 'note.create-task', { id: note, title: 'unexpected task', parentId: null }),
  );
  assert.deepEqual(s.snapshot().state, before);
});

test('single follow-up does not promise a recurring next reminder from the former task schedule', () => {
  const clock = new Clock(),
    s = new JournalService(new Store(), clock),
    id = add(s, 'handoff', null);
  cmd(s, 'reminder.schedule', { id, at: new Date(clock.time).toISOString(), rule });
  cmd(s, 'item.handoff', {
    id,
    assignee: 'colleague',
    followUp: true,
    followUpAt: new Date(clock.time).toISOString(),
  });
  s.tick();
  const alert = s.reminderSnapshot().alerts.find(a => a.taskId === id);
  assert.ok(alert);
  assert.equal(alert.recurring, false);
  cmd(s, 'item-reminder.dismiss', { id });
  assert.equal(
    s.snapshot().state.tasks.find(t => t.id === id)!.ownership!.reminder!.state,
    'dismissed',
  );
});

test('task to note conversion supports clean direct convert, arranged clear+undo, and blocks history/timers', () => {
  const clock = new Clock(),
    s = new JournalService(new Store(), clock);
  const cleanId = add(s, '干净待办', null);
  cmd(s, 'outline.patch', { id: cleanId, field: 'description', value: '详细说明' });
  cmd(s, 'tag.attach', { id: cleanId, name: '想法' });
  const childId = add(s, '子任务', cleanId);

  cmd(s, 'outline.patch', { id: cleanId, field: 'itemType', value: 'note' });
  let clean = s.snapshot().state.tasks.find(t => t.id === cleanId)!;
  assert.equal(clean.itemType, 'note');
  assert.equal(clean.description, '详细说明');
  assert.equal(clean.tagIds?.length, 1);
  assert.equal(s.snapshot().state.tasks.find(t => t.id === childId)!.parentId, cleanId);

  cmd(s, 'organize.undo');
  clean = s.snapshot().state.tasks.find(t => t.id === cleanId)!;
  assert.equal(clean.itemType, 'task');

  const arrangedId = add(s, '有安排的任务', null);
  const depId = add(s, '后置任务', null);
  cmd(s, 'task.plan', { id: arrangedId, date: '2026-10-19', dueAt: '2026-10-23' });
  cmd(s, 'outline.patch', { id: arrangedId, field: 'estimateMinutes', value: 30 });
  cmd(s, 'outline.patch', { id: arrangedId, field: 'nextAction', value: '先核对一页' });
  cmd(s, 'work-day.choose', { id: arrangedId, selected: true, minutes: 20 });
  cmd(s, 'work-rhythm.set', {
    id: arrangedId,
    rule: { weekdays: [1, 3], minutes: 45, time: '19:00', until: null },
  });
  cmd(s, 'dependency.set', { id: depId, predecessorIds: [arrangedId] });

  assert.throws(
    () => cmd(s, 'outline.patch', { id: arrangedId, field: 'itemType', value: 'note' }),
    /确认清除安排/,
  );
  cmd(s, 'outline.patch', {
    id: arrangedId,
    field: 'itemType',
    value: 'note',
    clearArrangements: true,
  });
  const converted = s.snapshot().state.tasks.find(t => t.id === arrangedId)!;
  assert.equal(converted.itemType, 'note');
  assert.equal(converted.plannedDate, null);
  assert.equal(converted.dueAt, null);
  assert.equal(converted.estimateMinutes, null);
  assert.equal(converted.nextAction, '');
  assert.equal(converted.workDays, undefined);
  assert.equal(converted.workRhythm, undefined);
  assert.equal(converted.workDeadlines, undefined);
  assert.equal(s.snapshot().state.tasks.find(t => t.id === depId)!.dependencyPlan, undefined);

  cmd(s, 'organize.undo');
  const restored = s.snapshot().state.tasks.find(t => t.id === arrangedId)!;
  assert.equal(restored.itemType, 'task');
  assert.equal(restored.plannedDate, '2026-10-19');
  assert.equal(restored.dueAt, '2026-10-23');
  assert.equal(restored.estimateMinutes, 30);
  assert.equal(
    s.snapshot().state.tasks.find(t => t.id === depId)!.dependencyPlan?.predecessors[0].id,
    arrangedId,
  );

  const historyId = add(s, '已有投入任务', null);
  cmd(s, 'session.manual', { taskId: historyId, date: '2026-01-31', minutes: 15 });
  assert.throws(
    () =>
      cmd(s, 'outline.patch', {
        id: historyId,
        field: 'itemType',
        value: 'note',
        clearArrangements: true,
      }),
    /已有投入或复盘历史/,
  );

  const timedId = add(s, '计时中任务', null);
  cmd(s, 'focus.start', { taskId: timedId });
  assert.throws(
    () =>
      cmd(s, 'outline.patch', {
        id: timedId,
        field: 'itemType',
        value: 'note',
        clearArrangements: true,
      }),
    /请先结束此任务的计时/,
  );
});
