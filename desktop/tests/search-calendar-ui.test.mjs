import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';

test('title hits lead inherited path matches, and the search keyboard route keeps focus and the original query', async () => {
  const h = await appDom();
  try {
    const parent = h.add('备考资料', null);
    for (let n = 1; n <= 60; n++) h.add('章节 ' + n, parent);
    const id = h.add('备考', null);
    await h.mount();
    const field = h.label('搜索全部内容');
    await h.action(() => field.focus());
    await h.input(field, '  备考  ');
    const first = h.query('.search-page .task-link');
    assert.equal(first.textContent, '备考');
    for (const extra of [
      { isComposing: true },
      { keyCode: 229 },
      { shiftKey: true },
      { altKey: true },
    ]) {
      await h.key(field, 'ArrowDown', extra);
      assert.equal(document.activeElement, field);
    }
    await h.key(field, 'ArrowDown');
    assert.equal(document.activeElement, first);
    await h.key(first, 'ArrowDown');
    assert.equal(document.activeElement.textContent, '备考资料');
    await h.key(document.activeElement, 'ArrowUp');
    assert.equal(document.activeElement, first);
    await h.key(first, 'ArrowUp');
    assert.equal(document.activeElement, field);
    await h.key(field, 'ArrowDown');
    for (const extra of [{ isComposing: true }, { repeat: true }, { keyCode: 229 }]) {
      await h.key(first, 'Enter', { ctrlKey: true, ...extra });
      assert.equal(h.service.snapshot().timer, null);
    }
    await h.key(first, 'Enter', { ctrlKey: true });
    assert.equal(h.service.snapshot().timer?.taskId, id);
    assert.equal(document.activeElement, first);
    assert.equal(field.value, '  备考  ');
    assert.equal(document.querySelector('.external-detail-drawer:not([hidden])'), null);
    await h.key(first, 'Escape');
    assert.equal(field.value, '');
  } finally {
    await h.close();
  }
});

test('global results switch, pause and resume the same sessions without exposing actions on unavailable rows', async () => {
  const h = await appDom();
  try {
    const group = h.service
      .execute({
        type: 'outline.create',
        payload: { kind: 'group', title: '样本分组', parentId: null },
      })
      .state.tasks.at(-1).id;
    const a = h.add('样本甲', group),
      b = h.add('样本乙', group),
      done = h.add('样本完成', group),
      paused = h.add('样本暂缓', group);
    const child = h.add('样本子项', paused),
      note = h.add('- 样本说明', group),
      gone = h.add('样本移除', group);
    h.service.execute({ type: 'task.status', payload: { id: done, status: 'done' } });
    h.service.execute({ type: 'item.change', payload: { id: paused, action: 'pause' } });
    h.service.execute({ type: 'item.change', payload: { id: gone, action: 'delete' } });
    await h.mount();
    const field = h.label('搜索全部内容');
    await h.input(field, '   ');
    assert.equal(document.querySelectorAll('[data-search-item]').length, 0);
    await h.input(field, '样本');
    await h.click(h.query('.search-page input[type=checkbox]'));
    const row = id => h.query('[data-search-item="' + id + '"]');
    for (const id of [group, done, paused, child, note, gone])
      assert.equal(row(id).querySelector('.search-timer'), null);
    const act = async (id, name) => h.click(h.label(name, row(id)));
    await act(a, '开始 样本甲');
    const first = h.service.snapshot().timer.sessionId;
    h.clock.advance(65000);
    await act(b, '切换到 样本乙');
    assert.equal(h.service.snapshot().timers.find(t => t.sessionId === first).paused, true);
    assert.equal(h.service.snapshot().timers.filter(t => !t.paused).length, 1);
    await act(b, '暂停 样本乙');
    await act(a, '恢复 样本甲');
    assert.equal(h.service.snapshot().timers.find(t => !t.paused).sessionId, first);
    assert.equal(h.service.snapshot().timers.length, 2);
    assert.equal(field.value, '样本');
    assert.equal(document.querySelector('dialog[open]'), null);
  } finally {
    await h.close();
  }
});

