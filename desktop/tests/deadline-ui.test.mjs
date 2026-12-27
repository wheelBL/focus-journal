import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { JournalService } from '../core/service.ts';
import { emptyState } from '../core/types.ts';
const dom = new JSDOM('<!doctype html><div id="root"></div>', {
  url: 'http://localhost',
  pretendToBeVisual: true,
});
for (const key of [
  'window',
  'document',
  'HTMLElement',
  'HTMLInputElement',
  'HTMLSelectElement',
  'HTMLTextAreaElement',
  'Event',
  'MouseEvent',
  'KeyboardEvent',
  'CustomEvent',
])
  globalThis[key] = dom.window[key];
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
globalThis.requestAnimationFrame = cb => setTimeout(cb, 0);
globalThis.cancelAnimationFrame = clearTimeout;
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
dom.window.HTMLElement.prototype.scrollBy = function () {};
dom.window.HTMLDialogElement.prototype.showModal = function () {
  this.setAttribute('open', '');
};
dom.window.HTMLDialogElement.prototype.close = function () {
  this.removeAttribute('open');
};
class Store {
  path = 'deadline UI tests';
  state = emptyState();
  load() {
    return structuredClone(this.state);
  }
  save(s) {
    this.state = structuredClone(s);
  }
  close() {}
}
class Clock {
  time = Date.parse('2026-10-19T14:00:00');
  now() {
    return this.time;
  }
  monotonic() {
    return 0;
  }
}
const clock = new Clock(),
  service = new JournalService(new Store(), clock);
let notifyChanged = () => {};
window.journal = {
  snapshot: async () => service.snapshot(),
  command: async c => service.execute(c),
  onChanged: fn => {
    notifyChanged = fn;
    return () => {
      notifyChanged = () => {};
    };
  },
  exportData: async () => null,
  importData: async () => null,
  openDataFolder: async () => {},
  windowAction: async () => {},
};
const { default: React, act } = await import('react'),
  { createRoot } = await import('react-dom/client');
const folder = path.resolve('qa-evidence/release-0.8.0/dom');
mkdirSync(folder, { recursive: true });
const output = path.join(folder, 'deadline-app.mjs');
await build({
  entryPoints: ['src/App.tsx'],
  outfile: output,
  bundle: true,
  platform: 'node',
  format: 'esm',
  packages: 'external',
  jsx: 'automatic',
  loader: { '.css': 'empty' },
  logLevel: 'silent',
});
const { default: App } = await import(pathToFileURL(output).href);
const query = (s, root = document) => {
  const e = root.querySelector(s);
  assert.ok(e, `Missing ${s}`);
  return e;
};
const label = (name, root = document) => query(`[aria-label="${name}"]`, root);
const button = (name, root = document) => {
  const e = [...root.querySelectorAll('button')].find(b => b.textContent.trim() === name);
  assert.ok(e, `Missing button ${name}`);
  return e;
};
const action = async fn =>
  act(async () => {
    await fn();
    await new Promise(r => setTimeout(r, 5));
  });
const click = e => action(() => e.click());
const input = (el, value) =>
  action(() => {
    const proto =
      el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    el.dispatchEvent(
      new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
    );
  });
const openDeadline = prefix => click(query(`button[aria-label^="${prefix}："]`));
const get = id => service.snapshot().state.tasks.find(t => t.id === id);

