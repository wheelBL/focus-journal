import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { appDom } from './app-dom.mjs';
import { NowDoingStore } from '../electron/now-doing-store.ts';
import { changeNowDoing, emptyNowDoing } from '../core/now-doing.ts';

test('a delayed hand-list write is visible and protected across leaving and returning to Today', async () => {
  const h = await appDom();
  let saved = emptyNowDoing(),
    finish,
    writes = 0;
  const gate = new Promise(resolve => {
    finish = resolve;
  });
  window.journal.nowDoing = {
    read: async () => structuredClone(saved),
    change: async action => {
      writes++;
      await gate;
      saved = changeNowDoing(saved, action, () => String(writes));
      return structuredClone(saved);
    },
  };
  try {
    await h.mount();
    await h.input(h.label('现在正在做什么'), '继续准备');
    await h.click(h.button('添加', h.query('.now-doing')));
    await h.click(h.label('任务'));
    await h.click(h.label('今日'));
    assert.ok(h.label('现在正在做什么').readOnly || h.label('现在正在做什么').disabled);
    await h.action(() => finish());
    assert.equal(writes, 1);
    assert.equal(h.query('.now-doing-title').textContent, '继续准备');
    await h.input(h.label('现在正在做什么'), '下一个草稿');
    await h.click(h.label('任务'));
    await h.click(h.label('今日'));
    assert.equal(h.label('现在正在做什么').value, '下一个草稿');
  } finally {
    finish();
    await h.close();
  }
});

const buttons = (root = document) => [...root.querySelectorAll('button')];
const trashButton = () =>
  buttons().find(button => button.textContent.trim().startsWith('已删除投入'));
const effort = (h, taskId, start, end) =>
  h.service.execute({
    type: 'calendar.save',
    payload: { mode: 'effort', taskId, start: `2026-10-19T${start}`, end: `2026-10-19T${end}` },
  });

test('Today has one inline capture entry while Ctrl+N, manual effort and the timeline remain available', async () => {
  const h = await appDom();
  try {
    await h.mount();
    assert.equal(
      buttons(h.query('.today-page .page-header')).some(
        button => button.textContent === '新增事项',
      ),
      false,
    );
    const capture = h.label('快速添加事项名称');
    await h.input(capture, '直接记录的事项');
    await h.key(capture, 'Enter');
    assert.ok(h.service.snapshot().state.tasks.some(task => task.title === '直接记录的事项'));
    assert.equal(capture.value, '');
    await h.key(document.body, 'n', { ctrlKey: true });
    assert.ok(h.query('dialog'));
    await h.click(h.label('关闭', h.query('dialog')));
    await h.click(h.button('补记时间'));
    assert.ok(h.query('dialog'));
    await h.click(h.button('取消', h.query('dialog')));
    assert.ok(h.query('.today-history'));
    assert.equal(h.service.snapshot().state.sessions.length, 0);
  } finally {
    await h.close();
  }
});

test('Today keeps the manual working list and single first choice separate from the journal', async () => {
  const h = await appDom();
  try {
    const taskId = h.add('原有任务');
    await h.command({ type: 'focus.start', payload: { taskId, skipEstimate: true } });
    const state = h.service.snapshot().state;
    const storeFile = path.join(
      mkdtempSync(path.resolve('qa-evidence/now-doing-')),
      'now-doing.json',
    );
    window.journal.nowDoing = {
      read: async () => new NowDoingStore(storeFile).read(),
      change: async action => new NowDoingStore(storeFile).change(action),
    };
    await h.mount();
    const panel = () => h.query('.now-doing');
    const input = h.label('现在正在做什么', panel());
    await h.input(input, '看通知 #标签 明天提醒');
    const composingEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    await h.action(() => input.dispatchEvent(composingEnter));
    assert.ok(composingEnter.defaultPrevented);
    assert.equal(panel().querySelector('li'), null);
    await h.click(h.button('添加', panel()));
    await h.input(input, '写当前方案');
    await h.click(h.button('添加', panel()));
    await h.click(h.label('先做 写当前方案', panel()));
    assert.equal(panel().querySelector('li .now-doing-title').textContent, '写当前方案');
    assert.equal(
      h.label('先做 看通知 #标签 明天提醒', panel()).getAttribute('aria-pressed'),
      'false',
    );
    await h.click(h.label('任务'));
    await h.click(h.label('今日'));
    assert.equal(h.label('先做 写当前方案', panel()).getAttribute('aria-pressed'), 'true');
    await h.click(h.button('写当前方案', panel()));
    await h.input(h.label('修改正在做的记录', panel()), '继续写方案');
    await h.click(h.button('保存', panel()));
    assert.equal(h.label('先做 继续写方案', panel()).getAttribute('aria-pressed'), 'true');
    await h.click(h.label('前一天'));
    assert.equal(document.querySelector('.now-doing'), null);
    await h.click(h.label('后一天'));
    await h.click(h.label('移出 继续写方案', panel()));
    assert.equal(panel().querySelectorAll('li').length, 1);
    assert.deepEqual(
      JSON.parse(readFileSync(storeFile, 'utf8')),
      new NowDoingStore(storeFile).read(),
    );
    assert.equal(new NowDoingStore(storeFile).read().firstId, null);
    assert.deepEqual(h.service.snapshot().state, state);
  } finally {
    await h.close();
  }
});

