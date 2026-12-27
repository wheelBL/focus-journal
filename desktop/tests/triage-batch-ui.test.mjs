import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';

test('triage puts the remaining queue aside with one atomic review command', async () => {
  const h = await appDom();
  try {
    const first = h.add('积压事项甲', 'inbox', { dueAt: '2026-10-10' });
    const second = h.add('积压事项乙', 'inbox', { dueAt: '2026-10-11' });
    let calls = 0;
    const real = window.journal.command;
    window.journal.command = command => {
      if (command.type === 'item-review.batch-configure') calls += 1;
      return real(command);
    };
    await h.mount();
    await h.click(h.label('今日'));
    await h.click(h.button('花 1 分钟整理'));
    const dialog = h.query('dialog');
    await h.click(h.button('其余全部先放一放', dialog));
    const confirm = [...dialog.querySelectorAll('button')].find(button =>
      button.textContent.includes('确认暂停并 2 周后再看'),
    );
    assert.ok(confirm);
    await h.click(confirm);
    assert.equal(calls, 1);
    for (const id of [first, second]) {
      assert.equal(h.get(id).availability, 'paused');
      assert.equal(h.get(id).reviewSchedule?.enabled, true);
      assert.equal(h.get(id).reviewSchedule?.nextDate, '2026-11-02');
    }
    assert.ok(h.button('撤销'), '批量整理完成后应提供一步撤销');
    await h.click(h.button('撤销'));
    assert.equal(h.get(first).availability, 'active');
    assert.equal(h.get(first).reviewSchedule?.enabled ?? false, false);
  } finally {
    await h.close();
  }
});

test('triage confirms pausing an active timer before putting an item aside', async () => {
  const h = await appDom();
  try {
    const id = h.add('正在计时的逾期事项', 'inbox', { dueAt: '2026-10-10' });
    h.service.execute({ type: 'focus.start', payload: { taskId: id, targetMinutes: 25 } });
    await h.mount();
    await h.click(h.label('今日'));
    await h.click(h.button('花 1 分钟整理'));
    const dialog = h.query('dialog');
    await h.click(h.button('4 先放一放', dialog));
    assert.match(dialog.textContent, /暂停计时/);
    assert.equal(h.service.snapshot().state.sessions.find(s => s.taskId === id).status, 'running');
    await h.click(h.button('确认暂停计时并放一放', dialog));
    assert.equal(h.get(id).availability, 'paused');
    assert.equal(h.service.snapshot().state.sessions.find(s => s.taskId === id).status, 'paused');
    assert.ok(h.button('撤销'), '暂停并放一放后应提供一步撤销');
    await h.click(h.button('撤销'));
    assert.equal(h.get(id).availability, 'active');
    // The undo restores the task arrangement. Historical timer state stays paused
    // so existing effort evidence is never rewritten by an item edit.
    assert.equal(h.service.snapshot().state.sessions.find(s => s.taskId === id).status, 'paused');
  } finally {
    await h.close();
  }
});

test('inspector next action edits, clears and isolates drafts per task', async () => {
  const h = await appDom();
  try {
    const first = h.add('第一件事');
    const second = h.add('第二件事', 'inbox', { nextAction: '旧的第二步' });
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(h.label('第一件事'));
    const inspector = h.query('.task-inspector');
    await h.click(h.label('下一步：未填写', inspector));
    await h.input(h.label('下一步', inspector), '先打开资料');
    await h.key(h.label('下一步', inspector), 'Enter');
    assert.equal(h.get(first).nextAction, '先打开资料');

    await h.click(h.label('第二件事'));
    const secondInspector = h.query('.task-inspector');
    assert.equal(h.label('下一步：旧的第二步', secondInspector).textContent, '旧的第二步');
    await h.click(h.label('下一步：旧的第二步', secondInspector));
    await h.input(h.label('下一步', secondInspector), '');
    await h.key(h.label('下一步', secondInspector), 'Enter');
    assert.equal(h.get(second).nextAction, '');

    await h.click(h.label('第一件事'));
    assert.ok(h.label('下一步：先打开资料', h.query('.task-inspector')));
  } finally {
    await h.close();
  }
});
