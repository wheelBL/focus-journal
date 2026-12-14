import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';

test('quick capture keeps a pending write and its receipt across navigation without moving focus', async () => {
  const h = await appDom(),
    command = window.journal.command;
  let finish;
  const gate = new Promise(resolve => {
    finish = resolve;
  });
  window.journal.command = async c => {
    if (c.type === 'capture.create') await gate;
    return command(c);
  };
  try {
    await h.mount();
    await h.input(h.label('快速添加事项名称'), '提交的第一条');
    await h.key(h.label('快速添加事项名称'), 'Enter');
    await h.click(h.label('任务'));
    await h.click(h.label('今日'));
    const next = h.label('快速添加事项名称');
    assert.equal(next.readOnly, true);
    assert.equal(next.value, '提交的第一条');
    const other = h.label('现在正在做什么');
    await h.action(() => other.focus());
    await h.action(() => finish());
    assert.ok(document.activeElement === other);
    assert.equal(next.value, '');
    assert.match(h.query('.capture-receipt').textContent, /提交的第一条/);
    assert.equal(
      h.service.snapshot().state.tasks.filter(item => item.title === '提交的第一条').length,
      1,
    );
    await h.input(next, '继续写的第二条');
    await h.click(h.label('任务'));
    await h.click(h.label('今日'));
    assert.equal(h.label('快速添加事项名称').value, '继续写的第二条');
  } finally {
    finish();
    await h.close();
  }
});

test('a failed quick capture can be retried from the same draft after leaving and returning', async () => {
  const h = await appDom(),
    command = window.journal.command;
  let finish,
    fail = true;
  const gate = new Promise(resolve => {
    finish = resolve;
  });
  window.journal.command = async c => {
    if (c.type === 'capture.create' && fail) {
      await gate;
      throw Error('模拟写入失败');
    }
    return command(c);
  };
  try {
    await h.mount();
    await h.input(h.label('快速添加事项名称'), '不能丢的记录');
    await h.key(h.label('快速添加事项名称'), 'Enter');
    await h.click(h.label('任务'));
    await h.action(() => finish());
    await h.click(h.label('今日'));
    assert.equal(h.label('快速添加事项名称').value, '不能丢的记录');
    assert.match(h.query('.semantic-capture').textContent, /模拟写入失败/);
    fail = false;
    await h.key(h.label('快速添加事项名称'), 'Enter');
    assert.equal(h.label('快速添加事项名称').value, '');
    assert.equal(
      h.service.snapshot().state.tasks.filter(i => i.title === '不能丢的记录').length,
      1,
    );
  } finally {
    finish();
    await h.close();
  }
});

test('rapid logging previews, literal correction, nested input and events use one real save flow', async t => {
  const h = await appDom();
  try {
    const work = h.add('工作');
    await h.mount();
    await t.test(
      'Today preview parses metadata and Enter creates a task without starting a timer',
      async () => {
        const input = h.label('快速添加事项名称');
        await h.input(input, '. 📌 写周报 #收件箱/工作 %写作 明天开始 周五截止 估计50分钟');
        assert.match(h.query('.capture-preview').textContent, /保存名称：📌 写周报/);
        assert.equal(document.querySelector('[role="listbox"]'), null);
        await h.key(input, 'Enter');
        const item = h.service.snapshot().state.tasks.at(-1);
        assert.equal(item.title, '📌 写周报');
        assert.equal(item.parentId, work);
        assert.equal(item.estimateMinutes, 50);
        assert.equal(item.dueAt, '2026-10-23');
        assert.equal(h.service.snapshot().timers.length, 0);
      },
    );
    await t.test(
      'literal correction leaves the recognized phrase in the saved title; errors retain drafts',
      async () => {
        const input = h.label('快速添加事项名称');
        await h.input(input, '调查 明天截止');
        await h.click(h.button('修改预览'));
        await h.click(h.button('明天截止'));
        await h.key(input, 'Enter');
        assert.equal(h.service.snapshot().state.tasks.at(-1).title, '调查 明天截止');
        assert.equal(h.service.snapshot().state.tasks.at(-1).dueAt, null);
        await h.input(input, '重要内容 #不存在');
        await h.key(input, 'Enter');
        assert.equal(input.value, '重要内容 #不存在');
        assert.match(document.body.textContent, /找不到/);
        await h.input(input, '');
      },
    );
    await t.test(
      'event capture renders an information inspector and distinct calendar block with zero effort',
      async () => {
        const input = h.label('快速添加事项名称');
        await h.input(input, 'o 今天14:00-15:00 团队讨论 今天13:50提醒 %会议');
        await h.key(input, 'Enter');
        const event = h.service.snapshot().state.tasks.at(-1);
        assert.equal(event.itemType, 'event');
        assert.equal(event.reminder.state, 'scheduled');
        await h.click(h.label('任务'));
        assert.equal(document.querySelector(`[data-outline-id="${event.id}"]`), null);
        await h.input(h.label('搜索全部内容'), '团队讨论');
        await h.click(h.query(`[data-search-item="${event.id}"] .task-link`));
        const detail = h.query('.external-detail-drawer .task-inspector');
        assert.match(detail.textContent, /事件详情/);
        assert.equal(detail.querySelector('.inspector-focus'), null);
        assert.equal(h.service.snapshot().state.sessions.length, 0);
        await h.click(h.label('日历'));
        assert.ok(document.querySelector('.calendar-scheduled-event'));
      },
    );
    await t.test(
      'tree capture retains Tab nesting and previews free tags and deadline',
      async () => {
        await h.click(h.label('任务'));
        await h.click(h.query(`[data-outline-id="${work}"]`));
        await h.key(h.query(`[data-outline-id="${work}"]`), 'Insert');
        const input = h.label('新事项名称');
        await h.input(input, '- 参考信息 %资料');
        await h.key(input, 'Tab');
        await h.key(input, 'Enter', { ctrlKey: true });
        const note = h.service.snapshot().state.tasks.at(-1);
        assert.equal(note.parentId, work);
        assert.equal(note.itemType, 'note');
        assert.equal(note.tagIds.length, 1);
      },
    );
  } finally {
    await h.close();
  }
});

