import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';
import { planActualMs, workPlanFor, workRows } from '../core/work-plan.ts';

test('a quiet day opens with hand work, then counts its time once after conversion and planning', async () => {
  const h = await appDom();
  try {
    const original = h.add('别的可继续任务', null);
    h.service.execute({
      type: 'session.manual',
      payload: { taskId: original, date: '2026-10-18', minutes: 5 },
    });
    await h.mount();
    const hand = h.query('.now-doing');
    await h.input(h.label('现在正在做什么'), '核对报名材料');
    await h.click(h.button('添加', hand));
    assert.equal(document.querySelector('.today-next'), null);
    assert.ok(h.button('看看其他可继续的任务'));
    await h.click(h.label('开始 核对报名材料'));
    const id = h.service.snapshot().timers[0].sessionId;
    assert.match(h.query('.today-timer').textContent, /核对报名材料/);
    h.clock.advance(15 * 60000);
    await h.click(h.button('暂停', h.query('.today-timer')));
    h.clock.advance(5 * 60000);
    await h.click(h.button('恢复专注', h.query('.today-timer')));
    h.clock.advance(15 * 60000);
    await h.click(h.button('结束本次', h.query('.today-timer')));
    assert.equal(document.querySelector('dialog[open]'), null);
    assert.match(h.label('刚结束的计时').textContent, /已做 30 分钟/);
    await h.click(h.label('转成任务 核对报名材料'));
    const converted = h.service.snapshot().state.tasks.find(task => task.title === '核对报名材料');
    assert.equal(converted.parentId, 'inbox');
    assert.equal(
      h.service.snapshot().state.sessions.find(record => record.id === id).taskId,
      converted.id,
    );
    await h.click(h.label('任务'));
    await h.click(h.label('今天做 核对报名材料'));
    await h.click(h.label('今日'));
    assert.match(h.label('今天做').textContent, /核对报名材料.*30 分钟/);
    assert.doesNotMatch(h.query('.now-doing').textContent, /核对报名材料/);
    assert.equal(h.service.snapshot().state.sessions.filter(record => record.id === id).length, 1);
  } finally {
    await h.close();
  }
});

test('a fixed weekly study slot appears in the calendar and yesterday reflects actual progress without making debt', async () => {
  const h = await appDom();
  try {
    const id = h.add('准备考试', null, { dueAt: '2026-11-24' }),
      child = h.add('复习第 8 题', id);
    await h.mount();
    await h.click(h.label('任务'));
    await h.click(h.query(`[data-outline-id="${id}"]`));
    await h.click(h.button('安排时间'));
    await h.click(h.query('dialog summary'));
    await h.input(h.label('固定开始时刻'), '19:00');
    await h.input(h.label('每次几分钟'), '45');
    await h.click(h.button('保存安排'));
    await h.click(h.label('日历'));
    assert.ok(h.query(`[data-calendar-kind="plan"][data-item-id="${id}"]`));
    await h.click(h.label('今日'));
    assert.match(h.label('今天做').textContent, /准备考试.*45 分钟/);
    await h.command({
      type: 'session.manual',
      payload: { taskId: child, date: '2026-10-19', minutes: 20 },
    });
    assert.match(h.label('今天做').textContent, /20 分钟 \/ 45 分钟/);
    h.clock.advance(24 * 60 * 60000);
    await h.command({ type: 'task.select', payload: { id } });
    assert.equal(document.querySelector('[aria-label="今天做"]'), null);
    const yesterday = h.query('.yesterday-panel');
    assert.equal(yesterday.querySelector('button').getAttribute('aria-expanded'), 'false');
    assert.match(yesterday.querySelector('button').textContent, /推进 1 项/);
    await h.click(h.query('button', yesterday));
    assert.match(yesterday.textContent, /准备考试.*20 分钟/);
    assert.equal(h.get(id).status, 'open');
  } finally {
    await h.close();
  }
});

