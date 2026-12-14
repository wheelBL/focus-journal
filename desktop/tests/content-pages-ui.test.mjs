import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { JournalService } from '../core/service.ts';
import { emptyState } from '../core/types.ts';

async function harness() {
  const dom = new JSDOM('<!doctype html><div id="workspace-sidebar"></div><div id="root"></div>', {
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
  globalThis.localStorage = dom.window.localStorage;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.requestAnimationFrame = cb => setTimeout(cb, 0);
  globalThis.cancelAnimationFrame = clearTimeout;
  dom.window.HTMLElement.prototype.scrollIntoView = function () {};
  dom.window.HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  dom.window.HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  class Store {
    path = `content UI ${randomUUID()}`;
    state = emptyState();
    load() {
      return structuredClone(this.state);
    }
    save(s) {
      this.state = structuredClone(s);
    }
    close() {}
  }
  const clock = {
      time: Date.parse('2026-11-02T10:00:00'),
      now() {
        return this.time;
      },
      monotonic() {
        return 0;
      },
    },
    service = new JournalService(new Store(), clock);
  const { default: React, act } = await import('react'),
    { createRoot } = await import('react-dom/client'),
    folder = path.resolve('qa-evidence/content-pages/dom');
  mkdirSync(folder, { recursive: true });
  const output = path.join(folder, `${randomUUID()}.mjs`);
  await build({
    stdin: {
      contents: `export {Notes} from './src/Notes';export {Reminders} from './src/Reminders';export {Inbox} from './src/Inbox';export {normalizeReminderRule} from './src/ReminderScheduleEditor';export {AppContext} from './src/ui';export {setContentScope} from './src/content-navigation';`,
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    outfile: output,
    bundle: true,
    platform: 'node',
    format: 'esm',
    packages: 'external',
    jsx: 'automatic',
    loader: { '.css': 'empty' },
    logLevel: 'silent',
  });
  const components = await import(pathToFileURL(output).href),
    root = createRoot(document.querySelector('#root'));
  let setSnapshot,
    mode = 'Notes',
    setMode,
    intercept = null;
  const commands = [],
    dialogs = [];
  function Host() {
    const [snapshot, update] = React.useState(service.snapshot()),
      [page, change] = React.useState(mode);
    setSnapshot = update;
    setMode = change;
    const Page = components[page];
    const run = async command => {
      commands.push(command);
      if (intercept) await intercept(command);
      const result = service.execute(command);
      update(result);
      return result;
    };
    return React.createElement(
      components.AppContext.Provider,
      {
        value: {
          data: snapshot,
          run,
          dialog: spec => dialogs.push(spec),
          notify: () => {},
          busy: false,
          date: '2026-11-02',
          setDate: () => {},
          navigate: () => {},
        },
      },
      React.createElement(Page),
    );
  }
  const action = async fn =>
    act(async () => {
      await fn();
      await new Promise(resolve => setTimeout(resolve, 5));
    });
  const query = (selector, parent = document) => {
      const el = parent.querySelector(selector);
      assert.ok(el, `Missing ${selector}`);
      return el;
    },
    label = (name, parent = document) => query(`[aria-label="${name}"]`, parent),
    button = (name, parent = document) => {
      const el = [...parent.querySelectorAll('button')].find(el => el.textContent.trim() === name);
      assert.ok(el, `Missing button ${name}`);
      return el;
    };
  const click = el => action(() => el.click()),
    input = (el, value) =>
      action(() => {
        const proto =
          el instanceof HTMLSelectElement
            ? HTMLSelectElement.prototype
            : el instanceof HTMLTextAreaElement
              ? HTMLTextAreaElement.prototype
              : HTMLInputElement.prototype;
        Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
        el.dispatchEvent(
          new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }),
        );
      });
  const execute = command => service.execute(command),
    add = (title, parentId = 'inbox', itemType = 'task', description = '') =>
      execute({
        type: 'capture.create',
        payload: {
          parentId,
          draft: {
            title,
            description,
            itemType,
            parentQuery: null,
            tagNames: [],
            plannedDate: null,
            dueAt: null,
            estimateMinutes: null,
            remindAt: null,
            eventAt: null,
            eventEnd: null,
          },
        },
      }).state.tasks.at(-1).id;
  const group = (title, parentId = null) =>
    execute({ type: 'outline.create', payload: { title, parentId, kind: 'group' } }).state.tasks.at(
      -1,
    ).id;
  return {
    components,
    clock,
    service,
    commands,
    dialogs,
    query,
    label,
    button,
    click,
    input,
    action,
    add,
    group,
    execute,
    get: id => service.snapshot().state.tasks.find(t => t.id === id),
    intercept: fn => {
      intercept = fn;
    },
    refresh: (dataPath = service.snapshot().dataPath) =>
      action(() => setSnapshot({ ...service.snapshot(), dataPath })),
    scope: id => action(() => components.setContentScope(service.snapshot().dataPath, id)),
    mount: page =>
      action(() => {
        mode = page;
        root.render(React.createElement(Host));
      }),
    show: page => action(() => setMode(page)),
    close: async () => {
      await action(() => root.unmount());
      service.shutdown();
      dom.window.close();
    },
  };
}

test('notes retain body, cursor and per-scope query across modules; generation preserves the source and links a new task', async () => {
  const h = await harness(),
    { add, group, click, input, label, button, query } = h,
    area = group('MDE'),
    other = group('其他'),
    note = add('接口笔记', area, 'note', '原始正文'),
    second = add('另一篇', area, 'note', '第二篇'),
    foreign = add('别处笔记', other, 'note', '别处');
  try {
    await h.mount('Notes');
    await h.scope(area);
    await click(button('接口笔记原始正文MDE'));
    await input(label('笔记正文'), '保留草稿\n下一步实现接口');
    await input(label('搜索笔记'), '接口');
    await h.show('Reminders');
    await h.show('Notes');
    assert.equal(label('笔记正文').value, '保留草稿\n下一步实现接口');
    assert.equal(label('搜索笔记').value, '接口');
    await h.scope(other);
    assert.equal(label('搜索笔记').value, '');
    assert.match(query('[aria-label="笔记列表"]').textContent, /别处笔记/);
    await h.scope(area);
    assert.equal(label('搜索笔记').value, '接口');
    await click(button('保存笔记'));
    assert.equal(h.get(note).description, '保留草稿\n下一步实现接口');
    await click(button('生成任务'));
    await input(label('生成任务名称'), '实现接口');
    await click(button('生成任务', label('从笔记生成任务')));
    const created = h.service.snapshot().state.tasks.find(t => t.title === '实现接口');
    assert.ok(created);
    assert.equal(created.parentId, area);
    assert.deepEqual(h.get(note).relatedTaskIds, [created.id]);
    assert.equal(h.get(note).itemType, 'note');
    assert.equal(h.get(note).description, '保留草稿\n下一步实现接口');
    await click(button('继续写笔记'));
    assert.equal(label('笔记正文').value, '保留草稿\n下一步实现接口');
    assert.ok(h.get(second) && h.get(foreign));
  } finally {
    await h.close();
  }
});

test('reminders aggregate original sources once, acknowledge without task completion and create standalone reminders directly', async () => {
  const h = await harness(),
    { group, add, execute, click, input, label, button, query } = h,
    g = group('MDE'),
    task = add('附带提醒', g),
    now = h.service.snapshot().now;
  execute({ type: 'reminder.schedule', payload: { id: task, at: now, rule: null } });
  const pure = execute({
    type: 'reminder.create',
    payload: {
      title: '独立提醒',
      parentId: g,
      at: now,
      rule: {
        mode: 'calendar',
        unit: 'day',
        interval: 1,
        anchor: '2026-11-02',
        weekdays: [],
        until: null,
      },
    },
  }).state.tasks.at(-1).id;
  h.service.tick();
  try {
    await h.mount('Reminders');
    assert.equal(document.querySelectorAll('.content-reminder-row').length, 2);
    await click(button('确认本次', label('附带提醒的提醒')));
    assert.equal(h.get(task).status, 'open');
    assert.equal(h.get(task).reminder.state, 'dismissed');
    assert.equal(h.service.snapshot().state.sessions.length, 0);
    await click(button('新增提醒'));
    await input(label('提醒名称'), '喝水');
    await input(label('提醒时间'), '2026-11-03T09:00');
    await click(button('保存提醒'));
    const created = h.service.snapshot().state.tasks.find(t => t.title === '喝水');
    assert.ok(created);
    assert.equal(created.itemType, 'reminder');
    assert.equal(created.parentId, null);
    assert.equal(h.commands.filter(c => c.type === 'reminder.create').length, 1);
    assert.equal(
      h.commands.filter(c => c.type === 'task.save' || c.type === 'reminder.convert').length,
      0,
    );
    await click(query('.content-reminder-select', label('独立提醒的提醒')));
    await click(button('停止提醒'));
    assert.equal(h.get(pure).reminder.state, 'dismissed');
    await input(label('提醒状态筛选'), 'stopped');
    assert.match(label('提醒列表').textContent, /独立提醒/);
    assert.equal(h.get(pure).status, 'open');
  } finally {
    await h.close();
  }
});

test('inbox organization is atomic, failures keep the selected draft, skip keeps contents and save chooses the next item', async () => {
  const h = await harness(),
    { group, add, input, click, label, button, query } = h,
    a = group('产品'),
    b = group('平台', a),
    g = group('三级分组', b),
    first = add('捕获一'),
    second = add('捕获二', 'inbox', 'note', '保留说明');
  let fail = true;
  h.intercept(command => {
    if (command.type === 'inbox.organize' && fail) {
      fail = false;
      throw Error('模拟保存失败');
    }
  });
  try {
    await h.mount('Inbox');
    assert.equal(query('.inbox-editor h2').textContent, '整理第 1 / 2 条');
    assert.equal(query('.inbox-body').open, false);
    assert.equal(document.querySelector('[aria-label="搜索完整分组路径"]'), null);
    await click(query('.inbox-body summary'));
    await input(label('收件箱条目名称'), '整理后的标题');
    await input(label('收件箱条目正文'), '完整说明');
    await input(label('整理内容类型'), 'note');
    await input(label('归属分组'), g);
    await click(button('保存并下一条'));
    assert.match(query('[role="alert"]').textContent, /模拟保存失败/);
    assert.equal(label('收件箱条目名称').value, '整理后的标题');
    assert.equal(h.get(first).parentId, 'inbox');
    assert.equal(h.get(first).itemType, 'task');
    await click(button('跳过，下一条'));
    assert.equal(label('收件箱条目名称').value, '捕获二');
    assert.equal(query('.inbox-editor h2').textContent, '整理第 2 / 2 条');
    assert.equal(h.get(second).parentId, 'inbox');
    assert.equal(query('.inbox-body').open, true);
    assert.equal(document.activeElement, label('收件箱条目名称'));
    await click(button('跳过，下一条'));
    assert.equal(label('收件箱条目名称').value, '整理后的标题');
    await click(button('保存并下一条'));
    assert.equal(h.get(first).parentId, g);
    assert.equal(h.get(first).title, '整理后的标题');
    assert.equal(h.get(first).description, '完整说明');
    assert.equal(h.get(first).itemType, 'note');
    assert.equal(label('收件箱条目名称').value, '捕获二');
    assert.equal(query('.inbox-editor h2').textContent, '整理第 1 / 1 条');
    assert.equal(
      [...query('.inbox-editor-footer').querySelectorAll('button')].some(
        b => b.textContent === '跳过，下一条',
      ),
      false,
    );
    await click(button('保存并结束整理'));
    assert.equal(h.get(second).parentId, null);
    assert.match(label('收件箱内容').textContent, /没有待澄清内容/);
    assert.equal(h.service.snapshot().state.tasks.filter(t => t.id === 'inbox').length, 1);
  } finally {
    await h.close();
  }
});

test('Inbox group search reveals only when useful, keeps duplicate path identities and never submits by selecting', async () => {
  const h = await harness();
  try {
    const a = h.group('甲'),
      b = h.group('乙'),
      left = h.group('交付', a),
      right = h.group('交付', b),
      blocked = h.group('关闭路径'),
      hidden = h.group('不应出现', blocked);
    for (let i = 0; i < 5; i++) h.group('资料 ' + i);
    h.execute({
      type: 'item.change',
      payload: { id: blocked, action: 'delete', confirmBranch: true },
    });
    const id = h.add('归档到乙');
    await h.mount('Inbox');
    assert.equal(document.querySelector('[aria-label="搜索完整分组路径"]'), null);
    await h.click(h.button('搜索分组'));
    const group = h.label('归属分组'),
      search = h.label('搜索完整分组路径');
    assert.equal(document.activeElement, search);
    assert.equal(
      [...group.options].some(o => o.value === hidden),
      false,
    );
    await h.input(search, '交付');
    assert.deepEqual(
      [...group.options]
        .filter(o => o.value !== '__root__')
        .map(o => o.value)
        .sort(),
      [left, right].sort(),
    );
    await h.input(search, '乙 / 交付');
    await h.action(() =>
      search.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      ),
    );
    assert.equal(group.value, right);
    assert.equal(document.activeElement, group);
    assert.equal(h.get(id).parentId, 'inbox');
    await h.click(h.button('保存并结束整理'));
    assert.equal(h.get(id).parentId, right);
    assert.equal(document.activeElement, h.button('记录到收件箱'));
  } finally {
    await h.close();
  }
});