test('Today prioritizes running, paused and unassigned timers, preserving an independent checklist across transitions', async () => {
  const h = await appDom();
  try {
    const a = h.add('第一项任务'),
      b = h.add('另一项任务');
    await h.mount();
    const panel = h.query('.now-doing'),
      execution = () => h.query('.today-now');
    const before = (a, b) =>
      !!(a.compareDocumentPosition(b) & window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.equal(h.query('h2', panel).textContent, '手头在做');
    assert.ok(before(execution(), panel), '空白日先给可继续任务，空的手头输入框在后');
    assert.ok(execution().matches('.today-next'));
    assert.ok(h.query('header .today-capture textarea'));
    const input = h.label('现在正在做什么', panel);
    await h.input(input, '手头的等待');
    await h.click(h.button('添加', panel));
    await h.click(h.label('先做 手头的等待', panel));
    assert.equal(document.querySelector('.today-next'), null, '有手头条目就不展示推荐');
    await h.click(h.button('看看其他可继续的任务'));
    assert.ok(before(panel, execution()));
    await h.click(h.button('收起其他任务'));
    assert.equal(document.querySelector('.today-next'), null);
    await h.input(input, '尚未提交的手记');
    const timer = (type, taskId) => h.command({ type, payload: { taskId, skipEstimate: true } });
    await timer('focus.start', a);
    assert.ok(before(execution(), panel));
    assert.equal(h.query('.today-page header').nextElementSibling.firstElementChild, execution());
    await timer('focus.pause', a);
    assert.match(execution().querySelector('h2').textContent, /暂停/);
    await timer('focus.start', b);
    assert.match(h.query('.today-timer').textContent, /另一项任务/);
    assert.equal(execution().querySelectorAll('.today-timer').length, 1);
    assert.match(h.query('.secondary-session', execution()).textContent, /第一项任务.*已暂停/);
    assert.ok(h.label('恢复 第一项任务', execution()));
    await timer('focus.stop', a);
    await timer('focus.stop', b);
    assert.equal(document.querySelector('.today-now'), null);
    assert.equal(h.query('.now-doing'), panel);
    assert.equal(input.value, '尚未提交的手记');
    assert.equal(h.label('先做 手头的等待', panel).getAttribute('aria-pressed'), 'true');
    await h.command({ type: 'focus.start-unassigned' });
    assert.ok(before(execution(), panel));
    assert.ok(h.query('.today-timer .unassigned-timer'));
    assert.equal(input.value, '尚未提交的手记');
    assert.ok(!h.service.snapshot().state.tasks.some(t => t.title === '手头的等待'));
  } finally {
    await h.close();
  }
});

test('deleted effort is discoverable on Today and Calendar only when recovery is possible', async () => {
  const h = await appDom();
  try {
    const id = h.add('保留投入恢复能力');
    effort(h, id, '09:00', '09:30');
    const session = h.service.snapshot().state.sessions[0];
    await h.mount();
    assert.equal(trashButton(), undefined);
    await h.click(h.label('日历'));
    assert.equal(trashButton(), undefined);
    await h.command({ type: 'session.delete', payload: { id: session.id } });
    assert.equal(trashButton().textContent.trim(), '已删除投入 (1)');
    await h.click(h.label('今日'));
    await h.click(trashButton());
    await h.click(h.button('恢复'));
    assert.equal(h.service.snapshot().state.sessions[0].id, session.id);
    assert.equal(h.service.snapshot().state.sessions[0].durationMs, session.durationMs);
    await h.click(h.button('关闭', h.query('dialog')));
    assert.equal(trashButton(), undefined);
    await h.click(h.label('日历'));
    assert.equal(trashButton(), undefined);
    assert.ok(h.query(`[data-session-id="${session.id}"]`));
  } finally {
    await h.close();
  }
});

test('Today shows the complete group and task parent path on suggestions and timers', async () => {
  const h = await appDom();
  try {
    const group = h.service
      .execute({
        type: 'outline.create',
        payload: { title: '产品设计', kind: 'group', parentId: null },
      })
      .state.tasks.at(-1).id;
    const parent = h.add('交互优化', group),
      id = h.add('完善任务导航', parent);
    await h.mount();
    const path = h.query('.today-next .project-crumb');
    assert.equal(path.title, '产品设计 / 交互优化');
    assert.equal(path.textContent, '产品设计 / 交互优化 /');
    await h.command({ type: 'focus.start', payload: { taskId: id, skipEstimate: true } });
    assert.equal(h.query('.today-timer .project-crumb').title, '产品设计 / 交互优化');
  } finally {
    await h.close();
  }
});

test('Today omits identical time totals but keeps distinct overlap and untimed totals explained', async () => {
  const h = await appDom();
  try {
    const first = h.add('第一件工作'),
      second = h.add('并行工作');
    effort(h, first, '09:00', '09:30');
    await h.mount();
    assert.match(h.query('.today-progress-stats').textContent, /总时长 30 分钟/);
    assert.doesNotMatch(h.query('.today-progress-stats').textContent, /实际占用/);
    await h.command({
      type: 'calendar.save',
      payload: {
        mode: 'effort',
        taskId: second,
        start: '2026-10-19T09:15',
        end: '2026-10-19T09:45',
      },
    });
    let stats = h.query('.today-progress-stats');
    assert.match(stats.textContent, /总时长 1 小时/);
    assert.match(stats.textContent, /实际占用 45 分钟/);
    assert.match(
      [...stats.querySelectorAll('[title]')].find(el => el.textContent.includes('总时长')).title,
      /包含并行记录/,
    );
    const overlap = h.service.snapshot().state.sessions.find(session => session.taskId === second);
    await h.command({ type: 'session.delete', payload: { id: overlap.id } });
    assert.doesNotMatch(h.query('.today-progress-stats').textContent, /实际占用/);
    await h.command({
      type: 'session.manual',
      payload: { taskId: second, date: '2026-10-19', minutes: 20 },
    });
    stats = h.query('.today-progress-stats');
    assert.match(stats.textContent, /总时长 50 分钟/);
    assert.match(stats.textContent, /实际占用 30 分钟/);
    assert.match(
      [...stats.querySelectorAll('[title]')].find(el => el.textContent.includes('实际占用')).title,
      /合并重叠时段.*不包含未指定时间/,
    );
  } finally {
    await h.close();
  }
});

test('Calendar keeps its legend and Now visible while operation instructions are available on demand', async () => {
  const h = await appDom();
  try {
    await h.mount();
    await h.click(h.label('日历'));
    assert.equal(h.query('.calendar-page .page-header').querySelector('.eyebrow'), null);
    assert.equal(h.query('#workspace-sidebar').querySelector('.context-help'), null);
    const guide = h.query('.calendar-guide details');
    assert.equal(guide.open, false);
    const legend = h.label('日历图例');
    assert.match(legend.textContent, /实色.*实际投入.*虚线.*提醒.*○.*事件/);
    assert.equal(guide.contains(legend), false);
    await h.click(h.query('summary', guide));
    assert.equal(guide.open, true);
    for (const action of ['拖选', '右键', 'Enter', '双击'])
      assert.ok(guide.textContent.includes(action));
    assert.match(guide.textContent, /短记录与提醒/);
    await h.click(h.query('summary', guide));
    assert.equal(guide.open, false);
    await h.input(h.label('查看日期'), '2026-10-18');
    await h.click(h.label('定位当前时刻'));
    assert.equal(h.label('查看日期').value, '2026-10-19');
    await h.key(h.query('.day-column'), 'Enter');
    assert.equal(h.query('dialog').getAttribute('aria-label'), '安排这段时间');
    await h.click(h.button('取消'));
    assert.equal(h.service.snapshot().state.sessions.length, 0);
  } finally {
    await h.close();
  }
});

test('insignificant wall-clock and monotonic drift does not create identical displayed totals', async () => {
  const h = await appDom();
  try {
    const id = h.add('钟表精度差异');
    h.service.execute({ type: 'focus.start', payload: { taskId: id, skipEstimate: true } });
    h.clock.advance(60000);
    h.clock.mono += 2;
    h.service.execute({ type: 'focus.stop', payload: { taskId: id } });
    await h.mount();
    assert.match(h.query('.today-progress-stats').textContent, /总时长 1 分钟/);
    assert.doesNotMatch(h.query('.today-progress-stats').textContent, /实际占用/);
  } finally {
    await h.close();
  }
});

test('hand list drafts and undo follow the workspace and never rewind unrelated edits', async () => {
  const h = await appDom();
  try {
    await h.mount();
    const panel = () => h.query('.now-doing'),
      add = async text => {
        await h.input(h.label('现在正在做什么'), text);
        await h.click(h.button('添加', panel()));
      };
    await add('第一条');
    await add('稍后处理');
    await h.click(h.label('先做 第一条'));
    await h.input(h.label('现在正在做什么'), '未提交的新条目');
    await h.click(h.button('稍后处理', panel()));
    await h.input(h.label('修改正在做的记录'), '继续中的草稿');
    await h.click(h.label('日历'));
    await h.click(h.label('今日'));
    assert.equal(h.label('现在正在做什么').value, '未提交的新条目');
    assert.equal(h.label('修改正在做的记录').value, '继续中的草稿');
    await h.click(h.button('保存', panel()));
    await h.click(h.label('移出 第一条'));
    await h.click(h.label('先做 继续中的草稿'));
    await add('后来添加');
    await h.click(h.label('任务'));
    await h.click(h.label('今日'));
    await h.click(h.button('撤销移出', panel()));
    const titles = () => [...panel().querySelectorAll('.now-doing-title')].map(n => n.textContent);
    assert.deepEqual(titles(), ['继续中的草稿', '第一条', '后来添加']);
    assert.equal(h.label('先做 继续中的草稿').getAttribute('aria-pressed'), 'true');
    await h.click(h.label('移出 后来添加'));
    await h.click(h.label('移出 继续中的草稿'));
    await h.click(h.button('撤销移出', panel()));
    await h.click(h.button('撤销移出', panel()));
    assert.deepEqual(titles(), ['继续中的草稿', '第一条', '后来添加']);
    assert.equal(panel().querySelector('.hand-undo'), null);
    assert.equal(
      h.service.snapshot().state.tasks.some(t => t.title === '后来添加'),
      false,
    );
  } finally {
    await h.close();
  }
});

test('a future reminder is never recorded as a note created in today’s timeline', async () => {
  const h = await appDom();
  try {
    await h.mount();
    await h.command({
      type: 'outline.create',
      payload: { kind: 'note', title: '今日的笔记', parentId: 'inbox' },
    });
    await h.command({
      type: 'reminder.create',
      payload: { title: '次日的提醒', parentId: 'inbox', at: '2026-10-20T14:00', rule: null },
    });
    assert.match(h.label('今日时间线').textContent, /今日的笔记/);
    assert.doesNotMatch(h.label('今日时间线').textContent, /次日的提醒/);
    await h.click(h.label('提醒'));
    assert.match(h.query('.reminders-page').textContent, /次日的提醒/);
  } finally {
    await h.close();
  }
});
