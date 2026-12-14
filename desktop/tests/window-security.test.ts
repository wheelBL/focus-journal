import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  attachNavigationGuards,
  createCrashRecovery,
  hardenSessionPermissions,
  SECURE_WEB_PREFERENCES,
} from '../electron/window-security';

test('SECURE_WEB_PREFERENCES locks down contextIsolation, nodeIntegration and sandbox', () => {
  assert.deepEqual(SECURE_WEB_PREFERENCES, {
    contextIsolation: true,
    nodeIntegration: false,
    sandbox: true,
  });
});

test('hardenSessionPermissions denies all permission requests and checks', () => {
  let reqHandler:
    | ((webContents: unknown, permission: string, callback: (granted: boolean) => void) => void)
    | undefined;
  let checkHandler: (() => boolean) | undefined;
  hardenSessionPermissions({
    setPermissionRequestHandler: fn => {
      reqHandler = fn;
    },
    setPermissionCheckHandler: fn => {
      checkHandler = fn;
    },
  });
  let granted = true;
  reqHandler?.(null, 'notifications', value => {
    granted = value;
  });
  assert.equal(granted, false);
  assert.equal(checkHandler?.(), false);
});

test('attachNavigationGuards denies popups and blocks navigation', () => {
  let openHandler: (() => { action: string }) | undefined;
  let navHandler: ((event: { preventDefault: () => void }) => void) | undefined;
  attachNavigationGuards({
    webContents: {
      setWindowOpenHandler: fn => {
        openHandler = fn;
      },
      on: (event, fn) => {
        if (event === 'will-navigate') navHandler = fn;
      },
    },
  });
  assert.deepEqual(openHandler?.(), { action: 'deny' });
  let prevented = false;
  navHandler?.({
    preventDefault: () => {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
});

test('createCrashRecovery bounds restarts within the sliding window and recovers after cooldown', () => {
  let now = 1000,
    recovered = 0,
    exhausted = 0;
  const trigger = createCrashRecovery({
    maxRestarts: 2,
    windowMs: 10_000,
    now: () => now,
    onRecover: () => {
      recovered++;
    },
    onExhausted: () => {
      exhausted++;
    },
  });
  assert.equal(trigger(), true);
  now += 2000;
  assert.equal(trigger(), true);
  now += 2000;
  assert.equal(trigger(), false);
  assert.equal(recovered, 2);
  assert.equal(exhausted, 1);

  now += 10_000;
  assert.equal(trigger(), true);
  assert.equal(recovered, 3);
});
