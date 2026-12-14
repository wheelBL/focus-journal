// Used by calendar-performance.mjs only. Quits the isolated application on every exit path.
const { app, BrowserWindow } = require('electron'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'),
  [version, profile, output] = process.argv.slice(2),
  preview = process.argv.includes('--preview');
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.match(path.basename(profile), /^calendar-benchmark-[\w-]+$/);
assert.equal(path.dirname(fs.realpathSync(profile)), fs.realpathSync(path.join(root, 'qa-data')));
assert.equal(path.dirname(output), path.join(root, 'qa-evidence'));
const result = {
  version,
  preview,
  viewport: [1280, 720],
  records: 448,
  electron: process.versions.electron,
};
process.argv.push('--demo', '--data-dir', profile);
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
require(
  path.join(
    preview
      ? path.join(profile, 'build')
      : path.join(root, 'release', 'win-' + version, 'resources/app.asar'),
    'dist-electron/main.cjs',
  ),
);
const delay = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, label) => {
  for (let i = 0; i < 150; i++) {
    const x = await fn();
    if (x) return x;
    await delay(40);
  }
  throw Error(label);
};
const guard = setTimeout(() => {
  result.error = 'Timed out';
  app.quit();
}, 100000);
app.on('will-quit', () => {
  clearTimeout(guard);
  result.remainingWindows = BrowserWindow.getAllWindows().length;
  fs.writeFileSync(output, JSON.stringify(result, null, 2));
});
app
  .whenReady()
  .then(async () => {
    const win = await until(
      () => BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().includes('panel=')),
      'No main window',
    );
    win.setContentSize(...result.viewport);
    win.webContents.setBackgroundThrottling(false);
    const run = (fn, arg) =>
      win.webContents.executeJavaScript('(' + fn.toString() + ')(' + JSON.stringify(arg) + ')');
    const shot = async label => {
      if (!process.argv.includes('--evidence')) return;
      await delay(300);
      const target = output.slice(0, -5) + '-' + label + '.png';
      fs.writeFileSync(target, (await win.webContents.capturePage()).toPNG());
      (result.screenshots ??= []).push(path.basename(target));
    };
    await until(
      () => run(() => !!document.querySelector('.top-navigation [aria-label="日历"]')),
      'No calendar navigation',
    );
    assert.ok(
      (
        await run(async () => {
          const d = await window.journal.snapshot();
          return d.demo && d.dataPath;
        })
      ).startsWith(profile),
    );
    result.openMs = await run(async count => {
      const t = performance.now();
      document.querySelector('.top-navigation [aria-label="日历"]').click();
      for (let i = 0; i < 180; i++) {
        await new Promise(requestAnimationFrame);
        if (document.querySelectorAll('.calendar-tiny').length === count) {
          await new Promise(requestAnimationFrame);
          return +(performance.now() - t).toFixed(2);
        }
      }
      throw Error('Calendar marks were not shown');
    }, result.records);
    result.collapsed = await run(() => ({
      grid: document.querySelectorAll('.calendar-tiny').length,
      duplicates: document.querySelectorAll('.calendar-compact-entry').length,
    }));
    await shot('collapsed');
    // A real recurring clock runs while a dense week is being scrolled.
    await run(() =>
      window.journal
        .command({ type: 'focus.start', payload: { taskId: 'cal-item-0', skipEstimate: true } })
        .then(() => true),
    );
    await delay(450);
    result.scroll = await run(async () => {
      const el = document.querySelector('.calendar-scroll'),
        deltas = [];
      let last,
        max = el.scrollHeight - el.clientHeight;
      for (let i = 0; i < 200; i++) {
        await new Promise(requestAnimationFrame);
        const t = performance.now();
        if (i >= 20) deltas.push(t - last);
        last = t;
        el.scrollTop = ((i % 80 < 40 ? i % 40 : 79 - (i % 80)) * max) / 39;
      }
      const a = deltas.sort((a, b) => a - b),
        q = k => +a[Math.ceil(k * a.length) - 1].toFixed(2);
      return {
        samples: a.length,
        p50: q(0.5),
        p95: q(0.95),
        max: q(1),
        over25: a.filter(x => x > 25).length,
        over50: a.filter(x => x > 50).length,
        rangePx: max,
      };
    });
    assert.ok(result.scroll.rangePx > 0);
    result.disclosure = await run(async () => {
      const details = document.querySelector('.calendar-compact-list'),
        t = performance.now();
      details.querySelector('summary').click();
      for (let i = 0; i < 120; i++) {
        await new Promise(requestAnimationFrame);
        if (details.open && details.querySelector('.calendar-compact-entry')) {
          await new Promise(requestAnimationFrame);
          break;
        }
      }
      const ready = performance.now();
      const button = details.querySelector('.calendar-compact-entry');
      if (!button) throw Error('No accessible short records');
      button.focus();
      button.click();
      for (let i = 0; i < 60; i++) {
        await new Promise(requestAnimationFrame);
        if (document.querySelector('dialog[open]')) break;
      }
      const dialog = document.querySelector('dialog[open]');
      return {
        openMs: +(ready - t).toFixed(2),
        count: details.querySelectorAll('.calendar-compact-entry').length,
        opened: dialog?.getAttribute('aria-label') ?? null,
      };
    });
    assert.equal(result.disclosure.opened, '这段投入');
    assert.equal(result.collapsed.grid, result.records);
    if (!result.collapsed.duplicates) {
      await run(() => document.querySelector('dialog button[aria-label="关闭"]').click());
      await until(
        () => run(() => !document.querySelector('dialog[open]')),
        'The record did not close',
      );
      await run(() => {
        document.querySelector('.calendar-compact-list').open = false;
        document.querySelector('.day-column').focus({ preventScroll: true });
      });
      win.focus();
      win.webContents.focus();
      const key = async (keyCode, modifiers = []) => {
        for (const type of ['keyDown', 'keyUp'])
          win.webContents.sendInputEvent({ type, keyCode, modifiers });
        await delay(45);
      };
      await key('Home');
      for (let i = 0; i < 3; i++) await key('Down');
      await key('Down', ['shift']);
      await key('Down', ['shift']);
      result.keyboard = await run(() => ({
        selected: document.querySelector('.calendar-key-slot')?.textContent ?? null,
      }));
      assert.equal(result.keyboard.selected, '00:45–01:15');
      await shot('keyboard');
      await key('Return');
      await until(
        () =>
          run(
            () =>
              document.querySelector('dialog[open]')?.getAttribute('aria-label') === '安排这段时间',
          ),
        'Keyboard did not open the selected interval',
      );
      await run(() =>
        [...document.querySelectorAll('.calendar-create-modes button')]
          .find(b => b.textContent.includes('添加事件'))
          .click(),
      );
      result.keyboard.form = await run(() =>
        [...document.querySelectorAll('dialog input[type=datetime-local]')].map(e =>
          e.value.slice(-5),
        ),
      );
      assert.deepEqual(result.keyboard.form, ['00:45', '01:15']);
      await shot('selected-interval');
      await run(() => document.querySelector('dialog button[aria-label="关闭"]').click());
      await until(
        () => run(() => !document.querySelector('dialog[open]')),
        'The draft did not dismiss',
      );
    }
    if (preview) assert.equal(result.collapsed.duplicates, 0);
    result.ok = true;
  })
  .catch(e => {
    result.error = e.stack;
  })
  .finally(() => app.quit());
