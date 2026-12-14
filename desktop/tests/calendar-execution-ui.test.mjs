import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appDom } from './app-dom.mjs';

test('a short midnight span occupies two date columns but offers one readable record with both real dates', async () => {
  const h = await appDom();
  try {
    const id = h.add('跨夜核对');
    h.service.execute({
      type: 'calendar.save',
      payload: { mode: 'effort', taskId: id, start: '2026-10-15T23:58', end: '2026-10-16T00:01' },
    });
    await h.mount();
    await h.click(h.label('日历'));
    await h.input(h.label('查看日期'), '2026-10-15');
    const bars = document.querySelectorAll('.calendar-tiny');
    assert.equal(bars.length, 2);
    assert.equal(bars[0].dataset.calendarKey, bars[1].dataset.calendarKey);
    await h.action(() => bars[1].focus());
    assert.match(h.query('.calendar-compact-preview').textContent, /10-15 23:58–10-16 00:01/);
    await h.click(h.query('.calendar-compact-list summary'));
    assert.equal(document.querySelectorAll('.calendar-compact-entry').length, 1);
    await h.click(h.query('.calendar-compact-entry'));
    assert.match(h.query('dialog').textContent, /2026-10-15 23:58–2026-10-16 00:01/);
  } finally {
    await h.close();
  }
});

test('a large short-record list opens in batches and keyboard expansion focuses the next untouched record', async () => {
  const h = await appDom();
  try {
    const id = h.add('片段验证');
    for (let i = 0; i < 36; i++) {
      const at = new Date('2026-10-19T08:00');
      at.setMinutes(i * 4);
      h.service.execute({
        type: 'calendar.save',
        payload: {
          mode: 'effort',
          taskId: id,
          start: at.toISOString(),
          end: new Date(+at + 60000).toISOString(),
        },
      });
    }
    await h.mount();
    await h.click(h.label('日历'));
    const list = h.query('.calendar-compact-list');
    await h.click(h.query('summary', list));
    assert.equal(list.querySelectorAll('.calendar-compact-entry').length, 32);
    await h.click(h.query('.calendar-more-records', list));
    const all = list.querySelectorAll('.calendar-compact-entry');
    assert.equal(all.length, 36);
    assert.equal(document.activeElement, all[32]);
    await h.click(h.query('summary', list));
    assert.equal(list.querySelectorAll('.calendar-compact-entry').length, 0);
    await h.click(h.query('summary', list));
    assert.equal(list.querySelectorAll('.calendar-compact-entry').length, 32);
  } finally {
    await h.close();
  }
});

test('short records stay at their accurate times; pointer, keyboard and a roomy list expose the same exact action', async () => {
  const h = await appDom();
  try {
    const id = h.add('短时验证');
    for (const [start, end] of [
      ['10:30', '10:31'],
      ['10:40', '10:43'],
      ['11:00', '11:02'],
    ])
      h.service.execute({
        type: 'calendar.save',
        payload: {
          mode: 'effort',
          taskId: id,
          start: '2026-10-19T' + start,
          end: '2026-10-19T' + end,
        },
      });
    await h.mount();
    await h.click(h.label('日历'));
    const bars = [...document.querySelectorAll('.calendar-tiny')],
      short = h.query('.calendar-compact-list');
    assert.equal(bars.length, 3);
    assert.equal(document.querySelectorAll('.calendar-compact-entry').length, 0);
    assert.equal(
      bars[0].style.left,
      bars[1].style.left,
      'separated minutes must never be placed in overlapping lanes',
    );
    assert.ok(
      parseFloat(bars[0].style.top) + parseFloat(bars[0].style.height) <
        parseFloat(bars[1].style.top),
    );
    await h.action(() => bars[2].dispatchEvent(new MouseEvent('pointerover', { bubbles: true })));
    assert.match(h.query('.calendar-compact-preview').textContent, /11:00–11:02 · 短时验证/);
    await h.action(() => {
      bars[2].dispatchEvent(new MouseEvent('pointerout', { bubbles: true }));
      bars[1].focus();
    });
    assert.match(h.query('.calendar-compact-preview').textContent, /10:40–10:43 · 短时验证/);
    await h.click(h.query('summary', short));
    assert.equal(document.querySelectorAll('.calendar-compact-entry').length, 3);
    const full = h.query(
      '.calendar-compact-entry[data-session-id="' + bars[1].dataset.sessionId + '"]',
    );
    assert.match(full.getAttribute('aria-label'), /10:40–10:43/);
    await h.click(full);
    assert.ok(h.query('dialog').textContent.includes('10:40–10:43'));
  } finally {
    await h.close();
  }
});