test('Inbox preserves a local body while following clean external fields and reopening on restore', async () => {
  const h = await harness(),
    id = h.add('第一次记录');
  try {
    await h.mount('Inbox');
    assert.equal(h.query('.inbox-body').open, false);
    await h.click(h.query('.inbox-body summary'));
    await h.input(h.label('收件箱条目正文'), '自己还没提交');
    h.execute({ type: 'outline.patch', payload: { id, field: 'title', value: '外部已改名' } });
    h.execute({
      type: 'outline.patch',
      payload: { id, field: 'description', value: '其他窗口的正文' },
    });
    await h.refresh();
    assert.equal(h.label('收件箱条目名称').value, '外部已改名');
    assert.equal(h.label('收件箱条目正文').value, '自己还没提交');
    assert.match(h.query('.inbox-editor').textContent, /已在别处修改/);
    await h.show('Notes');
    await h.show('Inbox');
    assert.equal(h.query('.inbox-body').open, true);
    assert.equal(h.label('收件箱条目正文').value, '自己还没提交');
    assert.equal(h.get(id).description, '其他窗口的正文');
    await h.click(h.button('保存并结束整理'));
    assert.equal(h.get(id).description, '自己还没提交');
    assert.equal(h.get(id).title, '外部已改名');
  } finally {
    await h.close();
  }
});

