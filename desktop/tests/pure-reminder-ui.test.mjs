import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';

const conversion = () => document.querySelector('dialog[aria-label="转为纯提醒"]');
async function openConvert(h, id) {
  await h.click(h.label('任务'));
  await h.click(h.query(`[data-outline-id="${id}"]`));
  await h.click(h.label('更多操作'));
  await h.click(h.button('转为纯提醒…'));
  return conversion();
}
function hold(type) {
  const real = window.journal.command;
  let calls = 0,
    reject;
  window.journal.command = c =>
    c.type === type
      ? (calls++,
        new Promise((_yes, no) => {
          reject = no;
        }))
      : real(c);
  return {
    get calls() {
      return calls;
    },
    fail: () => reject(Error('存储暂不可用')),
    restore: () => {
      window.journal.command = real;
    },
  };
}

test('existing recurrence converts directly after reviewing time and impact, retains effort, restores task arrangements', async () => {
  const h = await appDom();
  try {
    const id = h.add('接口评审', 'inbox', { plannedDate: '2026-10-22', estimateMinutes: 30 });
    h.service.execute({
      type: 'session.manual',
      payload: { taskId: id, date: '2026-10-18', minutes: 15 },
    });
    h.service.execute({
      type: 'recurrence.set',
      payload: {
        id,
        rule: {
          mode: 'calendar',
          unit: 'week',
          interval: 1,
          anchor: '2026-10-22',
          weekdays: [4],
          until: null,
        },
      },
    });
    await h.mount();
    await h.click(h.label('任务'));
    await h.context(h.query(`[data-outline-id="${id}"]`));
    await h.click(h.button('重复安排…'));
    const original = h.query('dialog');
    await h.input(h.label('重复间隔', original), '3');
    await h.click(h.button('改为纯提醒…', original));
    let d = conversion();
    assert.ok(d);
    assert.equal(h.label('提醒时间', d).value, '2026-10-22T09:00');
    assert.equal(h.label('提醒重复间隔', d).value, '3');
    assert.equal(h.button('确认转为纯提醒', d).disabled, true);
    assert.match(d.textContent, /截止时间.*不再生效/);
    assert.match(d.textContent, /已有投入及历史保留/);
    await h.click(h.button('取消', d));
    assert.equal(conversion(), null);
    assert.equal(h.label('重复间隔', original).value, '3');
    await h.click(h.button('改为纯提醒…', original));
    d = conversion();
    await h.click(h.label('确认转为纯提醒', d));
    await h.click(h.button('确认转为纯提醒', d));
    assert.equal(h.get(id).itemType, 'reminder');
    assert.equal(h.get(id).recurrence.interval, 3);
    assert.equal(h.get(id).dueAt, null);
    assert.equal(h.service.snapshot().state.sessions.filter(s => s.taskId === id).length, 1);
    await h.click(h.label('关闭', original));
    await h.click(h.label('提醒'));
    await h.click(h.button('查看来源'));
    const detail = h.query('.task-inspector');
    assert.match(detail.textContent, /提醒详情/);
    assert.match(detail.textContent, /历史投入/);
    assert.equal(detail.querySelector('.inspector-focus'), null);
    assert.equal(detail.querySelector('.lifecycle-actions'), null);
    assert.equal(document.querySelector(`[data-outline-id="${id}"]`), null);
    await h.click(h.button('转为事项', detail));
    assert.equal(h.get(id).itemType, 'task');
    assert.equal(h.get(id).plannedDate, '2026-10-22');
    assert.equal(h.get(id).estimateMinutes, 30);
    assert.equal(h.get(id).recurrence.interval, 1);
    assert.equal(h.service.snapshot().state.sessions.filter(s => s.taskId === id).length, 1);
  } finally {
    await h.close();
  }
});

