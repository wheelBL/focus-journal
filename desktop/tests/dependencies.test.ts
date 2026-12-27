import { todayCandidates } from '../core/today';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import { SqliteJournalStore } from '../core/store';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JournalService, parseJournalBackup } from '../core/service';
import { emptyState, type JournalState } from '../core/types';
import {
  deriveDependencyStatuses,
  previewDependencyChange,
  reconcileDependencies,
} from '../core/dependencies';
class Store {
  path = 'dependencies';
  state = emptyState();
  load() {
    return structuredClone(this.state);
  }
  save(s: JournalState) {
    this.state = structuredClone(s);
  }
  close() {}
}
const setup = () => {
  const service = new JournalService(new Store());
  const add = (title: string, dueAt?: string) =>
    service.execute({ type: 'task.save', payload: { title, dueAt } }).state.tasks.at(-1)!.id;
  const patch = (id: string, value: string | null) =>
    service.execute({ type: 'outline.patch', payload: { id, field: 'dueAt', value } });
  return { service, add, patch };
};
const task = (s: JournalService, id: string) => s.snapshot().state.tasks.find(t => t.id === id)!;
test('chain shifts both ways, manual edits rebase and undo is atomic', () => {
  const { service: s, add, patch } = setup(),
    a = add('A', '2026-11-03'),
    b = add('B', '2026-11-04'),
    c = add('C', '2026-11-06');
  s.execute({ type: 'dependency.chain', payload: { ids: [a, b, c] } });
  patch(a, '2026-11-06');
  assert.equal(task(s, b).dueAt, '2026-11-07');
  assert.equal(task(s, c).dueAt, '2026-11-09');
  s.execute({ type: 'history.undo' });
  assert.equal(task(s, a).dueAt, '2026-11-03');
  assert.equal(task(s, c).dueAt, '2026-11-06');
  s.execute({ type: 'history.redo' });
  patch(b, '2026-11-10');
  patch(a, '2026-11-07');
  assert.equal(task(s, b).dueAt, '2026-11-11');
  assert.equal(task(s, c).dueAt, '2026-11-13');
  patch(a, '2026-11-03');
  assert.equal(task(s, b).dueAt, '2026-11-07');
});
test('multiple predecessors, missing dates, fixed and clear retain data', () => {
  const { service: s, add, patch } = setup(),
    a = add('A', '2026-11-03'),
    b = add('B', '2026-11-05'),
    c = add('C');
  s.execute({ type: 'dependency.set', payload: { id: c, predecessorIds: [a, b] } });
  assert.equal(task(s, c).dueAt, '2026-11-05');
  patch(b, null);
  assert.equal(task(s, c).dueAt, '2026-11-05');
  patch(a, null);
  assert.equal(task(s, c).dueAt, '2026-11-05');
  patch(c, null);
  assert.equal(task(s, c).dependencyPlan?.mode, 'fixed');
  patch(a, '2026-11-08');
  assert.equal(task(s, c).dueAt, null);
});
test('cycles, hierarchy, repeated tasks and malformed backups are rejected atomically', () => {
  const { service: s, add } = setup(),
    a = add('A'),
    b = add('B');
  s.execute({ type: 'dependency.set', payload: { id: b, predecessorIds: [a] } });
  const prior = s.exportJson();
  assert.throws(
    () => s.execute({ type: 'dependency.set', payload: { id: a, predecessorIds: [b] } }),
    /循环/,
  );
  assert.equal(
    s.exportJson().replace(/"exportedAt": "[^"]+"/, ''),
    prior.replace(/"exportedAt": "[^"]+"/, ''),
  );
  assert.throws(() => s.execute({ type: 'outline.move', payload: { id: b, parentId: a } }));
  const bad = JSON.parse(prior);
  bad.state.tasks.find((t: any) => t.id === b).dependencyPlan.predecessors[0].offset = {
    unit: 'days',
    value: -1,
  };
  assert.throws(() => parseJournalBackup(JSON.stringify(bad)));
});
test('waiting is derived and early start is allowed; preview does not mutate', () => {
  const { service: s, add } = setup(),
    a = add('A'),
    b = add('B');
  const before = s.snapshot().state,
    preview = previewDependencyChange(before, {
      type: 'dependency.set',
      payload: { id: b, predecessorIds: [a] },
    });
  assert.equal(before.tasks.find(t => t.id === b)?.dependencyPlan, undefined);
  assert.equal(deriveDependencyStatuses(preview.state).get(b)?.waiting, true);
  s.execute({ type: 'dependency.set', payload: { id: b, predecessorIds: [a] } });
  const result = s.execute({ type: 'focus.start', payload: { taskId: b } });
  assert.match(result.focusReminder!, /前置/);
  assert.equal(task(s, b).status, 'open');
});
test('automatic movement preserves planned span, completed history and supports re-opening', () => {
  const { service: s, add, patch } = setup(),
    a = add('A', '2026-11-03'),
    b = add('B', '2026-11-04');
  s.execute({ type: 'task.plan', payload: { id: b, date: '2026-11-02', dueAt: '2026-11-04' } });
  s.execute({ type: 'dependency.set', payload: { id: b, predecessorIds: [a] } });
  patch(a, '2026-11-06');
  assert.equal(task(s, b).plannedDate, '2026-11-05');
  assert.equal(task(s, b).dueAt, '2026-11-07');
  s.execute({ type: 'task.status', payload: { id: b, status: 'done' } });
  const completed = task(s, b).completedAt;
  patch(a, '2026-11-08');
  assert.equal(task(s, b).dueAt, '2026-11-07');
  assert.equal(task(s, b).completedAt, completed);
  s.execute({ type: 'task.status', payload: { id: b, status: 'open' } });
  assert.equal(task(s, b).dueAt, '2026-11-09');
  assert.equal(task(s, b).plannedDate, '2026-11-07');
});
test('fixed, relation removal, date precision and manual infeasible changes', () => {
  const { service: s, add, patch } = setup(),
    a = add('A', '2026-11-03'),
    b = add('B', '2026-11-04'),
    c = add('C', '2026-11-07');
  s.execute({ type: 'dependency.set', payload: { id: c, predecessorIds: [a, b] } });
  s.execute({ type: 'dependency.set', payload: { id: c, predecessorIds: [b] } });
  assert.equal(task(s, c).dueAt, '2026-11-07');
  patch(b, '2026-11-05');
  assert.equal(task(s, c).dueAt, '2026-11-08');
  assert.throws(() => patch(c, '2026-11-04'), /不能早于/);
  s.execute({ type: 'dependency.set', payload: { id: c, predecessorIds: [b], mode: 'fixed' } });
  patch(b, '2026-11-12');
  assert.equal(task(s, c).dueAt, '2026-11-08');
  assert.equal(deriveDependencyStatuses(s.snapshot().state).get(c)?.conflict, true);
  const exact = new Date('2026-11-13T12:00:00').toISOString();
  patch(b, exact);
  s.execute({ type: 'dependency.set', payload: { id: c, predecessorIds: [b], mode: 'follow' } });
  assert.match(task(s, c).dueAt!, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(Date.parse(task(s, c).dueAt! + 'T23:59:59.999') >= Date.parse(exact));
});

test('schema 22 migration makes a real backup and retains records exactly', () => {
  const dir = mkdtempSync(path.resolve('qa-data/dependency-migration-'));
  try {
    const file = path.join(dir, 'journal.sqlite'),
      store = new SqliteJournalStore(file),
      old = emptyState();
    old.schemaVersion = 22;
    store.save(old);
    store.close();
    const service = new JournalService(new SqliteJournalStore(file));
    assert.equal(service.snapshot().state.schemaVersion, 25);
    assert.deepEqual(service.snapshot().state.tasks, old.tasks);
    service.shutdown();
    const name = readdirSync(path.join(dir, 'backups')).find(x =>
      x.startsWith('before-schema-22-to-25-'),
    );
    assert.ok(name);
    const db = new DatabaseSync(path.join(dir, 'backups', name), { readOnly: true });
    try {
      assert.equal(
        (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version,
        22,
      );
    } finally {
      db.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('fixed deadlines can be earlier than predecessors and report a conflict', () => {
  const { service: s, add, patch } = setup(),
    a = add('A', '2026-11-08'),
    b = add('B', '2026-11-09');
  s.execute({ type: 'dependency.set', payload: { id: b, predecessorIds: [a], mode: 'fixed' } });
  patch(b, '2026-11-07');
  assert.equal(task(s, b).dueAt, '2026-11-07');
  assert.equal(deriveDependencyStatuses(s.snapshot().state).get(b)?.conflict, true);
});
test('missing baselines, archived ancestor and persistence failure preserve plans', () => {
  const { service: s, add, patch } = setup(),
    a = add('A'),
    b = add('B', '2026-11-05'),
    c = add('C', '2026-11-07');
  s.execute({ type: 'dependency.set', payload: { id: c, predecessorIds: [a, b] } });
  patch(b, '2026-11-08');
  assert.equal(task(s, c).dueAt, '2026-11-10');
  patch(a, '2026-11-03');
  assert.equal(task(s, c).dueAt, '2026-11-10');
  const state = s.snapshot().state;
  const parent = state.tasks.find(t => t.id === 'inbox')!;
  parent.archived = true;
  state.tasks.find(t => t.id === c)!.parentId = parent.id;
  const draft = structuredClone(state);
  draft.tasks.find(t => t.id === b)!.dueAt = '2026-11-09';
  reconcileDependencies(state, draft);
  assert.equal(draft.tasks.find(t => t.id === c)!.dueAt, '2026-11-10');
  const failing = new Store();
  const service = new JournalService(failing);
  const x = service
    .execute({ type: 'task.save', payload: { title: 'x', dueAt: '2026-11-03' } })
    .state.tasks.at(-1)!.id;
  const y = service
    .execute({ type: 'task.save', payload: { title: 'y', dueAt: '2026-11-04' } })
    .state.tasks.at(-1)!.id;
  service.execute({ type: 'dependency.set', payload: { id: y, predecessorIds: [x] } });
  const before = service.snapshot().state;
  failing.save = () => {
    throw Error('disk full');
  };
  assert.throws(
    () =>
      service.execute({
        type: 'outline.patch',
        payload: { id: x, field: 'dueAt', value: '2026-11-06' },
      }),
    /disk full/,
  );
  assert.deepEqual(service.snapshot().state, before);
});
test('calendar-day offsets remain calendar days through daylight saving', () => {
  const script = `import assert from 'node:assert/strict';import {emptyState} from './core/types.ts';import {applyDependencyCommand,reconcileDependencies} from './core/dependencies.ts';const s=emptyState(),base=s.tasks[0];const a={...base,id:'a',title:'a',parentId:null,dueAt:'2026-03-07'},b={...base,id:'b',title:'b',parentId:null,dueAt:'2026-03-09'};s.tasks.push(a,b);applyDependencyCommand(s,{type:'dependency.set',payload:{id:'b',predecessorIds:['a']}});const d=structuredClone(s);d.tasks.find(t=>t.id==='a').dueAt='2026-03-08';reconcileDependencies(s,d);assert.equal(d.tasks.find(t=>t.id==='b').dueAt,'2026-03-10');`;
  const result = spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', script],
    { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stderr);
});
test('overflow offsets and unavailable new relation endpoints are rejected', () => {
  const { service: s, add } = setup(),
    a = add('A', '2026-11-03'),
    b = add('B', '2026-11-04');
  s.execute({ type: 'dependency.set', payload: { id: b, predecessorIds: [a] } });
  const bad = JSON.parse(s.exportJson());
  bad.state.tasks.find((t: any) => t.id === b).dependencyPlan.predecessors[0].offset = {
    unit: 'days',
    value: Number.MAX_SAFE_INTEGER,
  };
  assert.throws(() => parseJournalBackup(JSON.stringify(bad)));
  s.execute({ type: 'task.status', payload: { id: b, status: 'done' } });
  const c = add('C');
  assert.throws(
    () => s.execute({ type: 'dependency.set', payload: { id: b, predecessorIds: [a, c] } }),
    /恢复/,
  );
  s.execute({ type: 'dependency.set', payload: { id: b, predecessorIds: [] } });
});

test('Today skips waiting tasks even when browsed or pinned, while deliberate early starts still warn', () => {
  const { service: s, add } = setup(),
    a = add('前置'),
    b = add('逾期后项', '2026-01-01'),
    now = '2026-11-05T12:00:00';
  s.execute({ type: 'dependency.set', payload: { id: b, predecessorIds: [a], mode: 'fixed' } });
  s.execute({ type: 'task.select', payload: { id: b } });
  s.execute({ type: 'item.focus', payload: { id: b, date: '2026-11-05' } });
  const state = s.snapshot().state,
    candidates = todayCandidates(state, now);
  assert.ok(candidates.eligible.some(t => t.id === b));
  assert.ok(!candidates.available.some(t => t.id === b));
  assert.equal(candidates.next?.id, a);
  const started = s.execute({ type: 'focus.start', payload: { taskId: b } });
  assert.match(started.focusReminder!, /前置/);
  assert.equal(started.timers[0].taskId, b);
  state.tasks.find(t => t.id === a)!.status = 'done';
  const available = todayCandidates(state, now);
  assert.ok(available.available.some(t => t.id === b));
  assert.equal(available.next?.id, b);
});