test('a concurrent capture selects its own command receipt and a slow organize does not steal a newer editor', async () => {
  const h = await harness(),
    a = h.add('正在整理'),
    b = h.add('下一条');
  let release;
  try {
    await h.mount('Inbox');
    await h.click(h.button('记录到收件箱'));
    await h.input(h.label('捕获内容名称'), '自己的新捕获');
    h.intercept(c => {
      if (c.type === 'capture.create') {
        h.intercept(null);
        h.add('另一窗口同时创建');
      }
    });
    await h.click(h.button('保存到收件箱'));
    assert.equal(h.label('收件箱条目名称').value, '自己的新捕获');
    const row = title =>
      [...h.label('收件箱内容').querySelectorAll('button')].find(
        e => e.querySelector('strong')?.textContent === title,
      );
    await h.click(row('正在整理'));
    h.intercept(c => (c.type === 'inbox.organize' ? new Promise(ok => (release = ok)) : undefined));
    await h.click(h.button('保存并下一条'));
    await h.click(row('下一条'));
    await h.input(h.label('收件箱条目名称'), '下一条仍在编辑');
    await h.action(() => h.label('收件箱条目名称').focus());
    await h.action(() => release());
    assert.equal(h.get(a).parentId, null);
    assert.equal(h.get(b).parentId, 'inbox');
    assert.equal(h.label('收件箱条目名称').value, '下一条仍在编辑');
    assert.equal(document.activeElement, h.label('收件箱条目名称'));
  } finally {
    await h.close();
  }
});