test('calendar effort deletion is confirmed, updates totals, and can be restored with its identity and summary', async () => {
  const h = await appDom();
  try {
    const id = h.add('可以恢复的投入');
    h.service.execute({
      type: 'calendar.save',
      payload: {
        taskId: id,
        mode: 'effort',
        start: '2026-10-19T09:00',
        end: '2026-10-19T09:01',
        summary: '完成一个验证',
      },
    });
    const record = h.service.snapshot().state.sessions[0];
    await h.mount();
    await h.click(h.label('日历'));
    const block = h.query(`.calendar-event[data-session-id="${record.id}"]`);
    assert.ok(block.classList.contains('calendar-tiny'));
    assert.equal(Number.parseFloat(block.style.height), 1);
    await h.context(block);
    await h.click(h.button('删除投入记录'));
    assert.equal(h.service.snapshot().state.sessions.length, 1);
    await h.click(h.button('确认删除投入'));
    assert.equal(h.service.snapshot().state.sessions.length, 0);
    assert.equal(h.get(id).startedAt, null);
    assert.equal(document.querySelector('[data-session-id]'), null);
    await h.click(h.button('已删除投入 (1)'));
    await h.click(h.label('恢复投入 可以恢复的投入'));
    assert.equal(h.service.snapshot().state.sessions[0].id, record.id);
    assert.equal(h.service.snapshot().state.sessions[0].summary, record.summary);
    assert.equal(h.service.snapshot().state.deletedSessions.length, 0);
    await h.click(h.label('关闭', h.query('dialog')));
    await h.click(h.label('今日'));
    assert.match(h.query(`[data-progress-id="${id}"]`).textContent, /1 分钟/);
  } finally {
    await h.close();
  }
});
test('calendar reminder is removable without deleting its item; recurring event deletion clearly affects the series', async () => {
  const h = await appDom();
  try {
    const id = h.add('提醒事项');
    h.service.execute({ type: 'item-reminder.set', payload: { id, at: '2026-10-19T15:00' } });
    h.service.execute({
      type: 'calendar.save',
      payload: {
        mode: 'event',
        title: '重复事件',
        start: '2026-10-19T16:00',
        end: '2026-10-19T17:00',
      },
    });
    const event = h.service.snapshot().state.tasks.at(-1).id;
    h.service.execute({
      type: 'recurrence.set',
      payload: {
        id: event,
        rule: {
          mode: 'calendar',
          unit: 'day',
          interval: 1,
          anchor: '2026-10-19',
          weekdays: [],
          until: null,
        },
      },
    });
    await h.mount();
    await h.click(h.label('日历'));
    await h.key(h.query(`.calendar-reminder[data-item-id="${id}"]`), 'F10', { shiftKey: true });
    await h.click(h.button('移除提醒'));
    assert.equal(h.get(id).reminder, null);
    assert.equal(h.get(id).deletedAt, null);
    await h.context(h.query(`.calendar-scheduled-event[data-item-id="${event}"]`));
    assert.match(h.query('dialog').textContent, /整个系列/);
    await h.click(h.button('删除整个重复系列'));
    assert.equal(h.query('dialog').getAttribute('aria-label'), '移入回收站');
    await h.click(h.button('确认移入回收站', h.query('dialog')));
    assert.ok(h.get(event).deletedAt);
    assert.equal(document.querySelector(`[data-item-id="${event}"]`), null);
    assert.equal(h.service.snapshot().state.sessions.length, 0);
  } finally {
    await h.close();
  }
});
test('Today execution comes before history; focus selection starts work directly and progress groups sessions once', async () => {
  const h = await appDom();
  try {
    const id = h.add('今天推进'),
      other = h.add('另一件待做');
    for (const [start, end] of [
      ['09:00', '09:10'],
      ['09:20', '09:30'],
    ])
      h.service.execute({
        type: 'calendar.save',
        payload: {
          mode: 'effort',
          taskId: id,
          start: `2026-10-19T${start}`,
          end: `2026-10-19T${end}`,
        },
      });
    await h.mount();
    assert.ok(
      h.query('.today-execution').compareDocumentPosition(h.query('.today-history')) &
        window.Node.DOCUMENT_POSITION_FOLLOWING,
    );
    assert.equal(document.querySelectorAll(`[data-progress-id="${id}"]`).length, 1);
    assert.match(h.query(`[data-progress-id="${id}"]`).textContent, /20 分钟/);
    assert.equal(document.querySelectorAll('.session-entry').length, 2);
    await h.click(h.label('任务'));
    await h.click(h.label('今天做 今天推进'));
    await h.click(h.label('今日'));
    await h.click(h.button('开始', h.label('今天做')));
    assert.equal(h.service.snapshot().timers[0].taskId, id);
    await h.command({ type: 'focus.pause', payload: { taskId: id } });
    await h.click(h.button('恢复专注', h.query('.today-timer')));
    assert.equal(h.service.snapshot().timers[0].paused, false);
    await h.command({ type: 'focus.stop', payload: { taskId: id, complete: true } });
    assert.match(h.query(`[data-progress-id="${id}"]`).textContent, /已完成/);
    await h.click(h.label('任务'));
    assert.equal(document.querySelector(`[data-outline-id="${id}"]`), null);
    assert.ok(h.query(`[data-outline-id="${other}"]`));
  } finally {
    await h.close();
  }
});
test('completed default migration preserves explicit saved views and later deliberate show-completed choice', async () => {
  const h = await appDom();
  try {
    const id = h.add('完成事项');
    h.service.execute({ type: 'task.status', payload: { id, status: 'done' } });
    const { readTree } = await import('../src/workspace-state.ts'),
      { emptyFilter } = await import('../core/filters.ts');
    const state = h.service.snapshot().state;
    const old = {
      filter: { ...emptyFilter(), showDone: true },
      activeView: '',
      selected: id,
      collapsed: [],
    };
    window.localStorage.setItem('test-tree', JSON.stringify(old));
    assert.equal(readTree('test-tree', state).filter.showDone, false);
    window.localStorage.setItem(
      'test-tree',
      JSON.stringify({ ...old, completedDefaultVersion: 1 }),
    );
    assert.equal(readTree('test-tree', state).filter.showDone, true);
    state.views.push({ id: 'saved', name: '全部截止', filter: old.filter });
    window.localStorage.setItem('test-tree', JSON.stringify({ ...old, activeView: 'saved' }));
    assert.equal(readTree('test-tree', state).filter.showDone, true);
    await h.mount();
    await h.click(h.label('任务'));
    assert.equal(h.label('显示已完成').checked, false);
    await h.click(h.label('显示已完成'));
    assert.ok(h.query(`[data-outline-id="${id}"]`));
    await h.click(h.label('今日'));
    await h.click(h.label('任务'));
    assert.equal(h.label('显示已完成').checked, true);
    assert.ok(h.query(`[data-outline-id="${id}"]`));
  } finally {
    await h.close();
  }
});
