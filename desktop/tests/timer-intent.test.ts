import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeTimerIntent } from '../src/timer-intent';
import type { Command } from '../core/types';

test('UI timer starts and resumes pause other timers without mutating the command', () => {
  for (const type of ['focus.start', 'focus.start-unassigned', 'hand.start', 'focus.resume']) {
    const command: Command = {
      type,
      payload: { taskId: 'a' },
      requestId: 'once',
      meta: { entry: 'items.row.timer' },
    };
    const routed = routeTimerIntent(command);
    assert.deepEqual(routed, { ...command, payload: { taskId: 'a', pauseOthers: true } });
    assert.deepEqual(command.payload, { taskId: 'a' });
  }
  assert.deepEqual(routeTimerIntent({ type: 'focus.start-unassigned' }).payload, {
    pauseOthers: true,
  });
});

test('explicit parallel and legacy switch intent stay deliberate', () => {
  for (const payload of [
    { parallel: true },
    { pauseOthers: false },
    { pauseOthers: true },
    { mode: 'switch' },
    { mode: 'concurrent' },
  ]) {
    const command = { type: 'focus.start', payload };
    assert.equal(routeTimerIntent(command), command);
  }
  for (const type of ['focus.switch', 'focus.pause', 'focus.stop', 'session.summary']) {
    const command = { type };
    assert.equal(routeTimerIntent(command), command);
  }
});

test('new item save-and-start adopts UI intent while ordinary saves stay unchanged', () => {
  for (const type of ['capture.create', 'task.save']) {
    assert.equal(
      routeTimerIntent({ type, payload: { start: true, mode: 'single' } }).payload?.pauseOthers,
      true,
    );
    const command = { type, payload: { start: false } };
    assert.equal(routeTimerIntent(command), command);
  }
});