test('organizing keeps the same Inbox record locked across remount, preserves newer cached content and allows editing other records', async () => {
  const h = await harness(),
    first = h.add('等待写入'),
    second = h.add('其他条目'),
    key = `journal.inbox-draft.${h.service.snapshot().dataPath}.${first}`;
  let release;
  h.intercept(c =>
    c.type === 'inbox.organize' ? new Promise(resolve => (release = resolve)) : undefined,
  );
  try {
    await h.mount('Inbox');
    await h.input(h.label('收件箱条目名称'), '已提交 A');
    await h.click(h.button('保存并下一条'));
    await h.show('Notes');
    await h.show('Inbox');
    assert.equal(h.label('整理收件箱条目').getAttribute('aria-busy'), 'true');
    assert.equal(h.label('收件箱条目名称').matches(':disabled'), true);
    assert.equal(h.label('整理内容类型').matches(':disabled'), true);
    await h.input(h.label('收件箱条目名称'), '试图输入 B');
    assert.equal(JSON.parse(window.localStorage.getItem(key)).title, '已提交 A');
    await h.action(() =>
      h
        .label('整理收件箱条目')
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
    );
    assert.equal(h.commands.filter(c => c.type === 'inbox.organize').length, 1);
    const row = [...h.label('收件箱内容').querySelectorAll('button')].find(
      e => e.querySelector('strong').textContent === '其他条目',
    );
    await h.click(row);
    assert.equal(h.label('收件箱条目名称').matches(':disabled'), false);
    await h.input(h.label('收件箱条目名称'), '其他条目的草稿');
    await h.action(() => h.label('收件箱条目名称').focus());
    const newer = {
      ...JSON.parse(window.localStorage.getItem(key)),
      title: '另一个窗口保留的版本 B',
    };
    window.localStorage.setItem(key, JSON.stringify(newer));
    await h.action(() => release());
    assert.equal(h.get(first).title, '已提交 A');
    assert.equal(h.get(first).parentId, null);
    assert.deepEqual(JSON.parse(window.localStorage.getItem(key)), newer);
    assert.equal(h.get(second).parentId, 'inbox');
    assert.equal(h.label('收件箱条目名称').value, '其他条目的草稿');
    assert.equal(document.activeElement, h.label('收件箱条目名称'));
  } finally {
    await h.close();
  }
});

test('a slow Inbox organize failure survives leaving and reopening, retries once and clears only its successful draft', async () => {
  const h = await harness(),
    id = h.add('等待整理'),
    key = `journal.inbox-draft.${h.service.snapshot().dataPath}.${id}`;
  let fail;
  h.intercept(c =>
    c.type === 'inbox.organize' ? new Promise((_, reject) => (fail = reject)) : undefined,
  );
  try {
    await h.mount('Inbox');
    await h.input(h.label('收件箱条目名称'), '需要重试的标题');
    await h.click(h.button('保存并结束整理'));
    await h.show('Notes');
    await h.action(() => fail(Error('磁盘暂不可写')));
    assert.equal(h.get(id).parentId, 'inbox');
    await h.show('Inbox');
    assert.equal(h.label('整理收件箱条目').getAttribute('aria-busy'), 'false');
    assert.match(h.query('.inbox-editor [role=alert]').textContent, /磁盘暂不可写/);
    assert.equal(h.label('收件箱条目名称').value, '需要重试的标题');
    await h.input(h.label('收件箱条目名称'), '修改后重试');
    h.intercept(null);
    await h.click(h.button('保存并结束整理'));
    assert.equal(h.commands.filter(c => c.type === 'inbox.organize').length, 2);
    assert.equal(h.get(id).title, '修改后重试');
    assert.equal(h.get(id).parentId, null);
    assert.equal(window.localStorage.getItem(key), null);
    assert.equal(document.querySelector('.inbox-editor'), null);
  } finally {
    await h.close();
  }
});

test('organize locks, errors and drafts are scoped to one journal even when ids match', async () => {
  const h = await harness(),
    id = h.add('相同标识的条目'),
    otherPath = 'separate fixture ' + id;
  let fail;
  h.intercept(c =>
    c.type === 'inbox.organize' ? new Promise((_, reject) => (fail = reject)) : undefined,
  );
  try {
    await h.mount('Inbox');
    await h.input(h.label('收件箱条目名称'), '原日志的草稿');
    await h.click(h.button('保存并结束整理'));
    await h.refresh(otherPath);
    assert.equal(h.label('收件箱条目名称').matches(':disabled'), false);
    assert.equal(h.label('收件箱条目名称').value, '相同标识的条目');
    await h.input(h.label('收件箱条目名称'), '另一日志的草稿');
    await h.action(() => fail(Error('原日志写入失败')));
    assert.equal(document.querySelector('.inbox-editor [role=alert]'), null);
    await h.refresh();
    assert.match(h.query('.inbox-editor [role=alert]').textContent, /原日志写入失败/);
    assert.equal(h.label('收件箱条目名称').value, '原日志的草稿');
    assert.equal(
      JSON.parse(window.localStorage.getItem(`journal.inbox-draft.${otherPath}.${id}`)).title,
      '另一日志的草稿',
    );
  } finally {
    await h.close();
  }
});

test('Inbox capture shows the same in-flight draft and opens the committed item after remount', async () => {
  const h = await harness();
  let release;
  h.intercept(c => (c.type === 'capture.create' ? new Promise(ok => (release = ok)) : undefined));
  try {
    await h.mount('Inbox');
    await h.click(h.button('记录到收件箱'));
    await h.input(h.label('捕获内容名称'), '捕获 A');
    await h.click(h.button('保存到收件箱'));
    await h.show('Notes');
    await h.show('Inbox');
    assert.equal(h.label('捕获内容名称').matches(':disabled'), true);
    await h.action(() => release());
    assert.equal(h.label('收件箱条目名称').value, '捕获 A');
    await h.click(h.button('记录到收件箱'));
    await h.input(h.label('捕获内容名称'), '新草稿 B');
    await h.show('Notes');
    await h.show('Inbox');
    assert.equal(h.label('捕获内容名称').value, '新草稿 B');
    assert.equal(h.service.snapshot().state.tasks.filter(t => t.title === '捕获 A').length, 1);
  } finally {
    await h.close();
  }
});

