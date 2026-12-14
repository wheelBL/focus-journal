// Invoked only by measure-motion.mjs. Uses the packaged renderer with an isolated fixture.
const { app, BrowserWindow } = require('electron'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..'),
  [version, profile, output] = process.argv.slice(2);
assert.match(version, /^\d+\.\d+\.\d+$/);
assert.equal(path.dirname(fs.realpathSync(profile)), fs.realpathSync(path.join(root, 'qa-data')));
assert.match(path.basename(profile), /^motion-[\w-]+$/);
assert.equal(path.dirname(output), path.join(root, 'qa-evidence'));
const baseline = process.argv.includes('--baseline') || version === '0.41.5';
const preview = process.argv.includes('--preview');
const result = {
  version,
  preview,
  platform: process.platform,
  arch: process.arch,
  os: require('node:os').release(),
  electron: process.versions.electron,
  chromium: process.versions.chrome,
  fixture: { smallRows: 84, largeRows: 1201 },
  viewport: [1280, 720],
};
process.argv.push('--demo', '--data-dir', profile);
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const target = preview
  ? path.join(profile, 'build')
  : path.join(root, 'release', 'win-' + version, 'resources/app.asar');
require(path.join(target, 'dist-electron', 'main.cjs'));
const delay = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, message) => {
  for (let i = 0; i < 150; i++) {
    const value = await fn();
    if (value) return value;
    await delay(40);
  }
  throw Error(message);
};
const finish = setTimeout(() => {
  result.error = 'Benchmark timed out';
  app.quit();
}, 120000);
app.on('will-quit', () => {
  clearTimeout(finish);
  result.remainingWindows = BrowserWindow.getAllWindows().length;
  fs.writeFileSync(output, JSON.stringify(result, null, 2), 'utf8');
});
app
  .whenReady()
  .then(async () => {
    const win = await until(
      () => BrowserWindow.getAllWindows().find(w => !w.webContents.getURL().includes('panel=')),
      'Main window missing',
    );
    win.setContentSize(...result.viewport);
    win.webContents.setBackgroundThrottling(false);
    result.compositing = app.getGPUFeatureStatus().gpu_compositing;
    const run = (fn, arg) =>
      win.webContents.executeJavaScript('(' + fn.toString() + ')(' + JSON.stringify(arg) + ')');
    await until(
      () => run(() => !!document.querySelector('.top-navigation [aria-label="任务"]')),
      'Navigation not ready',
    );
    assert.ok(
      (
        await run(async () => {
          const d = await window.journal.snapshot();
          return d.demo && d.dataPath;
        })
      ).startsWith(profile),
    );
    await run(() => document.querySelector('.top-navigation [aria-label="任务"]').click());
    const scope = async name => {
      await until(
        () =>
          run(
            name =>
              !!document.querySelector('[data-content-group="' + name + '"] button[aria-pressed]'),
            name,
          ),
        'No fixture group',
      );
      await run(
        name =>
          document
            .querySelector('[data-content-group="' + name + '"] button[aria-pressed]')
            .click(),
        name,
      );
      await until(
        () =>
          run(
            name =>
              !!document.querySelector('[data-outline-id="' + name + '"]') &&
              document.querySelector('.tree-page-header h1').textContent.includes(name),
            name,
          ),
        'Scope did not change',
      );
    };
    await scope('qa-small');
    const sample = async kind =>
      run(async kind => {
        const frames = [],
          commitMs = [];
        const toggle = () =>
          document.querySelector('[data-outline-id="qa-toggle"] button.tree-chevron');
        const tree = document.querySelector('.outline-scroll');
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
        const distribution = values => {
          if (!values.length) return null;
          const a = values.slice().sort((x, y) => x - y);
          const quantile = q => +a[Math.max(0, Math.ceil(a.length * q) - 1)].toFixed(2);
          return {
            n: a.length,
            p50: quantile(0.5),
            p95: quantile(0.95),
            max: quantile(1),
            over25: a.filter(x => x > 25).length,
            over50: a.filter(x => x > 50).length,
          };
        };
        let last,
          maxRows = 0;
        for (let i = 0; i < 175; i++) {
          // performance.now() samples actual callback delivery, including main-thread stalls.
          await frame();
          const t = performance.now();
          if (i >= 15) frames.push(t - last);
          last = t;
          if (kind === 'scroll') tree.scrollTop = (i % 100 < 50 ? i % 50 : 49 - (i % 50)) * 65;
          if (i % 10 === 0)
            maxRows = Math.max(maxRows, tree.querySelectorAll('[data-outline-id]').length);
          if (kind === 'toggle' && i % 8 === 0) {
            const button = toggle(),
              row = button.closest('[data-outline-id]');
            const now = performance.now();
            const observer = new MutationObserver(() => {
              observer.disconnect();
              if (i >= 15) commitMs.push(performance.now() - now);
            });
            observer.observe(row, { attributeFilter: ['aria-expanded'] });
            button.click();
          }
        }
        await frame();
        return {
          frameMs: distribution(frames),
          toggleCommitMs: distribution(commitMs),
          maxMountedRows: maxRows,
          frameSamples: frames,
          commitSamples: commitMs,
        };
      }, kind);
    const counts = (branch = 'qa-toggle') =>
      run(async branch => {
        // Instrumentation is intentionally separate from frame samples.
        const scope = document.querySelector('.outline-scroll'),
          base = Node.prototype.cloneNode,
          style = window.getComputedStyle,
          animate = Element.prototype.animate;
        let rowClones = 0,
          treeStyles = 0,
          treeAnimations = 0,
          maxPerToggle = 0;
        Node.prototype.cloneNode = function (...args) {
          if (this.nodeType === 1 && this.matches('[data-outline-id]')) rowClones++;
          return base.apply(this, args);
        };
        window.getComputedStyle = function (el, ...args) {
          if (scope.contains(el)) treeStyles++;
          return style.call(this, el, ...args);
        };
        Element.prototype.animate = function (...args) {
          if (scope.contains(this)) treeAnimations++;
          return animate.apply(this, args);
        };
        try {
          for (let i = 0; i < 12; i++) {
            const before = treeAnimations;
            scope.querySelector('[data-outline-id="' + branch + '"] button.tree-chevron').click();
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
            maxPerToggle = Math.max(maxPerToggle, treeAnimations - before);
          }
          return { toggles: 12, rowClones, treeStyles, treeAnimations, maxPerToggle };
        } finally {
          Node.prototype.cloneNode = base;
          window.getComputedStyle = style;
          Element.prototype.animate = animate;
        }
      }, branch);
    const preference = async motion => {
      await run(motion => window.journalAppearance.set({ theme: 'light', motion }), motion);
      await until(
        () => run(v => document.documentElement.dataset.motion === v, motion),
        'Motion preference missing',
      );
    };
    await preference('full');
    await delay(300);
    result.idle = await sample('idle');
    result.small = await sample('toggle');
    result.fullCounters = await counts();
    // Geometry and interaction checks are outside the measured frame loops.
    const toastGeometry = () =>
      run(() => {
        const toast = document.createElement('div');
        toast.className = 'toast';
        toast.textContent = '合成验证：操作已保存';
        document.body.append(toast);
        try {
          const animation = toast.getAnimations()[0],
            animations = animation ? 1 : 0;
          const errors = [0, 0.5, 1].map(progress => {
            if (animation) {
              animation.pause();
              animation.currentTime = Number(animation.effect.getTiming().duration) * progress;
            }
            const r = toast.getBoundingClientRect();
            return Number(Math.abs(r.left + r.width / 2 - innerWidth / 2).toFixed(2));
          });
          return { animations, maxCenterError: Math.max(...errors) };
        } finally {
          toast.remove();
        }
      });
    result.toastFull = await toastGeometry();
    if (!baseline) {
      assert.equal(result.fullCounters.rowClones, 0);
      assert.ok(result.fullCounters.treeStyles < 180);
      assert.ok(result.toastFull.maxCenterError <= 1);
      assert.equal(result.toastFull.animations, 1);
      if (process.argv.includes('--flip-limit')) {
        assert.ok(result.fullCounters.maxPerToggle <= 12);
        await run(() => {
          const pane = document.querySelector('.outline-scroll');
          pane.scrollTop = pane.scrollHeight;
        });
        await delay(90);
        result.boundedCounters = await counts('qa-sibling-68');
        assert.ok(result.boundedCounters.treeAnimations > 0);
        assert.ok(result.boundedCounters.maxPerToggle <= 12);
        await run(() => {
          document.querySelector('.outline-scroll').scrollTop = 0;
        });
        await delay(90);
      } else assert.ok(result.fullCounters.treeAnimations > 0);
    }
    if (!baseline) {
      result.popover = await run(async () => {
        const trigger = document.querySelector('.filter-controls button[aria-label="视图选项"]'),
          panel = document.getElementById(trigger.getAttribute('aria-controls'));
        trigger.focus();
        trigger.click();
        await new Promise(r => setTimeout(r, 200));
        const before = panel.getBoundingClientRect();
        trigger.click();
        await Promise.resolve();
        const closing = panel.getAnimations(),
          opacity = closing.find(a => a.transitionProperty === 'opacity');
        if (opacity) {
          opacity.pause();
          opacity.currentTime = Number(opacity.effect.getTiming().duration) / 2;
        }
        const during = panel.getBoundingClientRect(),
          at = document.elementFromPoint(before.left + 5, before.top + 5),
          alpha = Number(getComputedStyle(panel).opacity);
        const exit = {
          fading: alpha > 0 && alpha < 1,
          closed:
            trigger.getAttribute('aria-expanded') === 'false' && !panel.matches(':popover-open'),
          released: panel.inert && !panel.contains(at),
          anchorError: Math.abs(before.top - during.top) + Math.abs(before.left - during.left),
        };
        trigger.click();
        await Promise.resolve();
        const reopened =
          panel.matches(':popover-open') &&
          !panel.inert &&
          trigger.getAttribute('aria-expanded') === 'true';
        await new Promise(r => setTimeout(r, 150));
        const visible = Number(getComputedStyle(panel).opacity) === 1;
        trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await new Promise(r => setTimeout(r, 130));
        return {
          ...exit,
          reopened,
          visible,
          finished: getComputedStyle(panel).display === 'none',
          focus: document.activeElement === trigger,
        };
      });
      for (const k of ['fading', 'closed', 'released', 'reopened', 'visible', 'finished', 'focus'])
        assert.equal(result.popover[k], true, 'Popover ' + k);
      assert.ok(result.popover.anchorError < 1);
    }
    await preference('reduce');
    await delay(100);
    result.reducedCounters = await counts();
    assert.equal(result.reducedCounters.treeAnimations, 0);
    result.toastReduced = await toastGeometry();
    assert.equal(result.toastReduced.animations, 0);
    if (!baseline) {
      assert.equal(result.reducedCounters.rowClones, 0);
      assert.equal(result.reducedCounters.treeStyles, 0);
      // Browser media emulation affects only this synthetic window.
      const debug = win.webContents.debugger;
      debug.attach();
      try {
        await debug.sendCommand('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
        });
        await preference('system');
        await delay(60);
        assert.equal(await run(() => matchMedia('(prefers-reduced-motion: reduce)').matches), true);
        result.systemReduced = await counts();
        assert.deepEqual(result.systemReduced, result.reducedCounters);
        assert.equal((await toastGeometry()).animations, 0);
      } finally {
        await debug.sendCommand('Emulation.setEmulatedMedia', { features: [] });
        debug.detach();
      }
    }
    await preference('full');
    await scope('qa-large');
    await until(
      () => run(() => !!document.querySelector('.virtual-outline')),
      'Virtualization missing',
    );
    await delay(350);
    result.virtualScroll = await sample('scroll');
    assert.ok(result.virtualScroll.maxMountedRows < 100);
    if (!baseline) {
      result.virtualDraft = await run(async () => {
        const pane = document.querySelector('.virtual-outline'),
          id = 'qa-long-0',
          row = () => pane.querySelector('[data-outline-id="qa-long-0"]');
        const frame = () => new Promise(requestAnimationFrame);
        const state = () => ({
          selected: pane.querySelector('.selected')?.dataset.outlineId,
          focus: document.activeElement?.closest('[data-outline-id]')?.dataset.outlineId,
          editing: pane.querySelector('.inline-editor input')?.closest('[data-outline-id]')?.dataset
            .outlineId,
          top: Math.round(pane.scrollTop),
        });
        const until = async (check, phase) => {
          const end = performance.now() + 3000;
          do {
            const found = check();
            if (found) return found;
            await frame();
          } while (performance.now() < end);
          throw Error(phase + ' ' + JSON.stringify(state()));
        };
        pane.scrollTop = 0;
        // A synthetic click must target a physically visible row, never a lingering overscan node.
        const title = await until(() => {
          const r = row()?.getBoundingClientRect(),
            p = pane.getBoundingClientRect();
          return (
            r &&
            pane.scrollTop === 0 &&
            r.top >= p.top - 1 &&
            r.bottom <= p.bottom + 1 &&
            row().querySelector('.tree-title>.editable-value')
          );
        }, 'Target did not enter viewport');
        title.click();
        title.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
        const input = await until(() => {
          const el = row()?.querySelector('.inline-editor input');
          return el && el === document.activeElement && el;
        }, 'Editor did not take focus');
        const before = state(),
          value = '保留未提交的改名';
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.setSelectionRange(2, 5);
        pane.scrollTop = 18000;
        await until(
          () => pane.scrollTop > 15000 && pane.querySelector('[data-outline-id="qa-long-560"]'),
          'Far viewport did not render',
        );
        await frame();
        const after = state(),
          away = {
            same: pane.querySelector('.inline-editor input') === input,
            focus: document.activeElement === input,
            text: input.value === value,
            selection: input.selectionStart === 2 && input.selectionEnd === 5,
            rows: pane.querySelectorAll('[data-outline-id]').length,
            scrolled: pane.scrollTop > 15000,
          };
        pane.scrollTop = 0;
        await until(
          () => pane.scrollTop === 0 && pane.querySelector('[data-outline-id="qa-large"]'),
          'Starting viewport did not render',
        );
        await frame();
        const returned =
          row()?.querySelector('.inline-editor input') === input && input.value === value;
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await frame();
        return {
          ...away,
          returned,
          cancelled: !pane.querySelector('.inline-editor input'),
          id,
          before,
          after,
        };
      });
      assert.ok(result.virtualDraft.rows < 100);
      for (const key of ['same', 'focus', 'text', 'selection', 'scrolled', 'returned', 'cancelled'])
        assert.equal(result.virtualDraft[key], true, 'Virtual editor ' + key);
    }
    await run(() => document.querySelector('.top-navigation [aria-label="今日"]').click());
    await run(() =>
      window.journal
        .command({ type: 'focus.start', payload: { taskId: 'qa-start', skipEstimate: true } })
        .then(() => true),
    );
    await until(
      () => run(() => !!document.querySelector('.today-timer .big-timer')),
      'Timer did not start',
    );
    await delay(400);
    result.tick = await run(async () => {
      const target = document.querySelector('.today-timer .big-timer'),
        values = new Set([target.textContent]);
      let cssStarts = 0,
        waapiStarts = 0;
      const events = [];
      const observer = new MutationObserver(() => values.add(target.textContent));
      observer.observe(target, { subtree: true, childList: true, characterData: true });
      const css = e => {
          cssStarts++;
          events.push({
            name: e.animationName,
            target: e.target?.className,
            type: e.target?.tagName,
            value: target.textContent,
          });
        },
        original = Element.prototype.animate;
      document.addEventListener('animationstart', css, true);
      Element.prototype.animate = function (...a) {
        waapiStarts++;
        return original.apply(this, a);
      };
      try {
        await new Promise(r => setTimeout(r, 3250));
        return { distinctDisplayedSeconds: values.size, cssStarts, waapiStarts, events };
      } finally {
        observer.disconnect();
        document.removeEventListener('animationstart', css, true);
        Element.prototype.animate = original;
      }
    });
    assert.ok(result.tick.distinctDisplayedSeconds >= 3);
    assert.equal(result.tick.cssStarts + result.tick.waapiStarts, 0);
    result.ok = true;
  })
  .catch(e => {
    result.error = e.stack;
  })
  .finally(() => app.quit());
