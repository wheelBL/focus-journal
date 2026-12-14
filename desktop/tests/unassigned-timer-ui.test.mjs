import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';

test('global quick timer works from Items; pause and finish create an item without replacing time evidence', async () => {
  const h = await appDom();
  try {
    await h.mount();
    await h.click(h.label('任务'));
    const count = h.service.snapshot().state.tasks.length;
    await h.input(h.label('在事项树中搜索'), '不打断当前搜索');
    await h.click(h.button('先计时'));
    assert.equal(h.label('在事项树中搜索').value, '不打断当前搜索');
    await h.click(h.query('.dock-task'));
    assert.ok(document.querySelector('.today-page'));
    assert.equal(h.service.snapshot().state.tasks.length, count);
    const id = h.service.snapshot().timer.sessionId;
    h.clock.advance(60000);
    await h.click(h.button('暂停', h.query('.unassigned-timer')));
    h.clock.advance(120000);
    await h.click(h.button('恢复专注', h.query('.unassigned-timer')));
    h.clock.advance(60000);
    await h.click(h.button('结束本次', h.query('.unassigned-timer')));
    await h.click(h.button('补充事项', h.label('刚结束的计时')));
    const original = h.service.snapshot().state.sessions[0];
    const modal = h.label('补充这段时间的事项');
    assert.match(modal.textContent, /2 分钟 · 时间已保存/);
    assert.match(modal.textContent, /已扣除暂停/);
    assert.equal(h.button('保存并关联').disabled, true);
    await h.input(h.label('这段时间做了什么'), '临时解决导入问题');
    await h.input(h.query('textarea', modal), '已经恢复导入');
    await h.click(h.button('保存并关联'));
    const state = h.service.snapshot().state,
      record = state.sessions.find(r => r.id === id),
      task = state.tasks.at(-1);
    assert.equal(task.title, '临时解决导入问题');
    assert.equal(record.taskId, task.id);
    assert.equal(record.summary, '已经恢复导入');
    assert.deepEqual(record.segments, original.segments);
    assert.equal(record.durationMs, 120000);
    assert.equal(record.manual, false);
    assert.match(h.query('.session-entry').textContent, /临时解决导入问题/);
    assert.equal(document.querySelector('.unassigned-queue'), null);
  } finally {
    await h.close();
  }
});

test('defer, calendar inspection and period review retain unassigned effort; associate a searched existing item', async () => {
  const h = await appDom();
  try {
    const taskId = h.add('处理客户反馈');
    await h.mount();
    await h.click(h.button('先计时'));
    h.clock.advance(600000);
    await h.click(h.button('结束本次', h.query('.unassigned-timer')));
    await h.click(h.button('补充事项', h.label('刚结束的计时')));
    await h.click(h.button('稍后补充'));
    assert.match(h.query('.unassigned-queue').textContent, /1 条/);
    assert.match(h.query('.today-progress-stats').textContent, /10 分钟/);
    await h.click(h.label('日历'));
    const block = h.query('[data-session-id]');
    assert.match(block.textContent, /未关联事项/);
    await h.click(block);
    assert.ok(h.button('补充事项'));
    await h.click(h.button('补充事项'));
    await h.click(h.button('关联已有事项'));
    await h.input(h.label('查找已有事项'), '客户反馈');
    await h.click(h.query('.assignment-candidates button'));
    await h.click(h.button('保存并关联'));
    assert.equal(h.service.snapshot().state.sessions[0].taskId, taskId);
    assert.match(h.query('[data-session-id]').textContent, /处理客户反馈/);
    await h.click(h.label('回顾'));
    await h.click(h.query('[data-review-tab=effort]'));
    assert.match(h.query('.review-summary').textContent, /10 分钟/);
    await h.click(h.button('先计时'));
    h.clock.advance(300000);
    await h.click(h.label('结束未关联事项计时'));
    await h.click(h.button('补充事项', h.label('刚结束的计时')));
    await h.click(h.button('稍后补充'));
    await h.click(h.label('回顾'));
    assert.match(h.query('.review-summary').textContent, /15 分钟/);
    assert.match(h.query('.unassigned-queue').textContent, /5 分钟/);
    await h.click(h.label('今日'));
    await h.input(h.label('查看日期'), '2026-10-18');
    assert.ok(h.query('.unassigned-queue'));
  } finally {
    await h.close();
  }
});