test('grouped search hits keep their full path and Escape returns through one layer at a time', async () => {
  const h = await appDom();
  try {
    const create = (kind, title, parentId = null) =>
      h.service
        .execute({ type: 'outline.create', payload: { kind, title, parentId } })
        .state.tasks.at(-1).id;
    const group = create('group', '调研'),
      parent = create('task', '访谈', group),
      child = create('task', '梳理问题', parent);
    create('note', '梳理提纲', group);
    await h.mount();
    await h.click(h.label('设置'));
    const search = h.label('搜索全部内容');
    await h.input(search, '  梳理  ');
    assert.equal(h.label('设置').hasAttribute('aria-current'), false);
    const result = h.query(`[data-search-item="${child}"]`);
    assert.match(result.textContent, /调研 \/ 访谈/);
    assert.match(
      h.query('.search-page [data-symbol=note]').parentElement.textContent,
      /调研 · 笔记/,
    );
    const open = h.query('.task-link', result);
    open.focus();
    await h.click(open);
    const back = h.query('.external-detail-drawer:not([hidden]) .related-return button');
    assert.equal(document.activeElement, back);
    await h.key(back, 'Escape', { isComposing: true });
    assert.ok(!back.closest('[hidden]'));
    await h.key(back, 'Escape');
    assert.equal(document.activeElement, open);
    assert.equal(search.value, '  梳理  ');
    await h.key(open, 'Escape');
    assert.equal(search.value, '');
    assert.equal(h.label('设置').getAttribute('aria-current'), 'page');
    await h.input(search, '梳理问题');
    await h.click(h.query('.search-page .task-link'));
    const preview = h.query('.external-detail-drawer:not([hidden])');
    assert.doesNotMatch(preview.textContent, /聚焦此分支/);
    await h.click(h.button('访谈', h.query('.node-breadcrumb', preview)));
    await h.click(h.button('前往所在位置', preview));
    assert.equal(h.query(`[data-outline-id="${parent}"]`).getAttribute('aria-selected'), 'true');
    assert.equal(document.querySelector('.external-detail-drawer:not([hidden])'), null);
  } finally {
    await h.close();
  }
});

test('reminder time is a real edit shortcut and the saved state matches the note editor', async () => {
  const h = await appDom();
  try {
    const id = h.add('发送提纲');
    h.service.execute({
      type: 'reminder.convert',
      payload: { id, at: new Date('2026-12-19T10:00').toISOString(), rule: null },
    });
    await h.mount();
    await h.click(h.label('提醒'));
    const form = h.label('编辑独立提醒'),
      save = h.button('保存提醒', form),
      title = h.label('提醒名称', form);
    assert.equal(save.disabled, true);
    assert.equal(h.query('.content-save-bar small', form).textContent, '已保存');
    await h.click(h.label('修改 发送提纲 的提醒时间'));
    assert.equal(document.activeElement, h.label('提醒时间', form));
    await h.input(title, '确认提纲');
    assert.equal(save.disabled, false);
    assert.match(h.query('.content-save-bar small', form).textContent, /Ctrl\+Enter/);
    for (const extra of [
      { isComposing: true },
      { repeat: true },
      { shiftKey: true },
      { altKey: true },
    ]) {
      await h.key(title, 'Enter', { ctrlKey: true, ...extra });
      assert.equal(h.get(id).title, '发送提纲');
    }
    await h.key(title, 'Enter', { ctrlKey: true });
    assert.equal(h.get(id).title, '确认提纲');
    assert.equal(save.disabled, true);
    await h.input(title, ' ');
    await h.key(title, 'Enter', { ctrlKey: true });
    assert.equal(h.get(id).title, '确认提纲');
    await h.input(title, '确认提纲');
    assert.equal(save.disabled, true);
    await h.click(h.button('查看来源'));
    await h.action(() => window.dispatchEvent(new Event('journal:new-item')));
    const fresh = h.label('新增独立提醒'),
      field = h.label('提醒名称', fresh);
    assert.equal(document.activeElement, field);
    await h.input(field, '未保存草稿');
    await h.key(field, 'Escape');
    assert.equal(document.activeElement, h.button('新增提醒'));
    await h.click(h.button('新增提醒'));
    assert.equal(h.label('提醒名称', h.label('新增独立提醒')).value, '未保存草稿');
  } finally {
    await h.close();
  }
});

