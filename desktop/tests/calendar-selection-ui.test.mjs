import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';
const pointer = (h, el, type, y) =>
  h.action(() => {
    const e = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientY: y });
    Object.defineProperty(e, 'pointerId', { value: 1 });
    el.dispatchEvent(e);
  });
test('the repeated day uses the same local ticks for records, now, double-clicks, keyboard and month labels', async () => {
  const original = process.env.TZ;
  process.env.TZ = 'America/New_York';
  let h;
  try {
    h = await appDom();
    const iso = s => new Date('2026-11-01T' + s).toISOString();
    h.clock.time = Date.parse(iso('01:10-05:00'));
    for (const [title, at] of [
      ['第一轮提醒', '01:15-04:00'],
      ['第二轮提醒', '01:15-05:00'],
    ])
      h.service.execute({ type: 'reminder.create', payload: { title, at: iso(at), rule: null } });
    h.service.execute({
      type: 'calendar.save',
      payload: {
        mode: 'event',
        title: '十点例会',
        start: iso('10:00-05:00'),
        end: iso('10:30-05:00'),
      },
    });
    await h.mount();
    await h.click(h.label('日历'));
    const column = h.query('.day-column[data-dst-axis]'),
      px = m => (m / 1500) * 1152,
      tick = [...column.querySelectorAll('.hour-line')].find(el => el.textContent === '10:00');
    assert.ok(
      Math.abs(
        parseFloat(tick.style.top) -
          parseFloat(h.query('.calendar-event[aria-label^="十点例会"]', column).style.top),
      ) < 0.001,
    );
    assert.equal(column.querySelectorAll('.calendar-dst-tick[title*="01:00 (UTC"]').length, 2);
    assert.ok(
      Math.abs(parseFloat(h.query('.calendar-now-line', column).style.top) - px(130)) < 0.001,
    );
    column.getBoundingClientRect = () => ({ top: 0, height: 1152 });
    await h.action(() =>
      column.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientY: px(135) })),
    );
    assert.equal(h.label('提醒时间的重复时刻').value, iso('01:15-05:00'));
    await h.click(h.button('取消'));
    await h.key(column, 'Home');
    for (let i = 0; i < 9; i++) await h.key(column, 'ArrowDown');
    await h.key(column, 'Enter');
    assert.equal(h.label('提醒时间的重复时刻').value, iso('01:15-05:00'));
    await h.click(h.button('取消'));
    await h.click(h.button('月'));
    const items = [...document.querySelectorAll('.month-reminder')].map(el => el.textContent);
    assert.ok(items.some(v => v.includes('01:15 (UTC-04:00)') && v.includes('第一轮提醒')));
    assert.ok(items.some(v => v.includes('01:15 (UTC-05:00)') && v.includes('第二轮提醒')));
  } finally {
    if (h) await h.close();
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});
test('DST toolbar saves exact effort, reminder and event instants and permits choosing a repeated hour', async () => {
  const zone = process.env.TZ;
  process.env.TZ = 'America/New_York';
  let h;
  try {
    h = await appDom();
    h.clock.time = Date.parse('2026-11-01T01:10:42-05:00');
    await h.mount();
    await h.click(h.label('日历'));
    const instant = s => new Date('2026-11-01T' + s).toISOString();
    await h.click(h.button('补记时间'));
    assert.equal(h.label('实际开始').value, '2026-11-01T01:40');
    assert.equal(h.label('实际结束').value, '2026-11-01T01:10');
    assert.equal(h.label('实际开始的重复时刻').value, instant('01:40-04:00'));
    assert.equal(h.label('实际结束的重复时刻').value, instant('01:10-05:00'));
    await h.input(h.label('事项名称'), '跨回拨投入');
    await h.click(h.button('保存投入'));
    const record = h.service.snapshot().state.sessions.at(-1);
    assert.equal(record.durationMs, 30 * 60_000);
    assert.deepEqual(
      [record.segments[0].start, record.segments[0].end],
      [instant('01:40-04:00'), instant('01:10-05:00')],
    );
    await h.click(h.button('添加提醒'));
    assert.equal(h.label('提醒时间的重复时刻').value, instant('01:15-05:00'));
    await h.input(h.label('提醒时间'), '2026-11-01T01:20');
    await h.input(h.label('事项名称'), '回拨后提醒');
    await h.click(h.button('保存提醒'));
    assert.equal(
      h.service.snapshot().state.tasks.find(t => t.title === '回拨后提醒').reminder.at,
      instant('01:20-05:00'),
    );
    await h.click(h.button('添加提醒'));
    await h.click(h.button('添加事件保留一段安排'));
    await h.input(h.label('事件名称'), '跨回拨事件');
    await h.input(h.label('事件开始的重复时刻'), instant('01:15-04:00'));
    await h.input(h.label('事件结束'), '2026-11-01T01:05');
    await h.click(h.button('保存事件'));
    const event = h.service.snapshot().state.tasks.find(t => t.title === '跨回拨事件');
    assert.deepEqual(
      [event.eventAt, event.eventEnd],
      [instant('01:15-04:00'), instant('01:05-05:00')],
    );
  } finally {
    if (h) await h.close();
    if (zone) process.env.TZ = zone;
    else delete process.env.TZ;
  }
});
test('toolbar defaults are usable at once and ordinary calendar reminders leave a running timer alone', async () => {
  const h = await appDom();
  try {
    const id = h.add('正在专注');
    h.service.execute({ type: 'focus.start', payload: { taskId: id, skipEstimate: true } });
    await h.mount();
    await h.click(h.label('日历'));
    await h.click(h.button('补记时间'));
    assert.equal(h.label('实际开始').value, '2026-10-19T13:30');
    assert.equal(h.label('实际结束').value, '2026-10-19T14:00');
    await h.click(h.button('取消'));
    assert.equal(h.service.snapshot().state.sessions.length, 1);
    await h.click(h.button('添加提醒'));
    assert.equal(h.label('提醒时间').value, '2026-10-19T14:15');
    await h.input(h.label('事项名称'), '准备后续');
    assert.equal(document.querySelector('[aria-label="选择计时方式"]'), null);
    await h.click(h.button('保存并开始'));
    assert.ok(h.label('选择计时方式'));
    assert.equal(h.service.snapshot().timers.length, 1);
    assert.equal(h.service.snapshot().state.tasks.filter(t => t.title === '准备后续').length, 0);
    await h.click(h.button('收起计时选项'));
    assert.equal(document.querySelector('[aria-label="选择计时方式"]'), null);
    await h.click(h.button('保存提醒'));
    assert.deepEqual(
      h.service.snapshot().timers.map(timer => timer.taskId),
      [id],
    );
    await h.click(h.button('添加提醒'));
    await h.input(h.label('事项名称'), '第二个计时');
    await h.click(h.button('保存并开始'));
    await h.click(h.button('同时计时'));
    assert.equal(h.service.snapshot().timers.length, 2);
  } finally {
    await h.close();
  }
});
test('a stationary click on the empty time grid neither starts an animation loop nor opens a dialog', async () => {
  const h = await appDom();
  try {
    await h.mount();
    await h.click(h.label('日历'));
    const col = h.query('.day-column');
    col.getBoundingClientRect = () => ({ top: 0, height: 1152 });
    const old = globalThis.requestAnimationFrame;
    let frames = 0;
    globalThis.requestAnimationFrame = fn => {
      frames++;
      return old(fn);
    };
    try {
      await pointer(h, col, 'pointerdown', 432);
      await pointer(h, col, 'pointermove', 434);
      await pointer(h, col, 'pointerup', 434);
    } finally {
      globalThis.requestAnimationFrame = old;
    }
    assert.equal(frames, 0);
    assert.equal(document.querySelector('dialog'), null);
    assert.equal(document.querySelector('.calendar-selection'), null);
  } finally {
    await h.close();
  }
});
test('keyboard picks a visible slot, extends it in either direction, and never borrows tomorrow for a past effort', async () => {
  const h = await appDom();
  try {
    await h.mount();
    await h.click(h.label('日历'));
    const current = h.query('.day-column');
    await h.action(() => current.focus());
    assert.match(h.query('.calendar-key-slot').textContent, /13:30/);
    await h.key(current, 'ArrowUp');
    await h.key(current, 'ArrowDown', { shiftKey: true });
    await h.key(current, 'ArrowDown', { shiftKey: true });
    assert.equal(h.query('.calendar-key-slot').textContent, '13:15–13:45');
    await h.key(current, 'Enter');
    await h.click(h.button('补记投入已经做过的事'));
    assert.equal(h.label('实际开始').value, '2026-10-19T13:15');
    assert.equal(h.label('实际结束').value, '2026-10-19T13:45');
    await h.click(h.button('取消'));
    await h.input(h.label('查看日期'), '2026-10-23');
    await h.click(h.button('补记时间'));
    assert.equal(h.label('实际结束').value, '2026-10-19T14:00');
    await h.click(h.button('取消'));
    await h.click(h.button('日', h.query('.segmented')));
    assert.equal(
      [...h.query('.calendar-page .page-header').querySelectorAll('button')].some(b =>
        b.textContent.includes('补记时间'),
      ),
      false,
    );
    const future = h.query('.day-column');
    await h.key(future, 'End');
    await h.key(future, 'ArrowDown', { shiftKey: true });
    await h.key(future, 'Enter');
    assert.match(h.query('dialog').textContent, /发生后补记/);
    assert.equal([...h.label('添加内容').querySelectorAll('button')].length, 2);
    await h.click(h.button('添加事件保留一段安排'));
    assert.equal(h.label('事件开始').value, '2026-10-23T23:45');
    assert.equal(h.label('事件结束').value, '2026-10-24T00:00');
  } finally {
    await h.close();
  }
});
test('plain keyboard movement previews exactly the same half hour as the form, capped at midnight', async () => {
  const h = await appDom();
  try {
    await h.mount();
    await h.click(h.label('日历'));
    const column = h.query('.day-column');
    const verify = async (key, start, end, height) => {
      await h.action(() => column.focus());
      await h.key(column, key);
      const preview = h.query('.calendar-key-slot');
      assert.equal(preview.textContent, start.slice(11) + '–' + end.slice(11));
      assert.equal(parseFloat(preview.style.height), height);
      await h.key(column, 'Enter');
      await h.click(h.button('添加事件保留一段安排'));
      assert.equal(h.label('事件开始').value, start);
      assert.equal(h.label('事件结束').value, end);
      await h.click(h.button('取消'));
    };
    await verify('ArrowUp', '2026-10-19T13:15', '2026-10-19T13:45', 24);
    await verify('End', '2026-10-19T23:45', '2026-10-20T00:00', 12);
    assert.equal(h.service.snapshot().state.sessions.length, 0);
  } finally {
    await h.close();
  }
});
async function drag(h, from = 432, to = 480) {
  const col = h.query('.day-column');
  col.getBoundingClientRect = () => ({ top: 0, height: 1152 });
  await pointer(h, col, 'pointerdown', from);
  await pointer(h, col, 'pointermove', to);
  assert.ok(h.query('.calendar-selection').textContent.includes('60 分钟'));
  await pointer(h, col, 'pointerup', to);
}
test('dragging a range links actual effort to an existing item and supports correcting it from the calendar', async () => {
  const h = await appDom();
  try {
    const id = h.add('撰写报告');
    await h.mount();
    await h.click(h.label('日历'));
    await drag(h);
    await h.click(h.button('补记投入已经做过的事'));
    assert.equal(h.label('实际开始').value, '2026-10-19T09:00');
    assert.equal(h.label('实际结束').value, '2026-10-19T10:00');
    await h.click(h.button('关联已有事项'));
    await h.input(h.label('查找事项'), '报告');
    await h.input(h.label('关联事项'), id);
    await h.input(h.label('这段时间的进展'), '完成初稿');
    await h.click(h.button('保存投入'));
    assert.equal(h.service.snapshot().state.sessions[0].durationMs, 3600000);
    assert.equal(h.get(id).startedAt, new Date('2026-10-19T09:00').toISOString());
    assert.match(h.query('.toast').textContent, /实际开始和累计投入已更新/);
    await h.click(h.query('.calendar-event[data-session-id]'));
    await h.click(h.button('校正这段投入'));
    await h.click(h.button('修改起止时间', h.query('dialog')));
    const fields = h.query('dialog').querySelectorAll('input[type=datetime-local]');
    await h.input(fields[1], '2026-10-19T09:45');
    await h.input(h.query('dialog input[maxlength="2000"]'), '扣除休息');
    await h.click(h.button('保存记录'));
    assert.equal(h.service.snapshot().state.sessions[0].durationMs, 2700000);
    assert.equal(h.service.snapshot().state.audit.length, 1);
  } finally {
    await h.close();
  }
});
test('range reminder can use an existing item and event creation keeps duration without effort', async () => {
  const h = await appDom();
  try {
    const id = h.add('沟通材料');
    await h.mount();
    await h.click(h.label('日历'));
    await drag(h);
    await h.click(h.button('关联已有事项'));
    await h.input(h.label('关联事项'), id);
    await h.click(h.button('保存提醒'));
    assert.equal(h.get(id).reminder.at, new Date('2026-10-19T09:00').toISOString());
    assert.equal(h.service.snapshot().state.sessions.length, 0);
    const col = h.query('.day-column');
    await h.key(col, 'Enter');
    await h.click(h.button('添加事件保留一段安排'));
    await h.input(h.label('事件名称'), '团队沟通');
    await h.input(h.label('事件结束'), '2026-10-19T10:00');
    await h.click(h.button('保存事件'));
    assert.equal(
      h.service.snapshot().state.tasks.at(-1).eventEnd,
      new Date('2026-10-19T10:00').toISOString(),
    );
    assert.equal(h.service.snapshot().state.sessions.length, 0);
    assert.ok(h.query('.calendar-scheduled-event'));
  } finally {
    await h.close();
  }
});
test('reverse selection and Escape cancel safely; errors retain the draft without orphan items', async () => {
  const h = await appDom();
  try {
    await h.mount();
    await h.click(h.label('日历'));
    const col = h.query('.day-column');
    col.getBoundingClientRect = () => ({ top: 0, height: 1152 });
    await pointer(h, col, 'pointerdown', 480);
    await pointer(h, col, 'pointermove', 432);
    await h.key(col, 'Escape');
    await pointer(h, col, 'pointerup', 432);
    assert.equal(document.querySelector('dialog'), null);
    assert.equal(document.querySelector('.calendar-selection'), null);
    await drag(h, 480, 432);
    await h.click(h.button('补记投入已经做过的事'));
    await h.input(h.label('事项名称'), '失败草稿');
    await h.input(h.label('实际开始'), '2026-10-20T09:00');
    await h.input(h.label('实际结束'), '2026-10-20T10:00');
    await h.click(h.button('保存投入'));
    assert.match(h.query('dialog [role=alert]').textContent, /未来/);
    assert.equal(h.label('事项名称').value, '失败草稿');
    assert.equal(h.service.snapshot().state.tasks.length, 1);
    await h.input(h.label('实际开始'), '2026-10-19T09:00');
    await h.input(h.label('实际结束'), '2026-10-19T10:00');
    await h.click(h.button('保存投入'));
    assert.equal(h.service.snapshot().state.tasks.length, 2);
  } finally {
    await h.close();
  }
});
test('layer controls, scale, context menu and record clicks do not start accidental selections', async () => {
  const h = await appDom();
  try {
    h.service.execute({
      type: 'calendar.save',
      payload: {
        mode: 'event',
        title: '日程',
        start: new Date('2026-10-19T09:00').toISOString(),
        end: new Date('2026-10-19T10:00').toISOString(),
      },
    });
    await h.mount();
    await h.click(h.label('日历'));
    await h.click(h.label('显示事件'));
    assert.equal(document.querySelector('.calendar-scheduled-event'), null);
    await h.click(h.label('显示事件'));
    assert.ok(h.query('.calendar-scheduled-event'));
    await h.input(h.label('时间刻度'), '96');
    assert.equal(h.query('.day-column').style.height, '2304px');
    assert.ok(h.query('.calendar-now-line'));
    const event = h.query('.calendar-scheduled-event');
    await pointer(h, event, 'pointerdown', 500);
    assert.equal(document.querySelector('.calendar-selection'), null);
    const col = h.query('.day-column');
    col.getBoundingClientRect = () => ({ top: 0, height: 2304 });
    await h.context(col);
    assert.equal(h.query('dialog').getAttribute('aria-label'), '安排这段时间');
    await h.click(h.button('取消'));
    await h.click(h.label('今日'));
    await h.click(h.label('日历'));
    assert.equal(h.label('时间刻度').value, '96');
  } finally {
    await h.close();
  }
});