for (const [module, open, field, save, command] of [
  ['Inbox', '记录到收件箱', '捕获内容名称', '保存到收件箱', 'capture.create'],
  ['Notes', '新增笔记', '笔记名称', '保存笔记', 'capture.create'],
  ['Reminders', '新增提醒', '提醒名称', '保存提醒', 'reminder.create'],
])
  test(
    module +
      ' creation keeps its submitted draft and retry after navigating away during a failed write',
    async () => {
      const h = await harness();
      let reject;
      h.intercept(c =>
        c.type === command ? new Promise((_, fail) => (reject = fail)) : undefined,
      );
      const away = module === 'Notes' ? 'Inbox' : 'Notes';
      try {
        await h.mount(module);
        await h.click(h.button(open));
        await h.input(h.label(field), '第一份输入');
        if (module === 'Reminders') await h.input(h.label('提醒时间'), '2026-11-04T09:00');
        await h.click(h.button(save));
        await h.show(away);
        await h.show(module);
        assert.equal(h.label(field).matches(':disabled'), true);
        await h.input(h.label(field), '覆盖不了先前的草稿');
        assert.equal(h.label(field).value, '第一份输入');
        await h.action(() => reject(Error('虚构的存储错误')));
        await h.show(away);
        await h.show(module);
        assert.equal(h.label(field).value, '第一份输入');
        assert.equal(h.label(field).matches(':disabled'), false);
        assert.match(h.query('form[aria-busy] [role=alert]').textContent, /虚构的存储错误/);
        h.intercept(null);
        await h.click(h.button(save));
        assert.equal(
          h.service.snapshot().state.tasks.filter(x => x.title === '第一份输入').length,
          1,
        );
        assert.equal(h.commands.filter(c => c.type === command).length, 2);
      } finally {
        await h.close();
      }
    },
  );

test('inbox reminder save guards duplicate writes and keeps the submitted fields until the atomic result', async () => {
  const h = await harness(),
    { add, input, click, label, button, action } = h,
    id = add('到时取件');
  let release,
    entered = false;
  h.intercept(command => {
    if (command.type === 'inbox.organize') {
      entered = true;
      return new Promise(resolve => {
        release = resolve;
      });
    }
  });
  try {
    await h.mount('Inbox');
    await input(label('整理内容类型'), 'reminder');
    await input(label('提醒时间'), '2026-11-03T11:00');
    await click(button('保存并结束整理'));
    assert.ok(entered);
    assert.equal(h.get(id).parentId, 'inbox');
    assert.equal(label('收件箱条目名称').matches(':disabled'), true);
    assert.equal(
      [...document.querySelectorAll('.inbox-editor-footer button')].some(
        b => b.textContent === '跳过，下一条',
      ),
      false,
    );
    await action(() => button('正在保存…').click());
    assert.equal(h.commands.filter(c => c.type === 'inbox.organize').length, 1);
    await action(() => release());
    assert.equal(h.get(id).itemType, 'reminder');
    assert.equal(h.get(id).parentId, null);
    assert.equal(h.get(id).status, 'open');
    assert.match(document.body.textContent, /没有待澄清内容/);
  } finally {
    await h.close();
  }
});

test('Inbox only submits on a fresh save chord, preserving composition, newlines and Escape drafts', async () => {
  const h = await harness(),
    first = h.add('先整理'),
    second = h.add('随后整理');
  const press = async (target, key, options) => {
    const event = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
      ...options,
    });
    await h.action(() => target.dispatchEvent(event));
    return event.defaultPrevented;
  };
  const saves = () => h.commands.filter(command => command.type === 'inbox.organize');
  try {
    await h.mount('Inbox');
    const title = h.label('收件箱条目名称'),
      body = h.label('收件箱条目正文');
    assert.equal(h.query('.inbox-editor-fields').contains(h.button('保存并下一条')), false);
    assert.equal(h.query('.inbox-editor-footer').contains(h.button('保存并下一条')), true);
    await h.click(h.query('.inbox-body summary'));
    await h.input(body, '仍在输入\n保留下一行');
    await h.action(() => body.focus());
    assert.equal(await press(title, 'Enter', { isComposing: true }), true);
    assert.equal(await press(body, 'Enter', { ctrlKey: true, keyCode: 229 }), true);
    assert.equal(await press(body, 'Process', { ctrlKey: true, keyCode: 229 }), true);
    assert.equal(await press(body, 'Enter', { ctrlKey: true, repeat: true }), true);
    assert.equal(await press(title, 'Enter', { repeat: true }), true);
    assert.equal(await press(body, 'Enter', { repeat: true }), false);
    assert.equal(await press(body, 'Enter', {}), false);
    assert.equal(saves().length, 0);
    await press(body, 'Escape', {});
    assert.equal(h.label('收件箱条目正文').value, '仍在输入\n保留下一行');
    assert.equal(saves().length, 0);
    assert.equal(await press(body, 'Enter', { ctrlKey: true }), true);
    assert.equal(saves().length, 1);
    assert.equal(h.get(first).description, '仍在输入\n保留下一行');
    assert.equal(h.label('收件箱条目名称').value, '随后整理');
    assert.equal(
      await press(h.label('收件箱条目正文'), 'Enter', { ctrlKey: true, repeat: true }),
      true,
    );
    assert.equal(h.get(second).parentId, 'inbox');
    assert.equal(saves().length, 1);
    window.journalPlatform = 'darwin';
    await h.refresh();
    assert.equal(await press(h.label('收件箱条目正文'), 'Enter', { metaKey: true }), true);
    assert.equal(saves().length, 2);
    assert.equal(h.get(second).parentId, null);
  } finally {
    await h.close();
  }
});

