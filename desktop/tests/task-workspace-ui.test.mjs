import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';
import { emptyFilter } from '../core/filters.ts';

test('saved task views precede secondary views and a long group tree', async () => {
  const h = await appDom(),
    { add, service, mount, click, label, query, button } = h;
  try {
    const weekly = add('本周安排', null),
      other = add('随手记录', null);
    service.execute({
      type: 'view.save',
      payload: { name: '本周任务', filter: { ...emptyFilter(), query: '本周' } },
    });
    for (let i = 0; i < 32; i++)
      service.execute({
        type: 'outline.create',
        payload: { title: `分组 ${i}`, kind: 'group', parentId: null },
      });
    await mount();
    await click(label('任务'));
    const views = label('事项视图'),
      groups = query('.shared-content-groups');
    assert.ok(views.compareDocumentPosition(groups) & window.Node.DOCUMENT_POSITION_FOLLOWING);
    const visibleViews = () =>
      [...views.querySelectorAll('button:not([hidden]) span')].map(span => span.textContent);
    assert.deepEqual(visibleViews(), ['全部任务', '可执行', '本周任务']);
    const more = label('更多视图');
    assert.equal(more.getAttribute('aria-expanded'), 'false');
    await click(more);
    assert.deepEqual(visibleViews(), [
      '全部任务',
      '可执行',
      '本周任务',
      '未定开始',
      '已完成',
      '已交接',
      '待他人跟进',
      '回收站',
    ]);
    await click(button('已交接', views));
    await click(more);
    assert.deepEqual(visibleViews(), ['全部任务', '可执行', '本周任务', '已交接']);
    await click(button('可执行', views));
    assert.equal(button('可执行', views).getAttribute('aria-pressed'), 'true');
    assert.equal(button('已交接', views).hidden, true);
    await click(button('本周任务', views));
    assert.equal(button('本周任务', views).getAttribute('aria-pressed'), 'true');
    assert.ok(query(`[data-outline-id="${weekly}"]`));
    assert.equal(document.querySelector(`[data-outline-id="${other}"]`), null);
  } finally {
    await h.close();
  }
});

test('view choices persist, shortcut help is available outside tasks and a draft survives toggling views', async () => {
  const h = await appDom();
  try {
    h.add('打样', null);
    await h.mount();
    const tools = h.query('.sidebar-bottom');
    await h.click(h.label('快捷键', tools));
    assert.ok(h.query('dialog[open]'));
    await h.key(h.query('dialog[open]'), 'Escape');
    await h.click(h.label('任务'));
    await h.click(h.label('新增子事项 打样'));
    await h.input(h.label('新事项名称'), '先记一句');
    await h.click(h.label('更多视图'));
    assert.equal(h.label('新事项名称').value, '先记一句');
    await h.click(h.label('笔记'));
    await h.click(h.label('任务'));
    assert.equal(h.label('更多视图').getAttribute('aria-expanded'), 'true');
    assert.equal(h.label('新事项名称').value, '先记一句');
    await h.click(h.label('更多视图'));
    assert.ok(h.button('回收站', h.label('事项视图')).hidden);
  } finally {
    await h.close();
  }
});