test('conversion protects submitted drafts and close while saving, then preserves failure for one retry', async () => {
  const h = await appDom();
  try {
    const id = h.add('吃药提醒');
    await h.mount();
    const d = await openConvert(h, id);
    await h.input(h.label('提醒时间', d), '2026-10-23T08:30');
    await h.click(h.label('重复提醒', d));
    await h.input(h.label('提醒重复间隔', d), '2');
    await h.click(h.label('确认转为纯提醒', d));
    const gate = hold('reminder.convert');
    await h.click(h.button('确认转为纯提醒', d));
    assert.equal(d.getAttribute('aria-busy'), 'true');
    assert.equal(h.label('提醒时间', d).matches(':disabled'), true);
    assert.equal(h.label('关闭', d).disabled, true);
    await h.action(() => d.dispatchEvent(new Event('cancel', { cancelable: true })));
    await h.action(() => d.querySelector('form').requestSubmit());
    assert.equal(gate.calls, 1);
    assert.equal(conversion(), d);
    await h.action(gate.fail);
    assert.match(d.querySelector('[role=alert]').textContent, /存储暂不可用/);
    assert.equal(h.label('提醒时间', d).value, '2026-10-23T08:30');
    assert.equal(h.label('提醒重复间隔', d).value, '2');
    assert.equal(h.get(id).itemType, 'task');
    gate.restore();
    await h.click(h.button('确认转为纯提醒', d));
    assert.equal(conversion(), null);
    assert.equal(h.get(id).itemType, 'reminder');
    assert.equal(h.get(id).reminder.at, new Date('2026-10-23T08:30').toISOString());
  } finally {
    await h.close();
  }
});

test('active and paused timing prevents conversion without changing the item', async () => {
  const h = await appDom();
  try {
    const id = h.add('计时中的事项');
    h.service.execute({ type: 'focus.start', payload: { taskId: id, skipEstimate: true } });
    const session = h.service.snapshot().timers[0].sessionId;
    h.service.execute({ type: 'focus.pause', payload: { sessionId: session } });
    await h.mount();
    const d = await openConvert(h, id);
    assert.match(d.textContent, /先结束.*暂停的计时/);
    await h.click(h.label('确认转为纯提醒', d));
    assert.equal(h.button('确认转为纯提醒', d).disabled, true);
    assert.equal(h.get(id).itemType, 'task');
    assert.equal(h.service.snapshot().timers[0].sessionId, session);
  } finally {
    await h.close();
  }
});

test('pure reminder editors expose calendar recurrence and keep a required reminder time', async () => {
  const h = await appDom();
  try {
    const id = h.add('休息一下');
    h.service.execute({
      type: 'reminder.convert',
      payload: {
        id,
        at: new Date('2026-10-22T09:00').toISOString(),
        rule: {
          mode: 'calendar',
          unit: 'day',
          interval: 1,
          anchor: '2026-10-22',
          weekdays: [4],
          until: null,
        },
      },
    });
    await h.mount();
    await h.click(h.label('提醒'));
    const form = h.label('编辑独立提醒');
    assert.equal(document.querySelector('[aria-label="重复方式"]'), null);
    assert.equal(h.label('提醒重复周期', form).value, 'day');
    assert.equal(h.label('提醒重复间隔', form).value, '1');
    await h.input(h.label('提醒时间', form), '');
    assert.equal(h.button('保存提醒', form).disabled, true);
    assert.equal(h.get(id).reminder.at, new Date('2026-10-22T09:00').toISOString());
  } finally {
    await h.close();
  }
});

test('knowing a due reminder waits for the next occurrence without completing or generating another item', async () => {
  const h = await appDom();
  try {
    const id = h.add('喝水');
    h.service.execute({
      type: 'reminder.convert',
      payload: {
        id,
        at: new Date('2026-10-19T09:00').toISOString(),
        rule: {
          mode: 'calendar',
          unit: 'day',
          interval: 1,
          anchor: '2026-10-19',
          weekdays: [1],
          until: null,
        },
      },
    });
    h.service.tick();
    const count = h.service.snapshot().state.tasks.length;
    await h.mount();
    await h.click(h.label('提醒'));
    await h.click(h.button('确认本次', h.label('喝水的提醒')));
    assert.equal(h.get(id).status, 'open');
    assert.equal(h.get(id).completedAt, null);
    assert.equal(h.get(id).reminder.state, 'scheduled');
    assert.equal(h.get(id).reminder.at, new Date('2026-10-20T09:00').toISOString());
    assert.equal(h.service.snapshot().state.tasks.length, count);
    assert.equal(h.service.snapshot().state.sessions.length, 0);
    assert.equal(
      [...h.label('喝水的提醒').querySelectorAll('button')].some(b => b.textContent === '确认本次'),
      false,
    );
  } finally {
    await h.close();
  }
});