test('explicit content locate previews a filtered note without clearing its query', async () => {
  const h = await harness(),
    id = h.add('目标笔记', null, 'note', '目标正文');
  try {
    await h.mount('Notes');
    await h.input(h.label('搜索笔记'), '不匹配');
    await h.show('Inbox');
    window.sessionStorage.setItem(
      'journal-content-locate',
      JSON.stringify({ id, module: 'notes' }),
    );
    await h.show('Notes');
    assert.equal(h.label('笔记正文').value, '目标正文');
    assert.equal(h.label('搜索笔记').value, '不匹配');
    assert.match(document.body.textContent, /当前笔记已不符合筛选/);
    assert.equal(window.sessionStorage.getItem('journal-content-locate'), null);
  } finally {
    await h.close();
  }
});

test('saved note caches follow external edits while conflicting unsaved fields survive across scopes', async () => {
  const h = await harness(),
    g = h.group('MDE'),
    id = h.add('初始标题', g, 'note', '初始正文');
  try {
    await h.mount('Notes');
    await h.input(h.label('笔记正文'), '第一次保存');
    await h.click(h.button('保存笔记'));
    await h.show('Inbox');
    h.execute({ type: 'note.update', payload: { id, title: '外部标题', description: '外部正文' } });
    await h.refresh();
    await h.show('Notes');
    assert.equal(h.label('笔记正文').value, '外部正文');
    assert.equal(h.label('笔记名称').value, '外部标题');
    assert.equal(h.button('保存笔记').disabled, true);
    await h.input(h.label('笔记正文'), '保留未保存内容');
    h.execute({
      type: 'note.update',
      payload: { id, title: '较新的标题', description: '另一个窗口的正文' },
    });
    await h.refresh();
    assert.equal(h.label('笔记正文').value, '保留未保存内容');
    assert.equal(h.label('笔记名称').value, '较新的标题');
    assert.match(document.body.textContent, /已在别处修改/);
    await h.scope(g);
    assert.equal(h.label('笔记正文').value, '保留未保存内容');
    await h.click(h.button('保存笔记'));
    assert.equal(h.get(id).description, '保留未保存内容');
    assert.equal(h.get(id).title, '较新的标题');
    assert.equal(document.body.textContent.includes('已在别处修改'), false);
  } finally {
    await h.close();
  }
});

test('a late note save updates the journal but keeps a newer draft opened while waiting', async () => {
  const h = await harness(),
    id = h.add('异步笔记', null, 'note', '起始');
  let release;
  h.intercept(command =>
    command.type === 'note.update'
      ? new Promise(resolve => {
          release = resolve;
        })
      : undefined,
  );
  try {
    await h.mount('Notes');
    await h.input(h.label('笔记正文'), '已提交文本');
    await h.click(h.button('保存笔记'));
    await h.show('Inbox');
    await h.show('Notes');
    await h.input(h.label('笔记正文'), '返回后的新草稿');
    await h.action(() => release());
    assert.equal(h.get(id).description, '已提交文本');
    assert.equal(h.label('笔记正文').value, '返回后的新草稿');
    await h.show('Inbox');
    await h.show('Notes');
    assert.equal(h.label('笔记正文').value, '返回后的新草稿');
  } finally {
    await h.close();
  }
});

test('recurring reminder editors follow each next occurrence and preserve task completion recurrence', async () => {
  const h = await harness(),
    id = h.add('重复附带提醒', null),
    rule = {
      mode: 'calendar',
      unit: 'day',
      interval: 1,
      anchor: '2026-11-02',
      weekdays: [],
      until: null,
    },
    completion = { ...rule, mode: 'completion', interval: 3 };
  h.execute({ type: 'recurrence.set', payload: { id, rule: completion } });
  h.execute({ type: 'reminder.schedule', payload: { id, at: h.service.snapshot().now, rule } });
  h.service.tick();
  try {
    await h.mount('Reminders');
    assert.equal(h.label('提醒时间').value, '2026-11-02T10:00');
    await h.click(h.button('确认本次', h.label('重复附带提醒的提醒')));
    assert.equal(h.label('提醒时间').value, '2026-11-03T10:00');
    assert.deepEqual(h.get(id).recurrence, completion);
    await h.input(h.label('提醒时间'), '2026-11-04T08:00');
    await h.click(h.button('保存提醒安排'));
    assert.deepEqual(h.get(id).recurrence, completion);
    assert.equal(h.get(id).reminderRecurrence.anchor, '2026-11-04');
    assert.equal(h.get(id).reminderRecurrence.mode, 'calendar');
    assert.equal(h.get(id).status, 'open');
  } finally {
    await h.close();
  }
});