test('a long group list can find a collapsed nested group by its full path', async () => {
  const h = await appDom();
  const group = (title, parentId = null) =>
    h.service
      .execute({ type: 'outline.create', payload: { title, kind: 'group', parentId } })
      .state.tasks.at(-1).id;
  try {
    for (let i = 0; i < 10; i++) group(`可见分组 ${i}`);
    const engineering = group('研发'),
      operations = group('运营');
    const parent = group('本年度重点工作', engineering),
      target = group('排期', parent);
    group('排期', operations);
    const task = h.add('组内验收任务', target);
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(h.label('折叠分组 研发'));
    const navigation = h.label('共享分组'),
      list = h.query('.shared-group-list', navigation);
    assert.equal(list.contains(h.button('全部分组', navigation)), false);
    assert.equal(list.querySelector(`[data-content-group="${target}"]`), null);

    await h.click(h.label('查找分组'));
    const search = h.label('搜索分组');
    assert.ok(document.activeElement === search);
    await h.input(search, '排期');
    const results = h.label('分组搜索结果');
    assert.equal(results.querySelectorAll('button').length, 2);
    assert.match(results.textContent, /研发 \/ 本年度重点工作/);
    assert.match(results.textContent, /运营/);
    await h.input(search, '不存在的分组');
    assert.equal(results.querySelector('[role="status"]').textContent, '没有匹配的分组');
    await h.input(search, '研发 / 排期');
    await h.key(search, 'ArrowDown');
    assert.ok(document.activeElement === results.querySelector('button'));
    await h.action(() => search.focus());
    await h.key(search, 'Enter', { isComposing: true });
    assert.ok(document.querySelector('dialog[aria-label="查找分组"][open]'));
    await h.key(search, 'Enter');
    assert.equal(document.querySelector('dialog[aria-label="查找分组"]'), null);
    assert.equal(h.query('.view-scope-title').title, '研发 / 本年度重点工作 / 排期');
    assert.equal(
      h.query(`[data-content-group="${target}"] button:last-child`).getAttribute('aria-pressed'),
      'true',
    );
    assert.ok(h.query(`[data-outline-id="${task}"]`));
    await h.click(h.label('笔记'));
    assert.equal(
      h.query(`[data-content-group="${target}"] button:last-child`).getAttribute('aria-pressed'),
      'true',
    );
    await h.click(h.button('全部分组', h.label('共享分组')));
    assert.equal(h.button('全部分组', h.label('共享分组')).getAttribute('aria-pressed'), 'true');
  } finally {
    await h.close();
  }
});

test('collapsing shared groups preserves scope, expanded branches and group drafts across modules', async () => {
  const h = await appDom(),
    { add, service, mount, click, input, label, query, button, action } = h;
  const group = (title, parentId = null) =>
    service
      .execute({ type: 'outline.create', payload: { title, kind: 'group', parentId } })
      .state.tasks.at(-1).id;
  const branch = group('保留折叠分支'),
    child = group('隐藏子分组', branch),
    parent = group('工作分组'),
    scope = group('当前分组', parent);
  const inside = add('组内待办', scope),
    outside = add('外部待办', null);
  const groups = () => label('共享分组'),
    groupRow = id => document.querySelector(`[data-content-group="${id}"]`);
  try {
    await mount();
    await click(label('任务'));
    await click(label('折叠分组 保留折叠分支', groups()));
    await click(button('当前分组', groups()));
    await click(label('折叠分组列表'));
    assert.equal(label('展开分组列表').getAttribute('aria-expanded'), 'false');
    assert.equal(groups().closest('.shared-group-body').hidden, true);
    assert.match(query('.group-scope-summary').textContent, /工作分组 \/ 当前分组/);
    assert.ok(query(`[data-outline-id="${inside}"]`));
    assert.equal(document.querySelector(`[data-outline-id="${outside}"]`), null);
    for (const page of ['笔记', '提醒']) {
      await click(label(page));
      assert.equal(groups().closest('.shared-group-body').hidden, true);
      assert.match(query('.group-scope-summary').textContent, /工作分组 \/ 当前分组/);
    }
    await click(button('全部分组', query('.group-scope-summary')));
    await click(label('任务'));
    assert.ok(query(`[data-outline-id="${outside}"]`));
    assert.equal(query('.shared-group-body').hidden, true);
    await click(label('新增分组'));
    assert.equal(label('折叠分组列表').getAttribute('aria-expanded'), 'true');
    assert.equal(groupRow(child), null);
    assert.equal(label('展开分组 保留折叠分支', groups()).getAttribute('aria-expanded'), 'false');
    assert.equal(label('折叠分组 工作分组', groups()).getAttribute('aria-expanded'), 'true');
    assert.equal(document.activeElement, label('新分组名称'));
    await input(label('新分组名称'), '保留的新分组');
    const composingEnter = new KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    await action(() => label('新分组名称').dispatchEvent(composingEnter));
    assert.equal(composingEnter.defaultPrevented, true);
    assert.equal(
      service.snapshot().state.tasks.some(task => task.title === '保留的新分组'),
      false,
    );
    await click(label('折叠分组列表'));
    await click(label('笔记'));
    assert.equal(query('.shared-group-body').hidden, true);
    await click(label('新增分组'));
    assert.equal(label('新分组名称').value, '保留的新分组');
    await click(button('保存', query('form[aria-label="新增分组"]')));
    const created = service.snapshot().state.tasks.find(task => task.title === '保留的新分组');
    assert.equal(created.itemType, 'group');
    assert.equal(created.parentId, null);
    assert.equal(button('保留的新分组', groups()).getAttribute('aria-pressed'), 'true');
  } finally {
    await h.close();
  }
});