test('a late conversion result does not close a newer externally opened item dialog', async () => {
  const h = await appDom();
  let openItem;
  try {
    const id = h.add('旧事项'),
      other = h.add('新查看事项');
    window.journal.onOpenItem = callback => {
      openItem = callback;
      return () => {};
    };
    await h.mount();
    const d = await openConvert(h, id);
    await h.click(h.label('确认转为纯提醒', d));
    const real = window.journal.command;
    let finish;
    window.journal.command = c =>
      c.type === 'reminder.convert'
        ? new Promise(resolve => {
            finish = () => resolve(real(c));
          })
        : real(c);
    await h.click(h.button('确认转为纯提醒', d));
    await h.action(() => openItem(other));
    assert.match(h.query('.external-detail-drawer').textContent, /新查看事项/);
    await h.action(finish);
    assert.match(h.query('.external-detail-drawer').textContent, /新查看事项/);
    assert.equal(h.get(id).itemType, 'reminder');
    window.journal.command = real;
  } finally {
    await h.close();
  }
});

test('reminders have a dedicated list and task filters retain their saved view', async () => {
  const h = await appDom();
  try {
    const id = h.add('独立提醒', null),
      work = h.add('普通事项', null);
    h.service.execute({
      type: 'reminder.convert',
      payload: { id, at: new Date('2026-10-22T09:00').toISOString(), rule: null },
    });
    await h.mount();
    await h.click(h.label('任务'));
    assert.equal(document.querySelector(`[data-outline-id="${id}"]`), null);
    assert.ok(document.querySelector(`[data-outline-id="${work}"]`));
    await h.click(h.button('筛选'));
    await h.input(h.label('筛选条目类型'), 'task');
    await h.click(h.button('保存视图'));
    const d = h.query('dialog');
    await h.input(h.label('常用视图名称', d), '只看任务');
    await h.click(h.button('保存', d));
    const saved = h.service.snapshot().state.views.find(v => v.name === '只看任务');
    assert.ok(saved);
    await h.click(h.label('提醒'));
    assert.match(h.label('独立提醒的提醒').textContent, /独立提醒/);
    assert.equal(document.querySelector(`[data-outline-id="${work}"]`), null);
    await h.click(h.label('任务'));
    await h.input(h.label('常用视图'), saved.id);
    await h.click(h.button('筛选'));
    assert.equal(h.label('筛选条目类型').value, 'task');
    assert.ok(document.querySelector(`[data-outline-id="${work}"]`));
    assert.equal(document.querySelector(`[data-outline-id="${id}"]`), null);
  } finally {
    await h.close();
  }
});

test('capture offers supported record types while reminders remain available through reviewed conversion', async () => {
  const h = await appDom();
  try {
    await h.mount();
    const input = h.label('快速添加事项名称');
    await h.input(input, '保留记录类型选择');
    await h.click(h.button('修改预览'));
    const type = h.query('.capture-editor select');
    assert.deepEqual(
      [...type.options].map(o => o.value),
      ['task', 'note', 'event', 'group'],
    );
    await h.input(type, 'group');
    await h.key(input, 'Enter');
    assert.equal(h.service.snapshot().state.tasks.at(-1).itemType, 'group');
    assert.equal(h.service.snapshot().state.tasks.at(-1).title, '保留记录类型选择');
    assert.equal(h.service.snapshot().state.sessions.length, 0);
  } finally {
    await h.close();
  }
});