test('standalone reminder schedules advance without resurrecting an old editor draft', async () => {
  const h = await harness(),
    rule = {
      mode: 'calendar',
      unit: 'day',
      interval: 1,
      anchor: '2026-11-02',
      weekdays: [],
      until: null,
    };
  h.execute({
    type: 'reminder.create',
    payload: { title: '每日提醒', parentId: null, at: h.service.snapshot().now, rule },
  });
  h.service.tick();
  try {
    await h.mount('Reminders');
    await h.click(h.button('确认本次', h.label('每日提醒的提醒')));
    assert.equal(h.label('提醒时间').value, '2026-11-03T10:00');
    await h.show('Inbox');
    await h.show('Reminders');
    assert.equal(h.label('提醒时间').value, '2026-11-03T10:00');
    await h.input(h.label('提醒说明'), '未保存的提醒草稿');
    const id = h.service.snapshot().state.tasks.find(t => t.title === '每日提醒').id;
    h.execute({
      type: 'reminder.update',
      payload: {
        id,
        title: '改名后的提醒',
        at: new Date('2026-11-05T10:00').toISOString(),
        rule: { ...rule, anchor: '2026-11-05' },
      },
    });
    await h.refresh();
    assert.equal(h.label('提醒名称').value, '改名后的提醒');
    assert.equal(h.label('提醒时间').value, '2026-11-05T10:00');
    assert.equal(h.label('提醒说明').value, '未保存的提醒草稿');
  } finally {
    await h.close();
  }
});