test('assignment errors retain the draft and original session; dock ends the chosen unassigned timer', async () => {
  const h = await appDom();
  try {
    h.add('已有事项');
    await h.mount();
    await h.click(h.button('先计时'));
    h.clock.advance(60000);
    await h.click(h.label('任务'));
    const id = h.service.snapshot().timer.sessionId;
    await h.click(h.label('结束未关联事项计时'));
    await h.click(h.button('补充事项', h.label('刚结束的计时')));
    const real = window.journal.command;
    window.journal.command = async c => {
      if (c.type === 'session.assign') throw Error('模拟磁盘写入失败');
      return real(c);
    };
    await h.input(h.label('这段时间做了什么'), '应保留的输入');
    await h.click(h.button('保存并关联'));
    assert.match(h.query('dialog [role=alert]').textContent, /写入失败/);
    assert.equal(h.label('这段时间做了什么').value, '应保留的输入');
    assert.equal(h.service.snapshot().state.sessions.find(s => s.id === id).taskId, null);
    window.journal.command = real;
    await h.click(h.button('保存并关联'));
    assert.equal(h.service.snapshot().state.sessions.find(s => s.id === id).durationMs, 60000);
    assert.equal(document.querySelector('dialog'), null);
  } finally {
    await h.close();
  }
});

test('multiple free timers and saved prior-day records remain separately accessible', async () => {
  const h = await appDom();
  try {
    await h.mount();
    await h.click(h.button('先计时'));
    h.clock.advance(60000);
    await h.click(h.label('并行开始自由计时'));
    assert.equal(document.querySelectorAll('.unassigned-timer,.secondary-session').length, 2);
    assert.match(h.query('.parallel-hint').textContent, /每次只做一件事情/);
    const [a, b] = h.service.snapshot().timers;
    await h.click(h.button('结束', h.query('.secondary-session')));
    await h.click(h.button('补充事项', h.label('刚结束的计时')));
    await h.click(h.button('稍后补充'));
    assert.deepEqual(
      h.service.snapshot().timers.map(t => t.sessionId),
      [b.sessionId],
    );
    await h.command({ type: 'focus.pause', payload: { sessionId: b.sessionId } });
    h.clock.advance(86400000);
    await h.command({
      type: 'session.summary',
      payload: { id: a.sessionId, summary: '昨天的记录' },
    });
    await h.click(h.query('.unassigned-queue summary'));
    await h.click(h.button('补充事项', h.query('.unassigned-queue')));
    assert.match(h.label('补充这段时间的事项').textContent, /2026-10-19/);
    assert.equal(h.query('dialog textarea').value, '昨天的记录');
  } finally {
    await h.close();
  }
});

test('the same tree row starts, pauses and resumes one session; held shortcuts do not toggle repeatedly', async () => {
  const h = await appDom();
  try {
    const id = h.add('原地计时的任务');
    await h.mount();
    await h.click(h.label('任务'));
    const row = h.query(`[data-outline-id="${id}"]`);
    await h.click(h.label('开始原地计时的任务', row));
    const session = h.service.snapshot().timer.sessionId;
    await h.click(h.label('暂停原地计时的任务', row));
    assert.equal(h.service.snapshot().timers[0].paused, true);
    await h.click(h.label('恢复原地计时的任务', row));
    assert.equal(h.service.snapshot().timer.sessionId, session);
    await h.key(row, 'Enter', { ctrlKey: true, repeat: true });
    assert.equal(h.service.snapshot().timers[0].paused, false);
    await h.key(row, 'Enter', { ctrlKey: true });
    assert.equal(h.service.snapshot().timers[0].paused, true);
  } finally {
    await h.close();
  }
});

test('search ancestors only explain the path; timing and completion stay on actual matches', async () => {
  const h = await appDom();
  try {
    const parent = h.add('归档流程', null),
      child = h.add('核对签收单', parent);
    await h.mount();
    await h.click(h.label('任务'));
    await h.input(h.label('在事项树中搜索'), '签收单');
    const context = h.query(`[data-outline-id="${parent}"]`),
      match = h.query(`[data-outline-id="${child}"]`);
    assert.match(context.textContent, /父级路径/);
    assert.equal(context.querySelector('.row-start,input[type=checkbox]'), null);
    assert.ok(h.label('开始核对签收单', match));
    await h.click(context);
    const pane = h.query('.task-inspector');
    assert.match(pane.textContent, /本项仅用于显示/);
    assert.equal(pane.querySelector('.inspector-focus,.lifecycle-actions'), null);
    await h.key(context, 'Enter', { ctrlKey: true });
    assert.equal(h.service.snapshot().timers.length, 0);
    await h.click(h.button('打开完整详情', pane));
    assert.ok(h.query('.external-detail-drawer:not([hidden]) .inspector-focus'));
  } finally {
    await h.close();
  }
});