test('deadline precision works across tree, inspector, Today planning and task creation', async t => {
  const dateId = service
    .execute({
      type: 'task.save',
      payload: { title: '日期任务', dueAt: '2026-10-23', estimateMinutes: 25 },
    })
    .state.tasks.at(-1).id;
  const exactId = service
    .execute({
      type: 'task.save',
      payload: {
        title: '原有精确时间',
        dueAt: new Date('2026-10-26T00:00:00').toISOString(),
        estimateMinutes: 25,
      },
    })
    .state.tasks.at(-1).id;
  const root = createRoot(query('#root'));
  await action(() => root.render(React.createElement(App)));
  try {
    await t.test(
      'tree opens date-only calendar popover without mode select, adds optional time and cancels safely',
      async () => {
        await click(label('任务'));
        await openDeadline('截止时间 日期任务');
        let editor = label('截止时间 日期任务编辑');
        assert.equal(editor.querySelector('select'), null);
        assert.equal(label('2026-10-23', editor).getAttribute('aria-pressed'), 'true');
        await click(button('+ 添加时间', editor));
        await input(label('截止时刻', editor), '15:30');
        await click(button('确定', editor));
        assert.equal(get(dateId).dueAt, new Date('2026-10-23T15:30').toISOString());
        assert.match(query('button[aria-label^="截止时间 日期任务："]').textContent, /15:30/);
        await openDeadline('截止时间 日期任务');
        editor = label('截止时间 日期任务编辑');
        await input(label('截止时刻', editor), '20:00');
        await action(() =>
          editor.dispatchEvent(
            new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
          ),
        );
        assert.equal(document.querySelectorAll('.deadline-popover').length, 0);
        assert.equal(get(dateId).dueAt, new Date('2026-10-23T15:30').toISOString());
      },
    );
    await t.test(
      'inspector removes time back to date-only, supports 1-click quick pills, clear and undo',
      async () => {
        await click(label('日期任务', query('[role=tree]')));
        await openDeadline('详情截止时间');
        let editor = label('详情截止时间编辑');
        await click(button('移除时间', editor));
        assert.equal(get(dateId).dueAt, '2026-10-23');
        await click(
          button('明天', query('[aria-label="快捷设置截止时间"]', query('.task-inspector'))),
        );
        assert.equal(get(dateId).dueAt, '2026-10-20');
        await openDeadline('详情截止时间');
        editor = label('详情截止时间编辑');
        await click(label('2026-10-25', editor));
        assert.equal(get(dateId).dueAt, '2026-10-25');
        assert.match(query('.task-inspector').textContent, /2026-10-25/);
        await openDeadline('详情截止时间');
        editor = label('详情截止时间编辑');
        await click(button('清除', editor));
        assert.equal(get(dateId).dueAt, null);
        await action(() =>
          label('日期任务', query('[role=tree]')).dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'z',
              ctrlKey: true,
              bubbles: true,
              cancelable: true,
            }),
          ),
        );
        assert.equal(get(dateId).dueAt, '2026-10-25');
      },
    );
    await t.test(
      'weekly saved-view filtering includes inclusive Sunday and excludes exact Monday',
      async () => {
        await click(button('筛选'));
        await input(label('筛选状态'), 'open');
        await input(label('筛选截止时间'), 'through-week');
        assert.ok(label('日期任务', query('[role=tree]')));
        assert.ok(!document.querySelector('[role=treeitem][aria-label="原有精确时间"]'));
        await click(button('清除筛选'));
      },
    );
    await t.test(
      'Today planning preserves exact timestamps until explicitly removing time',
      async () => {
        await click(label('原有精确时间', query('[role=tree]')));
        await click(label('加星标 原有精确时间'));
        await click(label('今日'));
        const card = query('.today-next');
        assert.equal(query('.task-title', card).textContent, '原有精确时间');
        await click(button('2026-10-26 00:00', card));
        const dialog = query('dialog');
        assert.equal(dialog.querySelector('select'), null);
        assert.equal(label('截止时间', dialog).value, '2026-10-26');
        assert.equal(label('截止时间时刻', dialog).value, '00:00');
        await click(button('移除时间', dialog));
        await input(label('截止时间', dialog), '2026-10-23');
        await click(button('保存计划', dialog));
        assert.equal(get(exactId).dueAt, '2026-10-23');
        assert.ok(button('2026-10-23'));
      },
    );
    await t.test(
      'task creation offers date without mode select and saves quick/calendar date',
      async () => {
        await action(() =>
          window.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'n',
              ctrlKey: true,
              bubbles: true,
              cancelable: true,
            }),
          ),
        );
        const dialog = query('dialog');
        const title = query('input[maxlength="120"]', dialog);
        await input(title, '新日期事项');
        assert.equal(dialog.querySelector('select[aria-label="截止时间方式"]'), null);
        await input(label('截止时间', dialog), '2026-10-24');
        await click(button('保存事项', dialog));
        assert.equal(
          service.snapshot().state.tasks.find(t => t.title === '新日期事项').dueAt,
          '2026-10-24',
        );
      },
    );
    await t.test(
      'planned date calendar popover and task-to-note UI conversion work cleanly',
      async () => {
        await click(label('任务'));
        await click(label('新日期事项', query('[role=tree]')));
        await click(label('详情计划开始：未填写'));
        const plannedPop = label('详情计划开始编辑');
        await click(button('今天', plannedPop));
        const created = service.snapshot().state.tasks.find(t => t.title === '新日期事项');
        assert.equal(created.plannedDate, '2026-10-19');

        // Convert arranged task -> opens confirmation dialog and clears arrangements
        await click(label('更多操作', query('.task-inspector')));
        await click(button('转为笔记…', query('.task-inspector')));
        const convertDialog = query('dialog');
        assert.match(convertDialog.textContent, /计划开始、截止时间/);
        await click(button('清除安排并转为笔记', convertDialog));
        const afterNote = service.snapshot().state.tasks.find(t => t.id === created.id);
        assert.equal(afterNote.itemType, 'note');
        assert.equal(afterNote.plannedDate, null);
        assert.equal(afterNote.dueAt, null);
      },
    );
    await t.test(
      'Today collapsed overdue triage dialog, capacity bar, and 5-minute icebreaker work seamlessly',
      async () => {
        const overdueA = service
          .execute({
            type: 'task.save',
            payload: { title: '假死线任务', dueAt: '2026-10-10', estimateMinutes: 150 },
          })
          .state.tasks.at(-1).id;
        const overdueB = service
          .execute({
            type: 'task.save',
            payload: { title: '先放一边任务', dueAt: '2026-10-16', estimateMinutes: 120 },
          })
          .state.tasks.at(-1).id;
        // Put both on today's work plan with explicit minutes so capacity bar shows overload (> 4h)
        service.execute({
          type: 'work-day.choose',
          payload: { id: overdueA, date: '2026-10-19', selected: true, minutes: 150 },
        });
        service.execute({
          type: 'work-day.choose',
          payload: { id: overdueB, date: '2026-10-19', selected: true, minutes: 120 },
        });
        await action(() => notifyChanged());
        await click(label('今日'));
        const capBar = query('[aria-label="今日负荷"]');
        assert.match(capBar.textContent, /今天排得较满/);
        const banner = query('[aria-label="逾期待整理"]');
        assert.match(banner.textContent, /有 2 项较早的截止待重新安排/);
        await click(button('花 1 分钟整理', banner));
        const triage = query('dialog');
        assert.match(triage.textContent, /先放一边任务/);
        await click(button('4 先放一放', triage));
        assert.equal(get(overdueB).availability, 'paused');
        assert.equal(get(overdueB).reviewSchedule?.enabled, true);
        assert.match(triage.textContent, /假死线任务/);
        await click(button('3 改为计划开始', triage));
        assert.equal(get(overdueA).dueAt, null);
        assert.equal(get(overdueA).plannedDate, '2026-10-19');
        assert.match(triage.textContent, /队列已清空/);
        await click(button('完成', triage));
        assert.equal(document.querySelector('[aria-label="逾期待整理"]'), null);

        // 5-minute icebreaker on unstarted task in Task inspector
        await click(label('任务'));
        await click(label('假死线任务', query('[role=tree]')));
        const iceBtn = button('先试 5 分钟', query('.task-inspector'));
        await click(iceBtn);
        assert.equal(service.snapshot().timers[0].targetMinutes, 5);

        // Changing the day of an exact deadline keeps its local time and precision.
        const exactId = service
          .execute({
            type: 'task.save',
            payload: {
              title: '保留时刻的逾期事项',
              dueAt: new Date('2026-10-10T18:30').toISOString(),
            },
          })
          .state.tasks.at(-1).id;
        await action(() => notifyChanged());
        await click(label('今日'));
        const exactBanner = query('[aria-label="逾期待整理"]');
        await click(button('花 1 分钟整理', exactBanner));
        const exactTriage = query('dialog');
        await click(button('2 改期…', exactTriage));
        await click(button('明天', exactTriage));
        assert.equal(
          service.snapshot().state.tasks.find(t => t.id === exactId).dueAt,
          new Date('2026-10-20T18:30').toISOString(),
        );
      },
    );
  } finally {
    await action(() => root.unmount());
    service.shutdown();
    dom.window.close();
  }
});