test('task workspace projects legacy mixed branches and previews related notes without losing work', async () => {
  const h = await appDom(),
    { add, get, service, mount, click, key, input, label, query, button, action } = h;
  const typed = (title, parent, extra = {}) => {
    const id = service
      .execute({
        type: 'outline.create',
        payload: { title, parentId: parent, kind: extra.itemType ?? 'task' },
      })
      .state.tasks.at(-1).id;
    if (extra.description)
      service.execute({
        type: 'outline.patch',
        payload: { id, field: 'description', value: extra.description },
      });
    return id;
  };
  const group = typed('MDE', null, { itemType: 'group' }),
    other = typed('Other', null, { itemType: 'group' }),
    task = add('执行任务', group),
    note = typed('相关资料', task, { itemType: 'note', description: '保留笔记内容' }),
    deepNote = typed('旧信息父级', group, { itemType: 'note' }),
    deepEvent = typed('旧事件父级', deepNote, {
      itemType: 'event',
      eventAt: '2026-10-20T10:00:00.000Z',
    }),
    deepTask = add('跨类型深层任务', deepEvent),
    otherTask = add('另一范围任务', other);
  const reminder = add('独立纯提醒', group);
  service.execute({
    type: 'reminder.convert',
    payload: { id: reminder, rule: null, at: '2026-10-20T10:00:00.000Z' },
  });
  const row = id => query(`[data-outline-id="${id}"]`),
    groups = () => query('[aria-label="共享分组"]');
  try {
    await mount();
    await click(label('任务'));
    assert.ok(row(deepTask));
    for (const id of [note, deepNote, deepEvent])
      assert.equal(document.querySelector(`[data-outline-id="${id}"]`), null);
    assert.match(row(deepTask).textContent, /MDE.*旧信息父级.*旧事件父级.*跨类型深层任务/);
    assert.equal(get(deepTask).parentId, deepEvent);
    await click(row(deepTask));
    await key(row(deepTask), 'ArrowLeft');
    assert.equal(row(group).getAttribute('aria-selected'), 'true');
    assert.equal(get(deepTask).parentId, deepEvent);
    await click(button('MDE', groups()));
    assert.equal(document.querySelector(`[data-outline-id="${otherTask}"]`), null);
    assert.match(query('.tree-page-header').textContent, /MDE/);
    await click(row(task));
    await click(label('开始执行任务'));
    const timerId = service.snapshot().timers.find(t => t.taskId === task).sessionId;
    const scroll = query('.outline-scroll');
    await action(() => {
      scroll.scrollTop = 135;
      scroll.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    await click(query('.inspector-related .related-content-link'));
    assert.ok(query('[aria-label="关联内容详情"]'));
    assert.equal(label('笔记正文').value, '保留笔记内容');
    assert.equal(scroll.scrollTop, 135);
    assert.equal(service.snapshot().timers.find(t => t.taskId === task).sessionId, timerId);
    await click(button('← 返回原内容', query('[aria-label="关联内容详情"]')));
    assert.equal(document.querySelector('[aria-label="关联内容详情"]'), null);
    assert.equal(row(task).getAttribute('aria-selected'), 'true');
    assert.equal(scroll.scrollTop, 135);
    await click(button('新增事项'));
    await input(label('新事项名称'), '当前分组新任务');
    await key(label('新事项名称'), 'Enter', { ctrlKey: true });
    assert.equal(service.snapshot().state.tasks.at(-1).parentId, group);
    await click(label('折叠MDE'));
    await click(button('Other', groups()));
    await click(button('MDE', groups()));
    assert.equal(document.querySelector(`[data-outline-id="${task}"]`), null);
    assert.ok(label('展开MDE'));
    await click(label('展开MDE'));
  } finally {
    await h.close();
  }
});

test('a group containing only information offers scoped task creation and explicit range clearing', async () => {
  const h = await appDom(),
    { add, service, mount, click, key, input, label, query, button } = h;
  const group = service
      .execute({
        type: 'outline.create',
        payload: { title: '资料分组', kind: 'group', parentId: null },
      })
      .state.tasks.at(-1).id,
    note = service
      .execute({
        type: 'outline.create',
        payload: { title: '只有笔记', kind: 'note', parentId: group },
      })
      .state.tasks.at(-1).id,
    other = add('范围之外');
  try {
    await mount();
    await click(label('任务'));
    await click(button('资料分组', query('[aria-label="共享分组"]')));
    assert.match(query('.tree-empty').textContent, /没有符合条件的事项/);
    assert.ok(button('在此新增任务'));
    assert.ok(button('查看全部分组'));
    assert.equal(document.querySelector(`[data-outline-id="${note}"]`), null);
    assert.equal(document.querySelector(`[data-outline-id="${other}"]`), null);
    await click(button('在此新增任务'));
    await input(label('新事项名称'), '分组首个任务');
    await key(label('新事项名称'), 'Enter', { ctrlKey: true });
    assert.equal(service.snapshot().state.tasks.at(-1).parentId, group);
    assert.equal(service.snapshot().state.tasks.find(t => t.id === note).itemType, 'note');
  } finally {
    await h.close();
  }
});

test('related note generation preserves source, creates linked group task and keeps failed draft', async () => {
  const h = await appDom(),
    { add, get, service, mount, click, input, label, query, button } = h;
  const typed = (title, parent, extra = {}) => {
    const id = service
      .execute({
        type: 'outline.create',
        payload: { title, parentId: parent, kind: extra.itemType ?? 'task' },
      })
      .state.tasks.at(-1).id;
    if (extra.description)
      service.execute({
        type: 'outline.patch',
        payload: { id, field: 'description', value: extra.description },
      });
    return id;
  };
  const group = typed('笔记分组', null, { itemType: 'group' }),
    task = add('源任务', group),
    note = typed('源笔记', task, { itemType: 'note', description: '原文继续保留' });
  try {
    await mount();
    await click(label('任务'));
    await click(query(`[data-outline-id="${task}"]`));
    await click(query('.inspector-related .related-content-link'));
    await click(button('生成任务', query('.content-note-actions')));
    await input(label('生成任务名称'), '提取后的任务');
    assert.equal(label('生成任务所属分组').value, group);
    const execute = window.journal.command;
    let fail = true;
    window.journal.command = async command => {
      if (command.type === 'note.create-task' && fail) {
        fail = false;
        throw Error('模拟保存失败');
      }
      return execute(command);
    };
    await click(button('生成任务', query('[aria-label="从笔记生成任务"]')));
    assert.equal(label('生成任务名称').value, '提取后的任务');
    assert.match(query('[aria-label="从笔记生成任务"]').textContent, /模拟保存失败/);
    assert.equal(service.snapshot().state.tasks.length, 4);
    await click(button('返回笔记'));
    await click(button('生成任务', query('.content-note-actions')));
    assert.equal(label('生成任务名称').value, '提取后的任务');
    await click(button('生成任务', query('[aria-label="从笔记生成任务"]')));
    const created = service.snapshot().state.tasks.at(-1);
    assert.equal(created.title, '提取后的任务');
    assert.equal(created.parentId, group);
    assert.equal(get(note).description, '原文继续保留');
    assert.ok(get(note).relatedTaskIds.includes(created.id));
    assert.ok(button('继续写笔记'));
    assert.equal(document.querySelector('dialog[aria-label="从笔记生成任务"]'), null);
    assert.equal(query(`[data-outline-id="${task}"]`).getAttribute('aria-selected'), 'true');
    assert.equal(query(`[data-outline-id="${created.id}"]`).getAttribute('aria-selected'), 'false');
    await click(button('继续写笔记'));
    await click(button('生成任务', query('.content-note-actions')));
    assert.equal(label('生成任务名称').value, '');
  } finally {
    await h.close();
  }
});

test('group detail shows separate content counts and previews each type without leaving task scope', async () => {
  const h = await appDom(),
    { add, service, mount, click, label, query, button } = h;
  const group = service
      .execute({
        type: 'outline.create',
        payload: { title: '分组概况', kind: 'group', parentId: null },
      })
      .state.tasks.at(-1).id,
    task = add('组内工作', group),
    note = service
      .execute({
        type: 'outline.create',
        payload: { title: '组内资料', kind: 'note', parentId: group },
      })
      .state.tasks.at(-1).id;
  service.execute({
    type: 'reminder.create',
    payload: { title: '组内提醒', parentId: group, at: '2026-10-22T10:00:00.000Z', rule: null },
  });
  service.execute({
    type: 'reminder.schedule',
    payload: { id: task, at: '2026-10-22T10:00:00.000Z', rule: null },
  });
  try {
    await mount();
    await click(label('任务'));
    await click(query(`[data-outline-id="${group}"]`));
    const summary = query('[aria-label="分组内容概况"]');
    assert.match(summary.textContent, /任务\s*1/);
    assert.match(summary.textContent, /笔记\s*1/);
    assert.match(summary.textContent, /提醒\s*2/);
    await click(label('查看笔记 组内资料', summary));
    assert.equal(label('笔记名称').value, '组内资料');
    assert.equal(label('任务').getAttribute('aria-current'), 'page');
    await click(button('← 返回原内容'));
    assert.ok(query('[aria-label="分组内容概况"]'));
    await click(label('查看提醒 组内提醒'));
    assert.match(query('[aria-label="关联内容详情"]').textContent, /提醒/);
    await click(button('← 返回原内容'));
    assert.equal(query(`[data-outline-id="${group}"]`).getAttribute('aria-selected'), 'true');
    await click(button('查看此分组全部笔记'));
    assert.equal(label('笔记').getAttribute('aria-current'), 'page');
    assert.match(query('.content-scope').textContent, /分组概况/);
    assert.equal(label('笔记名称').value, '组内资料');
  } finally {
    await h.close();
  }
});

test('task scope restores selection, collapse and scroll after other scope and module visits', async () => {
  const h = await appDom(),
    { add, service, mount, click, label, query, button, action } = h;
  const group = title =>
    service
      .execute({ type: 'outline.create', payload: { title, kind: 'group', parentId: null } })
      .state.tasks.at(-1).id;
  const a = group('分组 A'),
    b = group('分组 B'),
    a1 = add('A1', a),
    a2 = add('A2', a),
    b1 = add('B1', b),
    b2 = add('B2', b),
    groups = () => query('[aria-label="共享分组"]'),
    row = id => query(`[data-outline-id="${id}"]`),
    scroll = () => query('.outline-scroll');
  const position = top =>
    action(() => {
      scroll().scrollTop = top;
      scroll().dispatchEvent(new Event('scroll', { bubbles: true }));
    });
  try {
    await mount();
    await click(label('任务'));
    await click(button('分组 A', groups()));
    await click(row(a2));
    await position(115);
    await click(label('折叠分组 A'));
    await click(button('分组 B', groups()));
    assert.equal(scroll().scrollTop, 0);
    await click(row(b2));
    await position(225);
    await click(label('折叠分组 B'));
    await click(button('分组 A', groups()));
    assert.equal(scroll().scrollTop, 115);
    assert.ok(label('展开分组 A'));
    assert.ok(label('详情名称：A2'));
    assert.equal(document.querySelector(`[data-outline-id="${a1}"]`), null);
    await click(label('笔记'));
    await click(button('分组 B', groups()));
    await click(label('任务'));
    assert.equal(scroll().scrollTop, 225);
    assert.ok(label('展开分组 B'));
    assert.ok(label('详情名称：B2'));
    assert.equal(document.querySelector(`[data-outline-id="${b1}"]`), null);
    await click(button('可执行', query('[aria-label="事项视图"]')));
    assert.equal(scroll().scrollTop, 0);
    await click(row(b1));
    await position(45);
    await click(button('全部任务', query('[aria-label="事项视图"]')));
    assert.equal(scroll().scrollTop, 225);
    assert.ok(label('展开分组 B'));
    assert.ok(label('详情名称：B2'));
  } finally {
    await h.close();
  }
});

test('related detail Back preserves note draft, caret and reading position while task keeps timing', async () => {
  const h = await appDom(),
    { add, get, service, mount, click, input, key, label, query, button, action } = h;
  const task = add('继续工作'),
    note = service
      .execute({
        type: 'outline.create',
        payload: { title: '工作参考', kind: 'note', parentId: task },
      })
      .state.tasks.at(-1).id;
  service.execute({
    type: 'outline.patch',
    payload: { id: note, field: 'description', value: '保存的正文' },
  });
  service.execute({ type: 'focus.start', payload: { taskId: task, skipEstimate: true } });
  const timer = service.snapshot().timers[0].sessionId;
  try {
    await mount();
    await click(label('任务'));
    await click(query(`[data-outline-id="${task}"]`));
    await click(query('.inspector-related .related-content-link'));
    await input(label('笔记正文'), '未保存的参考正文');
    const body = label('笔记正文');
    await action(() => {
      body.focus();
      body.setSelectionRange(2, 5);
      document.dispatchEvent(new Event('selectionchange', { bubbles: true }));
      body.scrollTop = 70;
      body.dispatchEvent(new Event('scroll', { bubbles: true }));
    });
    await click(query('.content-related .task-link'));
    assert.equal(document.querySelectorAll('[aria-label="关联内容详情"]').length, 1);
    const nested = [...document.querySelectorAll('[aria-label="关联内容详情"]')].at(-1);
    await key(nested, 'ArrowLeft', { altKey: true });
    assert.equal(label('笔记正文').value, '未保存的参考正文');
    assert.equal(body.selectionStart, 2);
    assert.equal(body.selectionEnd, 5);
    assert.equal(body.scrollTop, 70);
    assert.equal(get(note).description, '保存的正文');
    assert.equal(service.snapshot().timers[0].sessionId, timer);
    await key(body, 'ArrowLeft', { altKey: true });
    assert.equal(document.querySelector('[aria-label="关联内容详情"]'), null);
    assert.equal(query(`[data-outline-id="${task}"]`).getAttribute('aria-selected'), 'true');
    await click(label('笔记'));
    assert.equal(label('笔记正文').value, '未保存的参考正文');
    assert.equal(label('笔记正文').selectionStart, 2);
    assert.equal(label('笔记正文').selectionEnd, 5);
    assert.equal(label('笔记正文').scrollTop, 70);
    assert.equal(service.snapshot().timers[0].sessionId, timer);
  } finally {
    await h.close();
  }
});

test('attached task reminder time and recurrence edit directly without changing task or timer', async () => {
  const h = await appDom(),
    { add, get, service, mount, click, input, label, query, button } = h;
  const task = add('需要提醒的工作');
  service.execute({
    type: 'reminder.schedule',
    payload: { id: task, at: '2026-10-20T10:00:00.000Z', rule: null },
  });
  service.execute({ type: 'focus.start', payload: { taskId: task, skipEstimate: true } });
  const timer = service.snapshot().timers[0].sessionId,
    count = service.snapshot().state.tasks.length;
  try {
    await mount();
    await click(label('任务'));
    await click(query(`[data-outline-id="${task}"]`));
    await click(label('编辑任务提醒'));
    assert.ok(query('form[aria-label="编辑提醒安排"]'));
    assert.equal(document.querySelector('dialog'), null);
    await input(label('提醒时间'), '2026-10-22T09:30');
    await click(label('重复提醒'));
    await click(button('保存提醒安排'));
    assert.equal(document.querySelector('form[aria-label="编辑提醒安排"]'), null);
    assert.equal(get(task).status, 'open');
    assert.equal(get(task).reminder.at, new Date('2026-10-22T09:30').toISOString());
    assert.equal(get(task).reminderRecurrence.unit, 'day');
    assert.equal(get(task).recurrence ?? null, null);
    assert.equal(service.snapshot().timers[0].sessionId, timer);
    assert.equal(service.snapshot().state.tasks.length, count);
  } finally {
    await h.close();
  }
});

test('group details share one empty content row while preserving navigation and populated sections', async () => {
  const h = await appDom();
  try {
    const group = h.service
      .execute({
        type: 'outline.create',
        payload: { kind: 'group', title: '低干扰分组', parentId: null },
      })
      .state.tasks.at(-1).id;
    h.add('真实工作', group);
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(h.query(`[data-outline-id="${group}"]`));
    const summary = h.label('分组内容概况'),
      empty = h.label('此分组暂无笔记、提醒', summary);
    assert.deepEqual(
      [...summary.querySelectorAll('h3')].map(n => n.textContent.trim()),
      ['任务 1'],
    );
    assert.equal(summary.querySelectorAll('.group-empty-kinds').length, 1);
    assert.ok(h.label('查看任务 真实工作', summary));
    assert.ok(h.label('查看此分组全部笔记', empty));
    await h.click(h.label('查看此分组全部提醒', empty));
    assert.equal(h.label('提醒').getAttribute('aria-current'), 'page');
    assert.match(h.query('.content-scope').textContent, /低干扰分组/);
  } finally {
    await h.close();
  }
});