test('multiselect impact, undo, focus and persistent workspace stay independent of planning and time', async t => {
  const h = await appDom();
  try {
    const a = h.add('甲'),
      b = h.add('乙'),
      note = h.add('- 信息');
    h.service.execute({
      type: 'item-review.configure',
      payload: {
        id: 'inbox',
        enabled: true,
        nextDate: '2026-10-19',
        interval: { unit: 'weeks', count: 1 },
      },
    });
    await h.mount();
    await h.click(h.label('任务'));
    const row = id => h.query(`[data-outline-id="${id}"]`);
    await t.test(
      'full review tree batch date preview skips the note while the task tree excludes it',
      async () => {
        assert.equal(document.querySelector(`[data-outline-id="${note}"]`), null);
        await h.click(h.label('回顾'));
        await h.click(row(a));
        await h.action(() =>
          row(note).dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true })),
        );
        assert.match(h.query('.batch-toolbar').textContent, /已选 2 条/);
        await h.click(h.button('整理所选…'));
        await h.input(h.label('批量操作'), 'plannedDate');
        await h.input(h.label('批量计划开始'), '2026-10-22');
        assert.match(h.query('.batch-impact').textContent, /1 条笔记或事件不适用/);
        await h.click(h.button('确认计划开始'));
        assert.equal(h.get(a).plannedDate, '2026-10-22');
        assert.equal(h.get(note).plannedDate, null);
        await h.click(h.label('撤销上一步'));
        assert.equal(h.get(a).plannedDate, null);
        await h.click(h.label('任务'));
      },
    );
    await t.test(
      'focus selection does not move a planned date and the tree state is durably saved',
      async () => {
        await h.click(row(a));
        await h.click(h.label('加星标 甲'));
        assert.equal(h.get(a).focusDate, '2026-10-19');
        assert.equal(h.get(a).plannedDate, null);
        await h.click(h.label('收起详情'));
        await h.input(h.label('在事项树中搜索'), '甲');
        const stored = JSON.parse(
          window.localStorage.getItem('journal.tree.full app scenario tests'),
        );
        assert.equal(stored.selected, a);
        assert.equal(stored.showDetails, false);
        assert.equal(stored.filter.query, '甲');
        await h.click(h.label('今日'));
        assert.match(document.body.textContent, /星标/);
        assert.equal(JSON.parse(window.localStorage.getItem('journal.location')).view, 'today');
      },
    );
  } finally {
    await h.close();
  }
});

test('clock updates live row text without requesting the full journal each second', async () => {
  const h = await appDom();
  try {
    const id = h.add('计时中的事项');
    h.service.execute({ type: 'focus.start', payload: { taskId: id } });
    let snapshots = 0;
    window.journal.snapshot = async () => {
      snapshots++;
      return h.service.snapshot();
    };
    window.journal.clock = async () => h.service.clockSnapshot();
    await h.mount();
    await h.click(h.label('任务'));
    const before = snapshots;
    h.clock.advance(4000);
    await h.action(() => new Promise(r => setTimeout(r, 1100)));
    assert.match(h.query(`[data-outline-id="${id}"] .row-timer`).textContent, /00:04/);
    assert.equal(snapshots, before);
  } finally {
    await h.close();
  }
});
