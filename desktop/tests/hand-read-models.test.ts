import { JournalService } from '../core/service';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayProgress, mergeDayProgress } from '../core/today';
import { handEffort, mergeHandEffort } from '../core/hand-effort';
import { sessionTitle, sessionWorkKey } from '../core/session-label';
import { changeNowDoing } from '../core/now-doing';
import { calendarItemColors, calendarSessionIdentity } from '../src/calendar-colors';
import { floatingTimerSource } from '../core/floating-timer';
import { emptyState, type Session } from '../core/types';
const date = '2026-10-19';
function record(id: string, handEntryId?: string, status: Session['status'] = 'ended'): Session {
  return {
    id,
    handEntryId,
    taskId: null,
    date,
    start: date + 'T09:00:00+08:00',
    end: date + 'T09:10:00+08:00',
    segments: [
      { start: date + 'T09:00:00+08:00', end: date + 'T09:10:00+08:00', durationMs: 600000 },
    ],
    durationMs: 600000,
    status,
    targetMinutes: 25,
    manual: false,
    summary: '',
    reminded: false,
    recovered: false,
    updatedAt: date + 'T09:10:00+08:00',
  };
}
process.env.TZ = 'Asia/Shanghai';
test('day and period progress group hand identity independently from unnamed work and merge active evidence once', () => {
  const state = emptyState();
  state.sessions = [
    record('one', 'hand-a'),
    record('two', 'hand-a'),
    record('other', 'hand-b'),
    record('unnamed'),
  ];
  const history = dayProgress(state, date);
  assert.equal(history.length, 3);
  assert.equal(history.find(row => row.handEntryId === 'hand-a')!.minutesMs, 1200000);
  const active = record('active', 'hand-a', 'running');
  const merged = mergeDayProgress(history, dayProgress({ ...state, sessions: [active] }, date));
  assert.equal(merged.length, 3);
  assert.equal(merged.find(row => row.handEntryId === 'hand-a')!.minutesMs, 1800000);
  assert.deepEqual(
    mergeHandEffort(handEffort(state.sessions, date, date), handEffort([active], date, date)),
    handEffort([...state.sessions, active], date, date),
  );
  assert.deepEqual(
    handEffort([...state.sessions, active], date, date).map(row => [row.id, row.durationMs]),
    [
      ['hand-a', 1800000],
      ['hand-b', 600000],
    ],
  );
  const task = { ...state.tasks[0], id: 'converted', title: 'converted', handEntryId: 'hand-a' };
  state.tasks.push(task);
  state.sessions = state.sessions.map(s =>
    s.handEntryId === 'hand-a' ? { ...s, taskId: task.id } : s,
  );
  const converted = dayProgress(state, date);
  assert.equal(converted.find(row => row.task?.id === task.id)!.minutesMs, 1200000);
  assert.equal(converted.filter(row => row.handEntryId === 'hand-a').length, 0);
  assert.equal(handEffort(state.sessions, date, date).length, 1);
});
test('local removed titles resolve across read models without appearing in journal serialization and color survives conversion', () => {
  const state = emptyState(),
    session = record('session', 'hand-a');
  state.sessions = [session];
  const before = { entries: [{ id: 'hand-a', text: 'Synthetic local hand title' }], firstId: null };
  const removed = changeNowDoing(
    before,
    { type: 'remove', id: 'hand-a', retainTitle: true },
    () => 'unused',
  );
  assert.equal(sessionTitle(state, null, session, removed), 'Synthetic local hand title');
  assert.equal(sessionWorkKey(session), 'hand:hand-a');
  assert.equal(JSON.stringify(state).includes('Synthetic local hand title'), false);
  const identity = calendarSessionIdentity(session),
    colors = calendarItemColors(state),
    color = colors.color(identity);
  assert.notDeepEqual(color, colors.color(null));
  const task = { ...state.tasks[0], id: 'converted', title: 'converted', handEntryId: 'hand-a' };
  state.tasks.push(task);
  session.taskId = task.id;
  const after = calendarItemColors(state, colors.book);
  assert.deepEqual(after.color(task.id), color);
  session.taskId = null;
  const source = floatingTimerSource(
    state,
    {
      now: date + 'T09:10:00+08:00',
      timers: [
        {
          sessionId: session.id,
          taskId: null,
          paused: false,
          durationMs: 600000,
          targetMinutes: 25,
          recovered: false,
        },
      ],
      sessions: [session],
    } as any,
    removed,
  );
  assert.equal(source.timers[0].title, 'Synthetic local hand title');
});

test('native hand reminders and break continuation use retained local titles and keep hand identity', () => {
  const titles = {
    entries: [],
    firstId: null,
    formerTitles: [{ id: 'native-hand', text: 'Synthetic retained native title' }],
  };
  const store = {
    path: 'synthetic hand read model',
    state: emptyState(),
    load() {
      return structuredClone(this.state);
    },
    save(state: ReturnType<typeof emptyState>) {
      this.state = structuredClone(state);
    },
    close() {},
  };
  const clock = {
    time: Date.parse(date + 'T09:00:00+08:00'),
    mono: 0,
    now() {
      return this.time;
    },
    monotonic() {
      return this.mono;
    },
    advance(ms: number) {
      this.time += ms;
      this.mono += ms;
    },
  };
  const service = new JournalService(store, clock);
  service.setHandTitlesReader(() => titles);
  service.execute({ type: 'hand.start', payload: { handEntryId: 'native-hand' } });
  clock.advance(25 * 60000);
  service.tick();
  assert.equal(service.reminderSnapshot().alerts[0].title, titles.formerTitles[0].text);
  service.execute({ type: 'focus.stop', payload: { rest: true } });
  service.execute({ type: 'break.finish' });
  assert.equal(service.floatingTimerSnapshot().rest?.title, titles.formerTitles[0].text);
  service.execute({ type: 'break.continue' });
  assert.equal(service.snapshot().state.sessions.at(-1)?.handEntryId, 'native-hand');
  assert.equal(service.floatingTimerSnapshot().timers[0].title, titles.formerTitles[0].text);
  assert.equal(service.exportJson().includes(titles.formerTitles[0].text), false);
  service.shutdown();
});

test('NowDoingStore serves repeated reads from memory cache and updates immediately on change', async () => {
  const { mkdtempSync, rmSync, unlinkSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const { NowDoingStore } = await import('../electron/now-doing-store');
  const dir = mkdtempSync(path.join(tmpdir(), 'journal-now-doing-cache-'));
  try {
    const file = path.join(dir, 'now-doing.json'),
      store = new NowDoingStore(file);
    assert.deepEqual(store.read().entries, []);
    const added = store.change({ type: 'add', text: '缓存条目' });
    assert.equal(added.entries.length, 1);
    // Deleting the backing file must not fail or reset reads served from the instance cache.
    unlinkSync(file);
    assert.equal(store.read().entries[0].text, '缓存条目');
    const next = store.change({ type: 'add', text: '第二条' });
    assert.equal(next.entries.length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