test('calendar selection and navigation expose the actual period, untimed effort survives view changes', async () => {
  const h = await appDom();
  try {
    const taskId = h.add('整理记录');
    h.service.execute({
      type: 'session.manual',
      payload: { taskId, date: '2026-10-19', minutes: 26 },
    });
    await h.mount();
    await h.click(h.label('日历'));
    const active = () => h.query('[aria-label="日历视图"] [aria-current=page]').textContent;
    assert.equal(active(), '周视图');
    assert.ok(h.label('下一周'));
    assert.match(h.query('.calendar-head').textContent, /26 分钟/);
    await h.click(h.query('.calendar-head [aria-current=date]'));
    assert.equal(active(), '日视图');
    assert.ok(h.label('后一天'));
    await h.click(h.query('.calendar-head [aria-current=date]'));
    assert.equal(active(), '周视图');
    await h.click(h.button('月视图'));
    assert.equal(active(), '月视图');
    const day = h.label('查看 2026-10-19 的投入');
    assert.match(day.parentElement.textContent, /26 分钟/);
    await h.click(day);
    assert.equal(active(), '日视图');
    assert.match(h.query('.untimed').textContent, /26 分钟/);
  } finally {
    await h.close();
  }
});

test('global search provides bounded results, explicit hidden content and resets the result batch on a new query', async () => {
  const h = await appDom();
  try {
    for (let i = 0; i < 65; i++) h.add(`搜索样例 ${i}`);
    const gone = h.add('搜索样例 已删除');
    h.service.execute({ type: 'item.change', payload: { id: gone, action: 'delete' } });
    await h.mount();
    await h.input(h.label('搜索全部内容'), '搜索样例');
    assert.equal(document.querySelectorAll('.search-page .project-task').length, 60);
    assert.match(h.query('.search-page [role="status"]').textContent, /60 \/ 65/);
    await h.click(h.button('显示更多（还有 5 条）'));
    assert.equal(document.querySelectorAll('.search-page .project-task').length, 65);
    await h.click(h.query('.search-page input[type=checkbox]'));
    assert.equal(document.querySelectorAll('.search-page .project-task').length, 60);
    await h.click(h.button('显示更多（还有 6 条）'));
    assert.equal(document.querySelectorAll('.search-page .project-task').length, 66);
    assert.ok(
      [...document.querySelectorAll('.search-page .task-link')].some(
        e => e.textContent === '搜索样例 已删除',
      ),
    );
    await h.input(h.label('搜索全部内容'), '搜索样例 1');
    assert.equal(document.querySelectorAll('.search-page .project-task').length, 11);
  } finally {
    await h.close();
  }
});

test('calendar overlays live timing without losing completed effort, then moves the stopped record into history exactly once', async () => {
  const h = await appDom();
  try {
    const id = h.add('正在推进'),
      past = h.add('已记录工作');
    h.service.execute({
      type: 'calendar.save',
      payload: { mode: 'effort', taskId: past, start: '2026-10-19T09:00', end: '2026-10-19T09:30' },
    });
    const session = h.service.execute({ type: 'focus.start', payload: { taskId: id } }).timer
      .sessionId;
    h.clock.advance(60000);
    window.journal.clock = async () => h.service.clockSnapshot();
    await h.mount();
    await h.click(h.label('日历'));
    const row = () => h.query(`.calendar-event[data-session-id="${session}"]`),
      before = parseFloat(row().style.height);
    assert.match(h.query('.calendar-head').textContent, /31 分钟/);
    const historicalStart = h.service.snapshot().state.sessions.find(s => s.taskId === past)
        .segments[0].start,
      parse = Date.parse;
    let historyParses = 0;
    Date.parse = value => {
      if (value === historicalStart) historyParses++;
      return parse(value);
    };
    try {
      h.clock.advance(120000);
      await h.action(() => new Promise(r => setTimeout(r, 1200)));
    } finally {
      Date.parse = parse;
    }
    assert.equal(historyParses, 0, 'clock-only updates must not reparse ended history');
    assert.ok(parseFloat(row().style.height) > before);
    assert.match(h.query('.calendar-head').textContent, /33 分钟/);
    await h.command({ type: 'focus.stop', payload: { sessionId: session } });
    assert.equal(
      document.querySelectorAll(`.calendar-event[data-session-id="${session}"]`).length,
      1,
    );
    assert.match(h.query('.calendar-head').textContent, /33 分钟/);
    await h.click(h.button('月'));
    const cell = h.query('[aria-label="2026-10-19，双击添加提醒"]');
    assert.match(cell.textContent, /33 分钟/);
    await h.click(h.label('显示实际投入'));
    assert.equal(cell.querySelector('strong'), null);
  } finally {
    await h.close();
  }
});