test('a delayed stop survives navigation, a failed stop stays retryable, and switching preserves the next-step draft', async () => {
  const h = await appDom();
  try {
    const id = h.add('核对报价', null);
    await h.mount();
    await h.command({ type: 'focus.start', payload: { taskId: id } });
    const stop = () => h.button('结束本次', h.query('.today-timer'));
    const original = window.journal.command;
    let release,
      reject,
      writes = 0,
      wait = new Promise((resolve, fail) => {
        release = resolve;
        reject = fail;
      });
    window.journal.command = async command => {
      if (command.type === 'focus.stop') {
        writes++;
        await wait;
      }
      return original(command);
    };
    h.clock.advance(20 * 60000);
    const control = stop();
    await h.action(() => {
      control.click();
      control.click();
      assert.equal(document.querySelector('.app-timer-status'), null);
    });
    assert.equal(writes, 1);
    await h.action(() => new Promise(resolve => setTimeout(resolve, 170)));
    assert.match(h.query('.app-timer-status').textContent, /正在保存计时/);
    await h.click(h.label('日历'));
    await h.action(() => reject(Error('模拟写入失败')));
    assert.match(h.query('.app-timer-status').textContent, /模拟写入失败/);
    assert.equal(h.service.snapshot().state.sessions[0].status, 'running');
    wait = new Promise(resolve => {
      release = resolve;
    });
    await h.click(h.button('重试计时操作'));
    await h.click(h.label('任务'));
    await h.action(() => release());
    assert.equal(document.querySelector('dialog[open]'), null);
    assert.equal(document.querySelector('.app-timer-status'), null);
    assert.equal(writes, 2);
    await h.click(h.label('今日'));
    const input = () => h.label('顺手记一句下次从哪开始');
    assert.notEqual(document.activeElement, input());
    await h.input(input(), '继续核对第三条');
    await h.click(h.label('日历'));
    await h.click(h.label('今日'));
    assert.equal(input().value, '继续核对第三条');
    await h.key(input(), 'Enter');
    await h.click(h.button('保存', h.label('刚结束的计时')));
    assert.equal(h.get(id).nextAction, '继续核对第三条');
    assert.equal(h.service.snapshot().state.sessions.length, 1);
  } finally {
    await h.close();
  }
});

test('Yesterday moves focus out on close and completed daily tasks retain their row and checkbox', async () => {
  const h = await appDom();
  try {
    const first = h.add('备考材料'),
      second = h.add('报销材料');
    await h.mount();
    for (const id of [first, second])
      await h.command({ type: 'work-day.choose', payload: { id, selected: true } });
    const plan = h.label('今天做'),
      check = h.label('完成 备考材料', plan);
    const row = check.closest('li'),
      following = row.nextElementSibling;
    await h.click(check);
    assert.equal(check.checked, true);
    assert.equal(row.nextElementSibling, following);
    assert.ok(row.matches('.is-complete'));
    await h.click(check);
    assert.equal(check.checked, false);
    assert.equal(row.nextElementSibling, following);
    h.clock.advance(24 * 60 * 60000);
    await h.command({ type: 'task.select', payload: { id: first } });
    const disclosure = h.query('.yesterday-panel>button');
    await h.click(disclosure);
    const panel = h.query('.yesterday-content');
    const child = h.button('备考材料', panel);
    await h.action(() => {
      child.focus();
      disclosure.click();
    });
    assert.equal(document.activeElement, disclosure);
    assert.equal(panel.hasAttribute('inert'), true);
    await h.click(disclosure);
    assert.equal(panel.hasAttribute('inert'), false);
    assert.equal(panel.hidden, false);
    const planAgain = h.button('排到今天', child.closest('li'));
    await h.action(() => {
      planAgain.focus();
      planAgain.click();
    });
    assert.equal(document.activeElement, planAgain);
    assert.equal(planAgain.textContent, '取消今天做');
  } finally {
    await h.close();
  }
});

test('a discarded session can be restored by its receipt without undoing unrelated edits', async () => {
  const h = await appDom();
  try {
    await h.mount();
    await h.click(h.button('先计时'));
    h.clock.advance(3 * 60000);
    await h.click(h.button('结束本次', h.query('.today-timer')));
    const session = h.service.snapshot().state.sessions[0];
    await h.click(h.button('补充事项', h.label('刚结束的计时')));
    await h.click(h.button('放弃这段投入'));
    await h.click(h.button('确认放弃投入'));
    assert.equal(h.service.snapshot().state.sessions.length, 0);
    await h.click(h.button('撤销', h.query('.toast')));
    assert.equal(h.service.snapshot().state.sessions[0].id, session.id);
    assert.equal(h.service.snapshot().state.sessions[0].durationMs, session.durationMs);
  } finally {
    await h.close();
  }
});

test('hand conversion undo can target its own receipt after an unrelated edit', async () => {
  const h = await appDom();
  try {
    const other = h.add('另一个任务');
    const issue = command => h.service.execute(command);
    const plan = issue({ type: 'hand.start', payload: { handEntryId: 'hand-fixture' } });
    const sessionId = plan.timers[0].sessionId;
    h.clock.advance(2 * 60000);
    issue({ type: 'focus.stop', payload: { sessionId } });
    const converted = issue({
      type: 'hand.convert',
      payload: { handEntryId: 'hand-fixture', title: '临时条目' },
    });
    const id = converted.commandResult.createdItemIds[0];
    issue({ type: 'outline.patch', payload: { id: other, field: 'title', value: '随后修改' } });
    issue({ type: 'history.undo', payload: { receipt: converted.undoReceipt } });
    assert.equal(h.get(id), undefined);
    assert.equal(h.get(other).title, '随后修改');
    const session = h.service.snapshot().state.sessions.find(record => record.id === sessionId);
    assert.equal(session.taskId, null);
    assert.equal(session.durationMs, 120000);
    assert.equal(session.handEntryId, 'hand-fixture');
  } finally {
    await h.close();
  }
});