test('event recurrence anchors use the local date across the UTC midnight boundary', async () => {
  const previousZone = process.env.TZ;
  process.env.TZ = 'Asia/Shanghai';
  const h = await harness();
  try {
    const instant = new Date('2026-11-03T00:30:00').toISOString(),
      rule = {
        mode: 'calendar',
        unit: 'day',
        interval: 1,
        anchor: '2026-11-01',
        weekdays: [],
        until: null,
      };
    assert.equal(instant.slice(0, 10), '2026-11-02');
    assert.equal(h.components.normalizeReminderRule(rule, instant).anchor, '2026-11-03');
    assert.equal(h.components.normalizeReminderRule(rule, '2026-11-03').anchor, '2026-11-03');
  } finally {
    await h.close();
    if (previousZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousZone;
  }
});

test('editing an advanced monthly reminder preserves its original calendar anchor', async () => {
  const h = await harness(),
    rule = {
      mode: 'calendar',
      unit: 'month',
      interval: 1,
      anchor: '2026-01-31',
      weekdays: [],
      until: null,
    },
    id = h
      .execute({
        type: 'reminder.create',
        payload: {
          title: '每月月底',
          parentId: null,
          at: new Date('2026-11-30T09:00').toISOString(),
          rule,
        },
      })
      .state.tasks.at(-1).id;
  try {
    await h.mount('Reminders');
    await h.input(h.label('提醒名称'), '月底复查');
    await h.click(h.button('保存提醒'));
    assert.equal(h.get(id).recurrence.anchor, '2026-01-31');
    h.clock.time = Date.parse('2026-11-30T09:00');
    h.service.tick();
    h.execute({ type: 'item-reminder.dismiss', payload: { id } });
    await h.refresh();
    assert.equal(h.label('提醒时间').value, '2026-12-31T09:00');
    assert.equal(h.get(id).status, 'open');
  } finally {
    await h.close();
  }
});

test('each module restores its unfinished creation form and scope when returning', async () => {
  const h = await harness(),
    g = h.group('MDE'),
    other = h.group('其他');
  try {
    await h.mount('Notes');
    await h.scope(g);
    await h.click(h.button('新增笔记'));
    await h.input(h.label('笔记名称'), '未完成笔记');
    await h.input(h.label('笔记正文'), '未完成正文');
    await h.scope(other);
    assert.equal(document.querySelector('form[aria-label="新增笔记"]'), null);
    await h.scope(g);
    assert.equal(h.label('笔记名称').value, '未完成笔记');
    await h.show('Reminders');
    await h.action(() => window.dispatchEvent(new CustomEvent('journal:new-item')));
    await h.input(h.label('提醒名称'), '未完成提醒');
    await h.input(h.label('提醒时间'), '2026-11-04T09:00');
    await h.show('Inbox');
    await h.click(h.button('记录到收件箱'));
    await h.input(h.label('捕获内容名称'), '未完成捕获');
    await h.show('Notes');
    assert.equal(h.label('笔记名称').value, '未完成笔记');
    assert.equal(h.label('笔记正文').value, '未完成正文');
    await h.show('Reminders');
    assert.equal(h.label('提醒名称').value, '未完成提醒');
    assert.equal(h.label('提醒时间').value, '2026-11-04T09:00');
    await h.show('Inbox');
    assert.equal(h.label('捕获内容名称').value, '未完成捕获');
  } finally {
    await h.close();
  }
});

test('a late Note creation clears its saved form and preserves a draft created in a different scope', async () => {
  const h = await harness(),
    group = h.group('另外分组');
  let release;
  h.intercept(command =>
    command.type === 'capture.create'
      ? new Promise(resolve => {
          release = resolve;
        })
      : undefined,
  );
  try {
    await h.mount('Notes');
    await h.click(h.button('新增笔记'));
    await h.input(h.label('笔记名称'), '后台完成笔记');
    await h.click(h.button('保存笔记'));
    await h.show('Inbox');
    await h.action(() => release());
    await h.show('Notes');
    assert.equal(document.querySelector('form[aria-label="新增笔记"]'), null);
    assert.equal(h.label('笔记名称').value, '后台完成笔记');
    await h.click(h.button('新增笔记'));
    await h.input(h.label('笔记名称'), '第二次提交');
    await h.click(h.button('保存笔记'));
    await h.scope(group);
    await h.click(h.button('新增笔记'));
    await h.input(h.label('笔记名称'), '另一个范围的草稿');
    await h.action(() => release());
    assert.ok(document.querySelector('form[aria-label="新增笔记"]'));
    assert.equal(h.label('笔记名称').value, '另一个范围的草稿');
    assert.equal(h.service.snapshot().state.tasks.filter(t => t.title === '第二次提交').length, 1);
  } finally {
    await h.close();
  }
});

test('secondary note and reminder actions retain existing deletion confirmation and conversion guards', async () => {
  const h = await harness(),
    id = h.add('有任务关联的笔记', null, 'note', '保留正文'),
    task = h.add('关联任务', null);
  h.execute({ type: 'note.link-task', payload: { id, taskId: task } });
  try {
    await h.mount('Notes');
    await h.input(h.label('笔记正文'), '保留草稿');
    await h.click(h.button('笔记更多操作'));
    assert.equal(h.button('转为任务').disabled, true);
    assert.equal(h.button('转为任务').title, '先保存笔记再转换');
    await h.click(h.button('笔记更多操作'));
    await h.click(h.button('保存笔记'));
    await h.click(h.button('笔记更多操作'));
    await h.click(h.button('转为任务'));
    assert.equal(h.get(id).itemType, 'note');
    assert.equal(h.label('笔记正文').value, '保留草稿');
    assert.match(h.query('[role="alert"]').textContent, /关联/);
    await h.click(h.button('笔记更多操作'));
    await h.click(h.button('移入回收站'));
    assert.deepEqual(h.dialogs.at(-1), { type: 'state', id, action: 'delete' });
    assert.equal(h.get(id).deletedAt, null);
    const reminder = h
      .execute({
        type: 'reminder.create',
        payload: {
          title: '次要删除提醒',
          parentId: null,
          at: new Date('2026-11-04T09:00').toISOString(),
          rule: null,
        },
      })
      .state.tasks.at(-1).id;
    await h.refresh();
    await h.show('Reminders');
    await h.click(h.button('提醒更多操作'));
    await h.click(h.button('移入回收站'));
    assert.deepEqual(h.dialogs.at(-1), { type: 'state', id: reminder, action: 'delete' });
    assert.equal(h.get(reminder).deletedAt, null);
  } finally {
    await h.close();
  }
});

test('rapid navigation snapshots the actual note caret before a delayed selection event', async () => {
  const h = await harness(),
    id = h.add('快速返回笔记', null, 'note', '保存后的笔记正文');
  try {
    await h.mount('Notes');
    await h.input(h.label('笔记正文'), '更新后保存的笔记正文');
    await h.click(h.button('保存笔记'));
    await h.action(() => {
      const body = h.label('笔记正文');
      body.focus();
      body.setSelectionRange(4, 7);
      body.scrollTop = 60;
    });
    await h.show('Reminders');
    await h.show('Notes');
    assert.equal(h.label('笔记正文').selectionStart, 4);
    assert.equal(h.label('笔记正文').selectionEnd, 7);
    assert.equal(h.label('笔记正文').scrollTop, 60);
    assert.equal(h.label('笔记正文').value, '更新后保存的笔记正文');
    assert.equal(h.get(id).description, '更新后保存的笔记正文');
  } finally {
    await h.close();
  }
});

test('continue writing after task generation restores the note caret, focus and enclosing reading position', async () => {
  const h = await harness(),
    id = h.add('接着写的笔记', null, 'note', '原始笔记正文');
  try {
    await h.mount('Notes');
    await h.input(h.label('笔记正文'), '正在编辑的笔记正文');
    const body = h.label('笔记正文'),
      pane = h.query('.content-detail-pane');
    await h.action(() => {
      body.focus();
      body.setSelectionRange(3, 5);
      body.scrollTop = 55;
      pane.scrollTop = 90;
    });
    await h.click(
      [...pane.querySelectorAll('.content-note-actions button')].find(button =>
        button.textContent.endsWith('生成任务'),
      ),
    );
    await h.input(h.label('生成任务名称'), '从资料产生的下一步');
    await h.action(() => {
      pane.scrollTop = 420;
    });
    await h.click(h.button('生成任务', h.label('从笔记生成任务')));
    await h.click(h.button('继续写笔记'));
    assert.equal(document.activeElement, body);
    assert.equal(body.selectionStart, 3);
    assert.equal(body.selectionEnd, 5);
    assert.equal(pane.scrollTop, 90);
    assert.equal(body.scrollTop, 55);
    assert.equal(body.value, '正在编辑的笔记正文');
    assert.equal(h.get(id).description, '原始笔记正文');
    assert.equal(
      h.service.snapshot().state.tasks.filter(t => t.title === '从资料产生的下一步').length,
      1,
    );
  } finally {
    await h.close();
  }
});
test('new note and reminder select the records from their own command receipt', async () => {
  const h = await harness();
  try {
    await h.mount('Notes');
    await h.click(h.button('新增笔记'));
    await h.input(h.label('笔记名称'), '我的笔记');
    h.intercept(c => {
      if (c.type === 'capture.create') {
        h.intercept(null);
        h.add('并发笔记', null, 'note', '外部内容');
      }
    });
    await h.click(h.button('保存笔记'));
    assert.equal(h.label('笔记名称').value, '我的笔记');
    await h.show('Reminders');
    await h.click(h.button('新增提醒'));
    await h.input(h.label('提醒名称'), '我的提醒');
    await h.input(h.label('提醒时间'), '2026-11-03T09:00');
    h.intercept(c => {
      if (c.type === 'reminder.create') {
        h.intercept(null);
        h.execute({
          type: 'reminder.create',
          payload: {
            title: '并发提醒',
            parentId: null,
            at: '2026-11-03T08:00:00.000Z',
            rule: null,
          },
        });
      }
    });
    await h.click(h.button('保存提醒'));
    assert.equal(h.label('提醒名称').value, '我的提醒');
  } finally {
    await h.close();
  }
});