test('undoing and adding a rhythm again uses the current cutoff while later edits preserve its past', async () => {
  const h = await appDom();
  try {
    const id = h.add('复习', null, { dueAt: '2026-10-20' });
    const makeRule = () =>
      h.service.execute({
        type: 'work-rhythm.set',
        payload: {
          id,
          rule: { weekdays: [0, 1, 2, 3, 4, 5, 6], minutes: 25, time: null, until: null },
        },
      });
    const first = makeRule();
    h.service.execute({ type: 'history.undo', payload: { receipt: first.undoReceipt } });
    h.service.execute({
      type: 'outline.patch',
      payload: { id, field: 'dueAt', value: '2026-10-30' },
    });
    makeRule();
    assert.equal(workPlanFor(h.get(id), '2026-10-21')?.minutes, 25);
    h.clock.advance(24 * 60 * 60000);
    h.service.execute({
      type: 'outline.patch',
      payload: { id, field: 'dueAt', value: '2026-10-19' },
    });
    assert.equal(workPlanFor(h.get(id), '2026-10-19')?.minutes, 25);
    assert.equal(workPlanFor(h.get(id), '2026-10-20'), null);
  } finally {
    await h.close();
  }
});

test('retrying a start after its response was lost cannot create a second timer', async () => {
  const h = await appDom();
  try {
    await h.mount();
    const original = window.journal.command,
      attempts = [];
    window.journal.command = async command => {
      const saved = await original(command);
      if (command.type === 'focus.start-unassigned') {
        attempts.push(command.requestId);
        if (attempts.length === 1) throw Error('计时已写入，但回执未送达');
      }
      return saved;
    };
    await h.click(h.button('先计时'));
    const before = h.service.snapshot().timers[0].sessionId;
    await h.click(h.label('日历'));
    await h.click(h.button('重试计时操作'));
    assert.deepEqual(
      h.service.snapshot().timers.map(timer => timer.sessionId),
      [before],
    );
    assert.equal(attempts.length, 2);
    assert.equal(attempts[0], attempts[1]);
    assert.ok(attempts[0]);
  } finally {
    await h.close();
  }
});

test('a newer timer cannot silently discard the next step edited in an older summary', async () => {
  const h = await appDom();
  try {
    const id = h.add('整理资料');
    await h.mount();
    await h.command({ type: 'focus.start', payload: { taskId: id } });
    h.clock.advance(60000);
    await h.click(h.button('结束本次', h.query('.today-timer')));
    await h.click(h.button('查看小结', h.label('刚结束的计时')));
    await h.input(h.label('下次从哪开始'), '继续整理剩余资料');
    const issue = command => h.service.execute(command);
    issue({ type: 'focus.start', payload: { taskId: id } });
    h.clock.advance(60000);
    issue({ type: 'focus.stop', payload: { taskId: id } });
    await h.click(h.button('保存小结'));
    assert.match(h.query('dialog [role=alert]').textContent, /已保留你的草稿/);
    assert.equal(h.label('下次从哪开始').value, '继续整理剩余资料');
    assert.equal(h.get(id).nextAction, '');
  } finally {
    await h.close();
  }
});

test('yesterday ignores plans deleted before that day and uses monotonic time when the wall clock steps back', async () => {
  const h = await appDom();
  try {
    const removed = h.add('已删除的日常安排'),
      timed = h.add('跨时钟变动');
    const issue = command => h.service.execute(command);
    issue({
      type: 'work-rhythm.set',
      payload: {
        id: removed,
        rule: { weekdays: [0, 1, 2, 3, 4, 5, 6], minutes: 25, time: null, until: null },
      },
    });
    issue({ type: 'item.change', payload: { id: removed, action: 'delete' } });
    const history = workRows(h.service.snapshot().state, '2026-10-20', undefined, 'history');
    assert.ok(!history.some(row => row.task.id === removed));
    issue({ type: 'focus.start', payload: { taskId: timed } });
    h.clock.advance(20 * 60000);
    h.clock.time -= 60 * 60000;
    const state = issue({ type: 'focus.stop', payload: { taskId: timed } }).state;
    assert.equal(planActualMs(state, timed, '2026-10-19'), 20 * 60000);
  } finally {
    await h.close();
  }
});
